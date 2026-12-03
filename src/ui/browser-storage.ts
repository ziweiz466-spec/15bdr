/**
 * 浏览器持久化适配层（将 window.localStorage 适配为纯逻辑层的 StorageAdapter）
 * 若浏览器禁用存储或触发配额异常，自动降级为内存 Map，防止崩溃。
 */
import type { StorageAdapter } from '../core/save';

export function createBrowserStorage(): StorageAdapter {
  const memoryFallback = new Map<string, string>();

  const hasLocalStorage = (() => {
    try {
      const probeKey = '__fifteen_band_probe__';
      window.localStorage.setItem(probeKey, '1');
      window.localStorage.removeItem(probeKey);
      return true;
    } catch {
      return false;
    }
  })();

  if (!hasLocalStorage) {
    return {
      getItem: (key) => memoryFallback.get(key) ?? null,
      setItem: (key, value) => {
        memoryFallback.set(key, value);
      },
      removeItem: (key) => {
        memoryFallback.delete(key);
      },
    };
  }

  return {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
}

/** 仅用于 ?dev=1 调试面板测试防坏档回退：人为破坏主存档槽 */
export function corruptPrimarySaveForDev(storage: StorageAdapter): void {
  storage.setItem('fifteen_band_v4_save_primary', '{"corrupted":true');
}
