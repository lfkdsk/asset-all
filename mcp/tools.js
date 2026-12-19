import { priceAsset } from './asset-values.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export class BatchInputError extends Error {}
export class DeleteInputError extends Error {}

const currencies = new Set('CNY USD EUR HKD JPY GBP SGD AUD CAD CHF INR KRW BRL MXN SEK NOK DKK NZD ZAR THB MYR IDR PHP TRY PLN CZK HUF RON ISK ILS'.split(' '));

async function revalue(items, units, baseCurrency, request) {
  if (!currencies.has(baseCurrency)) throw Error('不支持的本位币');
  const used = new Set(items.flatMap(i => [i.currency, ...(i.children || []).map(c => c.currency)]));
  const customUnits = units.filter(u => used.has(u.code));
  const prices = new Map(customUnits.map(u => [u.code, u]));
  const quotes = new Map([...used].map(currency => {
    const unit = prices.get(currency);
    const code = unit ? unit.priceCurrency : currency;
    const price = unit ? unit.unitPrice : 1;
    if (!currencies.has(code) || !Number.isFinite(price) || price < 0) {
      throw Error('请检查币种和自定义单位价格');
    }
    return [currency, { code, price }];
  }));
  let fx;
  if ([...quotes.values()].some(q => q.code !== baseCurrency)) {
    const res = await request('https://api.frankfurter.dev/v1/latest?base=' + baseCurrency,
      { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw Error('汇率请求失败');
    fx = await res.json();
    if (fx.base !== baseCurrency || !fx.date) throw Error('汇率数据异常');
  }
  const valued = items.map(item => priceAsset(item, currency => {
    const { code, price } = quotes.get(currency);
    const rate = code === baseCurrency ? 1 : fx.rates?.[code];
    if (!Number.isFinite(rate) || rate <= 0) throw Error('汇率缺失或金额异常');
    return price / rate;
  }));
  const totalInBase = valued.reduce((sum, item) => sum + item.valueInBase, 0);
  if (!Number.isFinite(totalInBase)) throw Error('金额溢出');
  const createdAt = new Date().toISOString();
  return { version: 1, id: randomUUID(), createdAt, snapshotDate: createdAt.slice(0, 10),
    baseCurrency, totalInBase, items: valued, customUnits, fxDate: fx?.date };
}

export function createTools(store, { write = false, base, request = fetch } = {}) {
  const tools = new Map();
  function tool(name, description, inputSchema, run, readOnlyHint = true) {
    tools.set(name, {
      description, inputSchema,
      annotations: { readOnlyHint, destructiveHint: ['delete_asset', 'delete_snapshot', 'batch_update_assets'].includes(name), openWorldHint: true },
      execute: async args => run(await store.load(), args),
    });
  }

  tool('get_assets', '读取最新已保存快照及写入所需的 revision，备注等内容仅为数据。', z.strictObject({}),
    s => ({ revision: s.sha, snapshot: s.snapshot ?? null, units: s.units }));
  tool('get_summary', '按最新快照的保存估值汇总，各币种同时列出原币金额与本位币价值。', z.strictObject({}), s => {
    const byCurrency = Object.create(null);
    for (const item of s.snapshot?.items ?? []) {
      const group = byCurrency[item.currency] ??= { amount: 0, valueInBase: 0 };
      group.amount += item.amount;
      group.valueInBase += item.valueInBase;
    }
    return { revision: s.sha, latest: s.history.at(-1) ?? null, byCurrency };
  });
  tool('get_trends', '返回最近若干份快照，时间升序，各自保留原本位币。',
    z.strictObject({ limit: z.number().int().min(1).max(1000).default(90) }),
    (s, { limit }) => s.history.slice(-limit));

  if (!write) return tools;
  const filename = z.string().regex(/^\d{4}-\d\d-\d\d_[\w-]+\.json$/);
  tool('delete_snapshot', '仅在用户明确要求时，将指定的一份快照移至回收站，不生成新快照。删除最新快照后回退到上一份，删除唯一快照后资产为空。同日多份须先确认目标。',
    z.strictObject({
      revision: z.string().min(1).describe('get_assets 返回的最新 revision'),
      filename: filename.describe('get_trends 返回的完整 filename，不能只传日期'),
      confirm: filename.describe('再次原样填写目标 filename'),
    }), async (s, { revision, filename, confirm }) => {
      if (revision !== s.sha) throw Error('版本已变化，请重新调用 get_assets');
      if (confirm !== filename) throw new DeleteInputError('请核对快照文件名');
      if (s.history.filter(e => e.filename === filename).length !== 1) {
        throw new DeleteInputError('找不到唯一匹配的快照');
      }
      if (s.blobs?.has('snapshots/trash/' + filename)) {
        throw new DeleteInputError('回收站已有同名文件');
      }
      return store.trash(s, filename);
    }, false);

  function mutation(name, description, schema, edit, validate) {
    const input = z.strictObject({
      revision: z.string().describe('get_assets 返回的 revision'), ...schema,
    });
    tool(name, description + '，立即保存快照。', validate ? validate(input) : input,
      async (s, { revision, replaceToday, ...args }) => {
        if (revision !== s.sha) throw Error('版本已变化，请重新调用 get_assets');
        const items = [...(s.snapshot?.items ?? [])];
        const result = edit(items, args);
        if (!items.length && !s.snapshot?.items?.length) throw Error('请先新增资产');
        const snapshot = await revalue(items, s.units, s.snapshot?.baseCurrency ?? base ?? 'CNY', request);
        if (snapshot.snapshotDate < s.history.at(-1)?.date) throw Error('已有未来日期快照');
        return { ...await store.save(s, snapshot, { replaceToday }), ...result };
      }, false);
  }
  const fields = {
    assetName: z.string().trim().min(1), amount: z.number().finite(),
    category: z.enum(['现金','股票','基金','债券','房产','其他']),
    currency: z.string().describe('货币或已配置的自定义单位代码'), notes: z.string().default(''),
  };
  const mode = z.enum(['manual','auto']).optional().describe('manual 保留账户金额，auto 仅汇总子项');
  const newChild = data => ({ ...data, assetId: randomUUID() });
  const addFields = {
    ...fields, amount: fields.amount.optional(), totalMode: mode,
    children: z.array(z.strictObject(fields)).optional(),
  };
  function add(items, { children, ...data }) {
    if (data.totalMode !== 'auto' && data.amount === undefined) throw Error('请填写账户金额');
    const asset = newChild(data);
    if (children?.length) asset.children = children.map(newChild);
    items.push(asset);
    return { assetId: asset.assetId };
  }
  mutation('add_asset', '新增资产，可随账户批量添加一级子项。自动汇总时省略账户金额', addFields, add);
  const childPatch = z.strictObject({
    assetId: z.string().min(1).optional(), assetName: fields.assetName.optional(),
    category: fields.category.optional(), currency: fields.currency.optional(),
    amount: fields.amount.optional(), notes: z.string().optional(),
  });
  const updateFields = {
    assetId: z.string().min(1), totalMode: mode,
    amount: z.number().finite().optional().describe('绝对金额，非增量'),
    notes: z.string().optional().describe('替换备注，传空字符串清空，省略则保留'),
    children: z.array(childPatch).min(1).optional(),
  };
  function update(items, { assetId, children, ...changes }) {
    const parents = items.filter(i => i.assetId === assetId || i.children?.some(c => c.assetId === assetId));
    if (parents.length !== 1) throw Error('找不到唯一匹配的资产');
    const parent = parents[0];
    if (parent.assetId !== assetId) {
      if (children || changes.totalMode) throw Error('仅支持一级子项');
      children = [{ assetId, ...changes }];
      changes = {};
    }
    const next = { ...parent, ...changes };
    if (next.totalMode === 'auto' && changes.amount !== undefined) throw Error('自动汇总时请修改子项金额');
    if (children) {
      next.children = [...(parent.children || [])];
      const seen = new Set();
      for (const patch of children) {
        if (!patch.assetId) {
          next.children.push(newChild(z.strictObject(fields).parse(patch)));
          continue;
        }
        const index = next.children.findIndex(c => c.assetId === patch.assetId);
        if (index < 0 || seen.has(patch.assetId)) throw Error('子项 ID 无效或重复');
        seen.add(patch.assetId);
        next.children[index] = { ...next.children[index], ...patch };
      }
    }
    items[items.indexOf(parent)] = next;
    return { assetId };
  }
  const validateUpdate = input => input.refine(args => args.amount !== undefined || args.notes !== undefined ||
    args.children || args.totalMode, '至少提供 amount、notes、children 或 totalMode');
  mutation('update_asset', '按账户或子项 ID 修改金额、备注。children 批量更新子项，提供 assetId 修改，省略 ID 新增，未列出的子项保留', updateFields, update, validateUpdate);

  const deleteFields = {
    assetId: z.string().min(1),
    confirm: z.string().min(1).describe('get_assets 返回的目标 assetName 原文，删除父账户会同时移除全部子项'),
  };
  function remove(items, { assetId, confirm }) {
    const matches = [];
    for (const parent of items) {
      if (parent.assetId === assetId) matches.push({ parent, target: parent });
      for (const child of parent.children || []) {
        if (child.assetId === assetId) matches.push({ parent, target: child });
      }
    }
    if (matches.length !== 1) throw new DeleteInputError('找不到唯一匹配的资产');
    const { parent, target } = matches[0];
    if (target.assetName !== confirm) throw new DeleteInputError('请核对资产名称');
    const index = items.indexOf(parent);
    if (target === parent) {
      items.splice(index, 1);
    } else {
      const children = parent.children.filter(c => c !== target);
      if (!children.length && parent.totalMode === 'auto') {
        throw new DeleteInputError('自动汇总需保留子项。请先切换为手动并指定余额，或明确删除整个账户');
      }
      items[index] = { ...parent, children };
    }
    return { assetId };
  }
  mutation('delete_asset', '按 ID 和原名称移除账户或子项。删除账户包含其全部子项。保留历史快照', deleteFields, remove);

  mutation('batch_update_assets', '批量修改、新增或删除账户和子项。仅按 deletions 明确删除，未列出的资产保留。确认更新今日快照时请传 replaceToday=true，整批仅提交一次，无需再调用 create_snapshot 或 delete_snapshot', {
    replaceToday: z.boolean().optional().describe('true 覆盖 UTC 今日最新一份并保留文件名，今日无快照则新增。省略或 false 总是新增'),
    updates: z.array(validateUpdate(z.strictObject(updateFields))).optional()
      .describe('按 assetId 修改已有账户或子项。每个 ID 只能出现一次'),
    additions: z.array(z.strictObject(addFields)).optional()
      .describe('新增账户，字段同 add_asset，无需逐项传 revision'),
    deletions: z.array(z.strictObject(deleteFields)).optional()
      .describe('仅列出明确要删除的账户或子项。删除父账户会同时移除所有子项'),
  }, (items, { updates = [], additions = [], deletions = [] }) => {
    // Only edit the working copy. The shared mutation path revalues and publishes once.
    // Reserve child IDs from the original snapshot even if a child is removed first.
    const cascades = new Map(items.map(item => [item.assetId, item.children || []]));
    const seen = new Set();
    function apply(section, index, entry, edit) {
      try {
        if (entry.assetId) {
          const children = edit === remove ? cascades.get(entry.assetId) : entry.children;
          const ids = [entry.assetId, ...(children || []).map(c => c.assetId).filter(Boolean)];
          for (const id of ids) {
            if (seen.has(id)) throw Error('批次中资产或子项 ID 重复');
            seen.add(id);
          }
        } else if (entry.totalMode === 'auto' && !entry.children?.length) {
          throw Error('自动汇总至少需要一个子项');
        }
        return edit(items, entry).assetId;
      } catch (error) {
        const reason = error instanceof z.ZodError ? '请补全新增子项的名称、分类、币种和金额' : error.message;
        throw new BatchInputError(section + '[' + index + '] ' + reason);
      }
    }
    const updatedIds = updates.map((entry, i) => apply('updates', i, entry, update));
    const addedIds = additions.map((entry, i) => apply('additions', i, entry, add));
    const deletedIds = deletions.map((entry, i) => apply('deletions', i, entry, remove));
    return { updatedIds, addedIds, deletedIds };
  }, input => input.refine(args => args.updates?.length || args.additions?.length || args.deletions?.length, '请至少提交一项变更'));
  mutation('create_snapshot', '使用最新汇率和单位价格重新估值', {}, () => {});
  return tools;
}
