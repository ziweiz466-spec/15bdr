/**
 * 统一大数字与倍率格式化模块（D-018 #5）
 * <10,000 原值；10,000–999,999 紧凑缩写（如 12.4K）；≥1,000,000 科学计数法（如 1.42e6）。
 */

export function formatCompactNumber(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const sign = val < 0 ? '-' : '';
  const abs = Math.abs(Math.round(val));
  if (abs >= 1_000_000) {
    return `${sign}${abs.toExponential(2).replace('+', '')}`;
  }
  if (abs >= 10_000) {
    const k = abs / 1000;
    if (k >= 999.95) return `${sign}${abs.toExponential(2).replace('+', '')}`;
    return `${sign}${k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `${sign}${abs}`;
}

export function formatMultiplier(val: number): string {
  if (!Number.isFinite(val)) return '1.00';
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return val.toExponential(2).replace('+', '');
  if (abs >= 10_000) return `${(val / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  return val.toFixed(2);
}
