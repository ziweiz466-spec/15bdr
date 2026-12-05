/**
 * 浏览器端用户偏好持久化（演出倍速 / 静音开关）
 * 独立于房间存档键，清除对局存档不会重置玩家偏好；Node/无存储环境自动降级。
 */
import type { StorageAdapter } from '../core/save';
import type { SpeedMode } from './battle-hud';

export const USER_PREFS_STORAGE_KEY = 'fifteen_band_v4_prefs';

export interface UserPrefs {
  speed: SpeedMode;
  muted: boolean;
}

const DEFAULT_PREFS: UserPrefs = {
  speed: 1,
  muted: false,
};

function isValidSpeed(val: unknown): val is SpeedMode {
  return val === 1 || val === 2 || val === 5;
}

function getDefaultBrowserStorage(): Pick<StorageAdapter, 'getItem' | 'setItem'> | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadUserPrefs(
  storage: Pick<StorageAdapter, 'getItem'> | null = getDefaultBrowserStorage(),
): UserPrefs {
  if (!storage) return { ...DEFAULT_PREFS };
  try {
    const raw = storage.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      speed: isValidSpeed(parsed.speed) ? parsed.speed : DEFAULT_PREFS.speed,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_PREFS.muted,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveUserPrefs(
  patch: Partial<UserPrefs>,
  storage: Pick<StorageAdapter, 'getItem' | 'setItem'> | null = getDefaultBrowserStorage(),
): UserPrefs {
  const next: UserPrefs = {
    ...loadUserPrefs(storage),
    ...patch,
  };
  if (storage) {
    try {
      storage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 隐私模式或配额受限时静默忽略
    }
  }
  return next;
}
