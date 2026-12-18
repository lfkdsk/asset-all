// Only top-level values enter portfolio totals. See the corresponding browser function in app.js.
export function priceAsset(item, rate) {
  const fxRateToBase = rate(item.currency);
  const children = item.children || [];
  if (!Number.isFinite(fxRateToBase) || fxRateToBase < 0) throw Error('无效汇率或单价');
  if (!children.length) {
    if (item.totalMode === 'auto') throw Error('自动汇总至少需要一个子项');
    const valueInBase = item.amount * fxRateToBase;
    if (!Number.isFinite(item.amount) || !Number.isFinite(valueInBase)) throw Error('金额异常');
    return { ...item, fxRateToBase, valueInBase };
  }
  const valued = children.map(child => {
    if (child.children?.length) throw Error('仅支持一级子项');
    return priceAsset(child, rate);
  });
  const totalMode = item.totalMode || 'manual';
  const sum = valued.reduce((n, child) => n + child.valueInBase, 0);
  if (totalMode === 'auto' && !fxRateToBase) throw Error('自动汇总需要有效的账户单价');
  const amount = totalMode === 'auto' ? sum / fxRateToBase : item.amount;
  const valueInBase = totalMode === 'auto' ? sum : amount * fxRateToBase;
  if (![sum, amount, valueInBase].every(Number.isFinite)) throw Error('金额异常');
  return { ...item, amount, totalMode, children: valued, fxRateToBase, valueInBase };
}
