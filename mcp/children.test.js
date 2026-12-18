import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { priceAsset } from './asset-values.js';
import { createTools } from './tools.js';

function fixture() {
  const saved = [];
  const store = {
    async load() {
      return {sha:String(saved.length), history:[], snapshot:saved.at(-1),
        units:[{ code:'OPT', name:'期权', unitPrice:2, priceCurrency:'USD' }]};
    },
    async save(state, snapshot) {
      saved.push(snapshot);
      return {revision:String(saved.length)};
    },
  };
  const tools = createTools(store, { write:true,
    request:async () => Response.json({base:'CNY',date:'2026-12-18',rates:{USD:0.125}}) });
  const call = (name, args = {}) => {
    const tool = tools.get(name);
    return tool.execute(tool.inputSchema.parse(args));
  };
  return {call,saved};
}

const account = {assetName:'账户', category:'股票', currency:'USD', notes:'账户备注'};
const stock = {assetName:'A', category:'股票', currency:'OPT', amount:2, notes:'期权备注'};
const cash = {assetName:'B', category:'现金', currency:'CNY', amount:16};

test('batch child add and edit, direct child update and historical isolation', async () => {
  const {call,saved} = fixture();
  const {assetId} = await call('add_asset', {revision:'0', ...account, totalMode:'auto', children:[stock,cash]});
  assert.equal(saved[0].items[0].amount,6);
  assert.equal(saved[0].totalInBase,48);
  assert.equal(saved[0].customUnits[0].code,'OPT');
  const [first,second] = saved[0].items[0].children;
  await call('update_asset',{revision:'1',assetId,children:[
    {assetId:first.assetId, amount:3}, {assetId:second.assetId, notes:'已核对'},
    {...cash,assetName:'C',amount:8},
  ]});
  assert.equal(saved.length,2);
  assert.equal(saved[1].totalInBase,72);
  assert.equal(saved[0].items[0].children[0].amount,2);
  await call('update_asset',{revision:'2',assetId:second.assetId,amount:0});
  const latest = (await call('get_assets')).snapshot;
  assert.equal(latest.totalInBase,56);
  assert.equal(latest.items[0].children[0].notes,'期权备注');
  assert.equal(latest.items[0].children[1].notes,'已核对');
  assert.equal(latest.items[0].notes,'账户备注');
  assert.deepEqual(Object.keys((await call('get_summary')).byCurrency),['USD']);
  await assert.rejects(call('update_asset',{revision:'3',assetId,amount:100}),/自动汇总/);
  await assert.rejects(call('update_asset',{revision:'3',assetId,children:[{assetId:'no',amount:1}]}),/无效/);
  await assert.rejects(call('update_asset',{revision:'3',assetId:first.assetId,children:[cash]}),/一级/);
  assert.equal(saved.length,3);
});

test('manual amount stays authoritative until explicitly switched to auto', async () => {
  const {call,saved} = fixture();
  const {assetId} = await call('add_asset',{revision:'0',...account,amount:100});
  await call('update_asset',{revision:'1',assetId,children:[cash]});
  assert.equal(saved[1].items[0].totalMode,'manual');
  assert.equal(saved[1].totalInBase,800);
  await call('update_asset',{revision:'2',assetId,totalMode:'auto'});
  assert.equal(saved[2].totalInBase,16);
  await call('update_asset',{revision:'3',assetId,totalMode:'manual',amount:75});
  assert.equal(saved[3].totalInBase,600);
  await assert.rejects(call('update_asset',{revision:'4',assetId,children:[{...cash,currency:'EUR'}]}),/汇率缺失/);
  assert.equal(saved.length,4);
});

test('the standalone browser bundle uses the same pricing function as Muse', () => {
  const browser = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  assert.ok(browser.includes(priceAsset.toString()));
});
