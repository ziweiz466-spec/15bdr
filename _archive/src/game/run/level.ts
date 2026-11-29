/**
 * 角色等级：累计经验阈值 0/1/3/6 对应 Lv0–Lv3。
 * 独立成文件，避免 run 与 events 互相 import。
 */
export const LEVEL_THRESHOLDS = [0, 1, 3, 6] as const;

export function levelForExp(exp: number): number {
  if (exp >= LEVEL_THRESHOLDS[3]) return 3;
  if (exp >= LEVEL_THRESHOLDS[2]) return 2;
  if (exp >= LEVEL_THRESHOLDS[1]) return 1;
  return 0;
}

export function expToNextLevel(exp: number): number {
  const level = levelForExp(exp);
  if (level >= 3) return 0;
  return LEVEL_THRESHOLDS[level + 1]! - exp;
}
