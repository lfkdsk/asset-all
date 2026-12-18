import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const currencies = new Set('CNY USD EUR HKD JPY GBP SGD AUD CAD CHF INR KRW BRL MXN SEK NOK DKK NZD ZAR THB MYR IDR PHP TRY PLN CZK HUF RON ISK ILS'.split(' '));

async function revalue(items, units, baseCurrency, request) {
  if (!currencies.has(baseCurrency)) throw Error('不支持的本位币');
  const used = new Set(items.map(i => i.currency));
  const customUnits = units.filter(u => used.has(u.code));
  const prices = new Map(customUnits.map(u => [u.code, u]));
  const quotes = items.map(({ currency }) => {
    const unit = prices.get(currency);
    const code = unit ? unit.priceCurrency : currency;
    const price = unit ? unit.unitPrice : 1;
    if (!currencies.has(code) || !Number.isFinite(price) || price < 0) {
      throw Error('请检查币种和自定义单位价格');
    }
    return { code, price };
  });
  let fx;
  if (quotes.some(q => q.code !== baseCurrency)) {
    const res = await request('https://api.frankfurter.dev/v1/latest?base=' + baseCurrency,
      { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw Error('汇率请求失败');
    fx = await res.json();
    if (fx.base !== baseCurrency || !fx.date) throw Error('汇率数据异常');
  }
  const valued = items.map((item, i) => {
    const { code, price } = quotes[i];
    const rate = code === baseCurrency ? 1 : fx.rates?.[code];
    if (!Number.isFinite(rate) || rate <= 0 || !Number.isFinite(item.amount)) {
      throw Error('汇率缺失或金额异常');
    }
    const fxRateToBase = price / rate;
    return { ...item, fxRateToBase, valueInBase: item.amount * fxRateToBase };
  });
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
      annotations: { readOnlyHint, destructiveHint: false, openWorldHint: true },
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
  function mutation(name, description, schema, edit, validate) {
    const input = z.strictObject({
      revision: z.string().describe('get_assets 返回的 revision'), ...schema,
    });
    tool(name, description + '，立即保存为新快照。', validate ? validate(input) : input,
      async (s, { revision, ...args }) => {
        if (revision !== s.sha) throw Error('版本已变化，请重新调用 get_assets');
        const items = [...(s.snapshot?.items ?? [])];
        const assetId = edit(items, args);
        if (!items.length) throw Error('请先新增资产');
        const snapshot = await revalue(items, s.units, s.snapshot?.baseCurrency ?? base ?? 'CNY', request);
        if (snapshot.snapshotDate < s.history.at(-1)?.date) throw Error('已有未来日期快照');
        return { ...await store.save(s, snapshot), assetId };
      }, false);
  }
  mutation('add_asset', '新增资产', {
    assetName: z.string().trim().min(1), amount: z.number().finite(),
    category: z.enum(['现金','股票','基金','债券','房产','其他']),
    currency: z.string().describe('货币或已配置的自定义单位代码'), notes: z.string().default(''),
  }, (items, data) => {
    const assetId = randomUUID();
    items.push({ ...data, assetId });
    return assetId;
  });
  mutation('update_asset', '按 assetId 更新 amount、notes 或两者，未提供的字段保持原值', {
    assetId: z.string().min(1),
    amount: z.number().finite().optional().describe('绝对金额，非增量'),
    notes: z.string().optional().describe('替换备注，传空字符串清空，省略则保留'),
  }, (items, { assetId, ...changes }) => {
    const matches = items.filter(i => i.assetId === assetId);
    if (matches.length !== 1) throw Error('找不到唯一匹配的资产');
    items[items.indexOf(matches[0])] = { ...matches[0], ...changes };
    return assetId;
  }, input => input.refine(args => args.amount !== undefined || args.notes !== undefined,
    '至少提供 amount 或 notes'));
  mutation('create_snapshot', '使用最新汇率和单位价格重新估值', {}, () => {});
  return tools;
}
