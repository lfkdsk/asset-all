import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { serve } from './managed.js';

const env = { OWNER_ID: '123', REPO_ID: '789', ASSET_REPO: 'test/private', APP_VAULT_KEY: 'ba'.repeat(32) };
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ format: 'pem', type: 'pkcs1' });
const origin = 'https://example.org';

test('private app setup, login, scoped reads, rotation and disconnect', async () => {
  const data = new Map();
  const db = { get: key => data.get(key), put: (key,value) => data.set(key,value) };
  let cookie = '', user = 123, selection = 'selected';
  async function send(url, opts) {
    const path = new URL(url).pathname;
    const token = opts.headers.Authorization?.slice(7);
    if (path === '/app-manifests/abc/conversions') return Response.json({
      id: 9, client_id: 'client', client_secret: 'secret', slug: 'private-app',
      owner: { id: user }, permissions: { contents: 'read' }, pem,
    });
    if (path === '/login/oauth/access_token') return Response.json({ access_token: 'user-token' });
    if (path === '/user') return Response.json({ id: user });
    if (path.endsWith('/installation') || path.endsWith('/access_tokens')) {
      const [h,p,s] = token.split('.');
      assert.ok(verify('RSA-SHA256', Buffer.from(h + '.' + p), publicKey, Buffer.from(s, 'base64url')));
      if (path.endsWith('/installation')) return Response.json({ account: { id: 123 }, app_id: 9,
        id: 88, permissions: { contents: 'read' }, repository_selection: selection });
      assert.equal(path, '/app/installations/88/access_tokens');
      assert.deepEqual(JSON.parse(opts.body), { repository_ids: [789], permissions: { contents: 'read' } });
      return Response.json({ token: 'limited', permissions: { contents: 'read' } });
    }
    assert.equal(token, 'limited');
    if (path.endsWith('/index.json')) return Response.json({});
    if (path.endsWith('/commits/main')) return Response.json({ sha: 'rev', commit: { tree: { sha: 'root' } } });
    if (path.endsWith('/git/trees/root')) return Response.json({ tree: [] });
    throw Error('unexpected request');
  }
  async function visit(path, method = 'GET', headers = {}) {
    const response = await serve(new Request(origin + path, {
      method, body: method === 'POST' ? '{}' : undefined, headers: { cookie, origin, ...headers },
    }), env, db, send);
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return response;
  }
  const start = await (await visit('/manage')).text();
  const state = start.match(/state=(\w+)/)[1];
  const registration = '/manage/register?code=abc&state=' + state;
  assert.equal((await visit(registration + 'bad')).status, 403);
  user = 666;
  assert.equal((await visit(registration)).status, 403);
  user = 123;
  assert.equal((await visit(registration)).status, 303);
  assert.ok(!data.get('app').includes('PRIVATE KEY'));
  assert.equal((await visit('/manage/connect','POST',{origin:'https://other.org'})).status, 403);
  selection = 'all';
  assert.equal((await visit('/manage/connect','POST')).status, 409);
  selection = 'selected';
  const generate = async action => {
    const response = await visit('/manage/' + action, 'POST');
    assert.equal(response.status, 200);
    return (await response.text()).match(/value="([0-9a-f]{64})"/)[1];
  };
  const query = key => visit('/get_summary', 'POST', {
    Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
  });
  const key = await generate('connect');
  assert.equal((await query(key)).status, 200);
  assert.ok(!JSON.stringify(data.get('binding')).includes(key));
  cookie = '';
  assert.equal((await visit('/manage/rotate','POST')).status, 403);
  const login = new URL((await visit('/manage')).headers.get('location'));
  const callback = '/manage/login?code=abc&state=' + login.searchParams.get('state');
  user = 666;
  assert.equal((await visit(callback)).status, 403);
  user = 123;
  assert.equal((await visit(callback)).status, 303);
  const next = await generate('rotate');
  assert.equal((await query(key)).status, 401);
  assert.equal((await query(next)).status, 200);
  assert.equal((await visit('/manage/disconnect','POST')).status, 303);
  assert.equal((await query(next)).status, 401);
});

test('GitHub auth and data requests reject redirects without following them in Workers', async () => {
  const { api } = await import('./app-auth.js');
  const { github } = await import('./github.js');
  let calls = 0;
  async function redirect(url, options) {
    calls++;
    // Workers supports manual and follow only. Never follow with a bearer token.
    assert.equal(options.redirect, 'manual');
    return Response.redirect('https://example.org/moved', 307);
  }
  await assert.rejects(api('app-manifests/mock/conversions', null, {}, redirect), /github_307/);
  await assert.rejects(api('oauth', null, { code: 'mock' }, redirect), /github_307/);
  await assert.rejects(github('test/private', 'main', 'dummy', redirect).load(), /GET 307/);
  assert.equal(calls, 3);
});

