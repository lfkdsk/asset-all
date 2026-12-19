import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './worker.js';

const env = { MUSE_KEY: 'x'.repeat(64) };
function send(path, body = {}, settings = env, key = env.MUSE_KEY) {
  const request = new Request('https://example.org/' + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: {
      Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
  });
  return handle(request, settings, () => ({
    load: async () => ({ history: [], sha: 'current', units: [] }),
  }));
}

test('Muse authentication, validation and revision checks', async () => {
  assert.equal((await send('get_assets', {}, {})).status, 503);
  assert.equal((await send('get_assets', {}, env, 'wrong')).status, 401);
  assert.equal((await send('get_trends', { limit: -1 })).status, 400);
  assert.equal((await send('get_assets', { repo: 'other' })).status, 400);
  assert.equal((await send('add_asset')).status, 404);
  const response = await send('get_assets');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).revision, 'current');
  assert.equal((await send('create_snapshot', { revision: 'old' }, { ...env, ASSET_WRITE: '1' })).status, 409);
});

test('stateless MCP discovery and tool call', async () => {
  const rpc = (method, params = {}) => send('mcp', { jsonrpc: '2.0', id: 1, method, params });
  assert.equal((await send('mcp', {}, env, '')).status, 401);
  const list = await rpc('tools/list');
  assert.equal((await list.json()).result.tools.length, 3);
  const response = await rpc('tools/call', { name: 'get_trends', arguments: {} });
  assert.equal((await response.json()).result.content[0].text, '[]');
});

test('discovery works before data credentials are provisioned', async () => {
  const response = await handle(new Request('https://example.org/mcp', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + env.MUSE_KEY, 'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  }), env);
  assert.equal((await response.json()).result.tools.length, 3);
});

test('JSON update_asset supports notes alone or alongside an amount', async () => {
  const snapshot = { baseCurrency: 'CNY', items: [{
    assetId: 'one', currency: 'CNY', amount: 20, notes: 'old',
  }] };
  const update = patch => handle(new Request('https://example.org/update_asset', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.MUSE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: 'current', assetId: 'one', ...patch }),
  }), { ...env, ASSET_WRITE: '1' }, () => ({
    load: async () => ({ history: [], sha: 'current', units: [], snapshot }),
    save: async (_, next) => next.items[0],
  }));
  assert.equal((await update({})).status, 400);
  assert.equal((await update({ notes: null })).status, 400);
  const item = await (await update({ notes: 'new' })).json();
  assert.equal(item.notes, 'new');
  assert.equal(item.amount, 20);
  const both = await (await update({ notes: 'new', amount: 30 })).json();
  assert.equal(both.notes, 'new');
  assert.equal(both.amount, 30);
});

test('batch API requires write access and rejects empty or invalid changes', async () => {
  const path = 'batch_update_assets';
  const write = { ...env, ASSET_WRITE:'1' };
  const data = {revision:'current', updates:[{assetId:'unknown',amount:1}]};
  assert.equal((await send(path,data)).status,404);
  assert.equal((await send(path,{revision:'current',updates:[]},write)).status,400);
  const response = await send(path,data,write);
  assert.equal(response.status,400);
  assert.equal((await response.json()).error,'invalid_batch');
});

test('delete_asset needs write access, revision and exact name', async () => {
  const write = { ...env, ASSET_WRITE:'1' };
  const input = { revision:'current',assetId:'x',confirm:'X' };
  assert.equal((await send('delete_asset',input)).status,404);
  assert.equal((await send('delete_asset',{...input,confirm:''},write)).status,400);
  assert.equal((await send('delete_asset',{...input,revision:'old'},write)).status,409);
  assert.equal((await (await send('delete_asset',input,write)).json()).error,'invalid_delete');
});

test('delete_snapshot is write-only and requires an exact indexed filename', async () => {
  const write = { ...env, ASSET_WRITE: '1' };
  const filename = '2026-01-01_test.json';
  const input = {revision:'current',filename,confirm:filename};
  assert.equal((await send('delete_snapshot',input)).status,404);
  assert.equal((await send('delete_snapshot',{...input,revision:'old'},write)).status,409);
  for (const patch of [{confirm:undefined},{filename:'../index.json'},{filename:'2026-01-01'}]) {
    assert.equal((await (await send('delete_snapshot',{...input,...patch},write)).json()).error,'invalid_input');
  }
  assert.equal((await (await send('delete_snapshot',input,write)).json()).error,'invalid_delete');
});
