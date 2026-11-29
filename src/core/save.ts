/**
 * 房间级自动存档与防坏档双槽备份（纯逻辑层，通过 StorageAdapter 注入存储）
 */

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SaveEnvelope<T> {
  schemaVersion: 1;
  savedAt: string;
  checksum: number;
  data: T;
}

const PRIMARY_KEY = 'fifteen_band_v4_save_primary';
const BACKUP_KEY = 'fifteen_band_v4_save_backup';

/** 计算轻量确定性校验和，用于防坏档检测 */
export function computeChecksum(raw: string): number {
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function saveRoomSnapshot<T>(
  storage: StorageAdapter,
  data: T,
  savedAt = new Date().toISOString(),
): void {
  const previousPrimary = storage.getItem(PRIMARY_KEY);
  if (previousPrimary !== null) {
    storage.setItem(BACKUP_KEY, previousPrimary);
  }

  const serializedData = JSON.stringify(data);
  const envelope: SaveEnvelope<T> = {
    schemaVersion: 1,
    savedAt,
    checksum: computeChecksum(serializedData),
    data,
  };
  storage.setItem(PRIMARY_KEY, JSON.stringify(envelope));
}

function tryParseEnvelope<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SaveEnvelope<T>>;
    if (parsed.schemaVersion !== 1 || parsed.data === undefined || typeof parsed.checksum !== 'number') {
      return null;
    }
    const expected = computeChecksum(JSON.stringify(parsed.data));
    if (expected !== parsed.checksum) {
      return null;
    }
    return parsed.data;
  } catch {
    return null;
  }
}

/** 优先读取主存档；若主存档损坏则自动回退到备份存档 */
export function loadRoomSnapshot<T>(storage: StorageAdapter): {
  data: T | null;
  recoveredFromBackup: boolean;
} {
  const primary = tryParseEnvelope<T>(storage.getItem(PRIMARY_KEY));
  if (primary !== null) {
    return { data: primary, recoveredFromBackup: false };
  }

  const backup = tryParseEnvelope<T>(storage.getItem(BACKUP_KEY));
  if (backup !== null) {
    return { data: backup, recoveredFromBackup: true };
  }

  return { data: null, recoveredFromBackup: false };
}

export function clearRoomSnapshots(storage: StorageAdapter): void {
  storage.removeItem(PRIMARY_KEY);
  storage.removeItem(BACKUP_KEY);
}