test('owner opt-in gates both MCP and JSON writes and stops revoked writes before publication', async () => {
  const { seal, hash } = await import('./app-auth.js');
  const key = 'a'.repeat(64);
  const data = new Map([
    ['binding', { id: 88, digest: hash(key) }],
    ['app', seal({ id: 9, slug: 'private-app', pem, client_id: 'client' }, env.APP_VAULT_KEY)],
  ]);
  const db = { get: k => data.get(k), put: (k,v) => data.set(k,v) };
  const owner = '__Host-muse=' + seal({ kind: 'owner', until: Date.now()+60000 }, env.APP_VAULT_KEY);
  let permission = 'read', published = 0, revoke = false, writes = 0;
  const date = new Date().toISOString().slice(0,10);
  const filename = date + '_test.json';
  const del = {revision:'rev', filename, confirm:filename};
  const send = async (url, opts) => {
    const path = new URL(url).pathname;
    const body = opts.body && JSON.parse(opts.body);
    if (path.endsWith('/installation')) return Response.json({
      account: { id: 123 }, app_id: 9, id: 88, permissions: { contents: permission },
      repository_selection: 'selected',
    });
    if (path.endsWith('/access_tokens')) {
      assert.deepEqual(body.repository_ids, [789]);
      const level = body.permissions.contents;
      if (level === 'write') {
        if (permission !== 'write') return new Response(null, {status: 422});
        writes++;
      }
      return Response.json({ token: level, permissions: body.permissions });
    }
    assert.equal(opts.headers.Authorization, opts.method === 'GET' ? 'Bearer read' : 'Bearer write');
    if (path.endsWith('/commits/main')) return Response.json({ sha: 'rev', commit: { tree: {sha:'root'} } });
    if (path.endsWith('/git/trees/root')) return Response.json({tree:[
      {path:'snapshots/index.json'}, {path:'snapshots/'+filename,mode:'100644',type:'blob',sha:'blob'},
    ]});
    if (path.includes('/contents/snapshots/')) {
      const content = path.endsWith('/index.json') ? [{date,filename}] :
        {version:1,id:'test',baseCurrency:'CNY',items:[]};
      return Response.json({encoding:'base64',content:Buffer.from(JSON.stringify(content)).toString('base64')});
    }
    if (path.endsWith('/git/trees')) {
      if (body.tree.length === 3) {
        assert.equal(body.tree[0].sha, 'blob');
        return Response.json({sha:'trashed'});
      }
      assert.equal(body.tree.length, 2);
      assert.equal(JSON.parse(body.tree[0].content).totalInBase, 50);
      return Response.json({sha:'newtree'});
    }
    if (path.endsWith('/git/commits')) {
      if (revoke) await post('/manage/disable-write');
      return Response.json({sha:'newrev'});
    }
    if (path.endsWith('/git/refs/heads/main')) {
      assert.equal(body.force, false);
      published++;
      return Response.json({});
    }
    if (path.endsWith('/index.json')) return Response.json({});
    throw Error('unexpected request');
  };
  const post = (path, body = {}, cookie = owner) => serve(new Request(origin + path, {
    method:'POST', body:JSON.stringify(body), headers: {
      origin, cookie, Authorization:'Bearer ' + key, 'Content-Type':'application/json',
      Accept:'application/json, text/event-stream',
    },
  }), env, db, send);
  const rpc = async (method, params = {}) => (await post('/mcp', {jsonrpc:'2.0',id:1,method,params})).json();
  const tools = async () => (await rpc('tools/list')).result.tools.map(t => t.name);
  const add = { assetName:'测试', amount:50, currency:'CNY', category:'现金', revision:'rev' };
  assert.equal((await tools()).length, 3);
  assert.equal((await post('/add_asset', add)).status, 404);
  assert.equal((await post('/manage/enable-write', {}, '')).status, 403);
  assert.equal((await post('/manage/enable-write')).status, 409);
  permission = 'write';
  assert.equal((await tools()).length, 3);
  assert.equal((await post('/manage/enable-write')).status, 303);
  assert.equal((await tools()).length, 9);
  const destructive = (await rpc('tools/list')).result.tools.filter(t => t.annotations.destructiveHint);
  assert.deepEqual(destructive.map(t => t.name).sort(), ['batch_update_assets', 'delete_asset', 'delete_snapshot']);
  assert.equal((await post('/get_summary')).status, 200);
  assert.equal((await post('/add_asset', {...add, revision:'old'})).status, 409);
  assert.equal(writes, 1);
  assert.equal((await post('/add_asset', add)).status, 200);
  assert.ok(!(await rpc('tools/call',{name:'add_asset',arguments:add})).result.isError);
  const {revision, ...addition} = add;
  const refresh = await post('/batch_update_assets', {revision,replaceToday:true,additions:[addition]});
  assert.equal((await refresh.json()).replaced, true);
  assert.equal((await post('/delete_snapshot', del)).status, 200);
  assert.equal(published, 4);
  permission = 'read';
  assert.equal((await post('/add_asset', add)).status, 403);
  permission = 'write';
  revoke = true;
  assert.equal((await post('/delete_snapshot', del)).status, 403);
  assert.equal(published, 4);
  assert.equal((await tools()).length, 3);
  assert.equal((await post('/manage/enable-write')).status, 303);
  assert.equal((await post('/manage/rotate')).status, 200);
  assert.ok(!data.get('binding').writeGrant);
  assert.equal((await post('/add_asset', add)).status, 401);
});
