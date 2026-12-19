import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { github } from './github.js';
import { createServer } from './server.js';

test('stdio defaults to read-only', async t => {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: ['index.js'],
    env: { ASSET_REPO: 'test/data', ASSET_TOKEN: 'dummy', ASSET_WRITE: '0' },
  }));
  t.after(() => client.close());
  assert.deepEqual((await client.listTools()).tools.map(t => t.name).sort(),
    ['get_assets', 'get_summary', 'get_trends']);
});

test('MCP calls against a simulated GitHub data branch', async t => {
  let revision = 0, pending, conflict = false, rates = { USD: 0.125 };
  const files = new Map([['config/custom-units.json', JSON.stringify([
    { code: 'OPT', unitPrice: 2, priceCurrency: 'USD', name: '期权' },
  ])]]);
  const request = async (url, options) => {
    const path = new URL(url).pathname.replace('/repos/test/data/', '');
    const body = options.body && JSON.parse(options.body);
    if (path === 'commits/main') return Response.json({ sha: String(revision), commit: { tree: { sha: 'root' } } });
    if (path === 'git/trees/root') return Response.json({ tree: [...files.keys()].map(path => ({ path, sha: path, type: "blob", mode: "100644" })) });
    if (path.startsWith('contents/')) {
      assert.equal(new URL(url).searchParams.get('ref'), String(revision));
      return Response.json({ encoding: 'base64', content: Buffer.from(files.get(path.slice(9))).toString('base64') });
    }
    if (path === 'git/trees') {
      pending = body.tree;
      assert.equal(body.base_tree, 'root');
      assert.equal(pending.length, pending.some(f => f.sha === null) ? 3 : 2);
      return Response.json({ sha: 'tree' });
    }
    if (path === 'git/commits') {
      assert.deepEqual(body.parents, [String(revision)]);
      return Response.json({ sha: String(revision + 1) });
    }
    assert.equal(path, 'git/refs/heads/main');
    assert.equal(body.force, false);
    if (conflict) return new Response(null, { status: 409 });
    const before = new Map(files);
    for (const f of pending) {
      if (f.sha === null) files.delete(f.path);
      else files.set(f.path, f.sha ? before.get(f.sha) : f.content);
    }
    revision++;
    return Response.json({});
  };
  const server = createServer(github('test/data', 'main', 'dummy', request), {
    write: true, request: async () => Response.json({ base: 'CNY', date: '2026-01-01', rates }),
  });
  const client = new Client({ name: 'test', version: '1' });
  const [a,b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  await client.connect(b);
  t.after(() => client.close());
  async function call(name, args = {}, error) {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content[0].text;
    if (error) {
      assert.equal(result.isError, true);
      return assert.match(text, error);
    }
    assert.ok(!result.isError, text);
    return JSON.parse(text);
  }
  assert.equal((await call('get_assets')).snapshot, null);
  const add = { assetName: '测试', notes: '原备注', amount: 5, category: '其他', currency: 'OPT', revision: '0' };
  const { assetId } = await call('add_asset', add);
  await call('add_asset', add, /版本/);
  await call('update_asset', { revision: '1', assetId, amount: 3 });
  assert.equal((await call('get_summary')).byCurrency.OPT.valueInBase, 48);
  assert.equal((await call('get_assets')).snapshot.items[0].amount, 3);
  assert.equal((await call('get_assets')).snapshot.items[0].notes, '原备注');
  rates.USD = 0.25;
  await call('create_snapshot', { revision: '2' });
  assert.deepEqual((await call('get_trends')).map(e => e.totalInBase), [80,48,24]);
  conflict = true;
  await call('create_snapshot', { revision: '3' }, /409/);
  rates = {};
  await call('create_snapshot', { revision: '3' }, /汇率缺失/);
  assert.equal(revision, 3);
  conflict = false;
  rates.USD = 0.25;
  const schema = (await client.listTools()).tools.find(t => t.name === 'update_asset').inputSchema;
  assert.equal(schema.properties.notes.type, 'string');
  assert.deepEqual(schema.required.sort(), ['assetId', 'revision']);
  await call('update_asset', { revision: '3', assetId }, /amount/);
  await call('update_asset', { revision: '3', assetId, notes: '第一行\n第二行' });
  const item = (await call('get_assets')).snapshot.items[0];
  assert.equal(item.amount, 3);
  assert.equal(item.notes, '第一行\n第二行');
  await call('update_asset', { revision: '4', assetId, amount: 0, notes: '' });
  const cleared = (await call('get_assets')).snapshot.items[0];
  assert.equal(cleared.notes, '');
  assert.equal(cleared.amount, 0);
  const batch = await call('batch_update_assets', { revision:'5',
    updates:[{assetId, amount:2}], additions:[
      {assetName:'账户二', category:'现金', currency:'CNY', amount:20},
      {assetName:'账户三', category:'现金', currency:'CNY', amount:30},
    ],
  });
  assert.equal(batch.revision, '6');
  assert.equal(revision, 6);
  assert.equal((await call('get_trends')).length, 6);
  assert.equal((await call('get_assets')).snapshot.items.length, 3);
  assert.equal(batch.totalInBase, 66);
  const trends = await call('get_trends');
  const del = (filename, rev = revision) => ({ filename, confirm: filename, revision: String(rev) });
  const target = trends[2].filename;
  const path = 'snapshots/' + target, trash = 'snapshots/trash/' + target;
  const original = files.get(path);
  await call('delete_snapshot', del(target, 5), /版本/);
  await call('delete_snapshot', {...del(target), confirm: batch.filename}, /核对/);
  await call('delete_snapshot', del('2026-01-01_missing.json'), /唯一/);
  files.set(trash, 'existing');
  await call('delete_snapshot', del(target), /同名/);
  assert.equal(files.get(trash), 'existing');
  files.delete(trash);
  assert.equal(revision, 6);
  conflict = true;
  await call('delete_snapshot', del(target), /409/);
  assert.equal(files.get(path), original);
  assert.ok(!files.has(trash));
  conflict = false;
  rates = {}; // Deleting must not fetch rates or revalue anything.
  const deleted = await call('delete_snapshot', del(target));
  assert.equal(deleted.revision, '7');
  assert.equal(deleted.remaining, 5);
  assert.equal(deleted.latest.filename, batch.filename);
  assert.equal(files.get(trash), original);
  assert.ok(!files.has(path));
  const remaining = trends.filter(t => t.filename !== target);
  assert.deepEqual(await call('get_trends'), remaining);
  for (const entry of remaining.reverse()) {
    const result = await call('delete_snapshot', del(entry.filename));
    assert.deepEqual(result.latest, (await call('get_summary')).latest);
  }
  assert.equal((await call('get_assets')).snapshot, null);
  assert.deepEqual(await call('get_trends'), []);
  const first = await call('batch_update_assets', { revision:String(revision), replaceToday:true,
    additions:[{assetName:'现金', amount:10, category:'现金', currency:'CNY'}] });
  assert.equal(first.replaced, false);
  const firstFile = files.get('snapshots/' + first.filename);
  const patch = {updates:[{assetId:first.addedIds[0], amount:20}]};
  const second = await call('batch_update_assets', {...patch, revision:first.revision, replaceToday:false});
  assert.notEqual(second.filename, first.filename);
  const before = (await call('get_assets')).snapshot;
  const refresh = {revision:second.revision, replaceToday:true,
    updates:[{assetId:first.addedIds[0], amount:30, notes:'刷新'}]};
  conflict = true;
  await call('batch_update_assets', refresh, /409/);
  assert.deepEqual((await call('get_assets')).snapshot, before);
  assert.deepEqual((await call('get_trends')).map(e => e.totalInBase), [10,20]);
  conflict = false;
  const result = await call('batch_update_assets', refresh);
  assert.equal(result.replaced, true);
  assert.equal(result.filename, second.filename);
  assert.equal(Number(result.revision), Number(second.revision) + 1);
  assert.equal(files.get('snapshots/' + first.filename), firstFile);
  const after = (await call('get_assets')).snapshot;
  assert.equal(after.id, before.id);
  assert.equal(after.items[0].notes, '刷新');
  assert.equal(after.totalInBase, 30);
  assert.deepEqual((await call('get_trends')).map(e => e.totalInBase), [10,30]);
  await call('batch_update_assets', refresh, /版本/);
  files.set(path, original);
  files.delete('snapshots/index.json');
  await call('get_assets', {}, /不一致/);
});
