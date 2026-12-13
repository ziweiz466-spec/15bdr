/**
 * 局外渐进解锁持久化（纯逻辑，通过 StorageAdapter 读写，严禁直接访问浏览器 API）
 * 用于控制「启程祝福」首局直装 → 第 2 局起 2 选 1 → 抵达/击败第 1 幕 Boss 后永久 3 选 1。
 */
import type { StorageAdapter } from '../core/save';

export const META_PROGRESS_STORAGE_KEY = 'fifteen_band_v4_meta_progress';

export type BlessingUnlockTier = 'auto_warmup' | 'choice_2' | 'choice_3';

export interface MetaProgress {
  /** 已正式开启的局数（不含沙盒与显式跳过祝福的模拟局） */
  runsStarted: number;
  /** 是否曾抵达或击败第 1 幕 Boss */
  reachedAct1Boss: boolean;
}

export function createDefaultMetaProgress(): MetaProgress {
  return { runsStarted: 0, reachedAct1Boss: false };
}

export function loadMetaProgress(storage: Pick<StorageAdapter, 'getItem'>): MetaProgress {
  try {
    const raw = storage.getItem(META_PROGRESS_STORAGE_KEY);
    if (!raw) return createDefaultMetaProgress();
    const parsed = JSON.parse(raw) as Partial<MetaProgress>;
    return {
      runsStarted:
        typeof parsed.runsStarted === 'number' && Number.isFinite(parsed.runsStarted) && parsed.runsStarted > 0
          ? Math.floor(parsed.runsStarted)
          : 0,
      reachedAct1Boss: Boolean(parsed.reachedAct1Boss),
    };
  } catch {
    return createDefaultMetaProgress();
  }
}

export function saveMetaProgress(
  storage: Pick<StorageAdapter, 'setItem'>,
  progress: MetaProgress,
): MetaProgress {
  const normalized: MetaProgress = {
    runsStarted: Math.max(0, Math.floor(progress.runsStarted)),
    reachedAct1Boss: Boolean(progress.reachedAct1Boss),
  };
  try {
    storage.setItem(META_PROGRESS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // 存储不可用或受限时静默降级
  }
  return normalized;
}

export function recordMetaRunStarted(storage: StorageAdapter): MetaProgress {
  const cur = loadMetaProgress(storage);
  return saveMetaProgress(storage, {
    ...cur,
    runsStarted: cur.runsStarted + 1,
  });
}

export function markMetaAct1BossReached(storage: StorageAdapter): MetaProgress {
  const cur = loadMetaProgress(storage);
  if (cur.reachedAct1Boss) return cur;
  return saveMetaProgress(storage, {
    ...cur,
    reachedAct1Boss: true,
  });
}

export function getBlessingUnlockTier(meta: MetaProgress, devMode = false): BlessingUnlockTier {
  if (devMode || meta.reachedAct1Boss) return 'choice_3';
  if (meta.runsStarted <= 0) return 'auto_warmup';
  return 'choice_2';
}
