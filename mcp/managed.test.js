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
