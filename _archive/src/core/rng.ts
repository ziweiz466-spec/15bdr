/**
 * 确定性随机数生成器（mulberry32）。
 *
 * 规则：游戏内一切随机都必须经由本模块，禁止使用 Math.random。
 * 状态可序列化，用于存档与复现。
 */

export interface RngState {
  /** 32 位无符号内部状态 */
  readonly s: number;
}

export interface Rng {
  /** 返回 [0, 1) 的浮点数 */
  next(): number;
  /** 返回 [0, maxExclusive) 的整数 */
  int(maxExclusive: number): number;
  /** 等概率取一个元素 */
  pick<T>(items: readonly T[]): T;
  /** 返回打乱后的新数组（不修改入参） */
  shuffle<T>(items: readonly T[]): T[];
  /** 当前状态快照 */
  state(): RngState;
}

/** 将字符串或数字种子散列为 32 位无符号整数（FNV-1a）。 */
export function hashSeed(seed: number | string): number {
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  const str = String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

class Mulberry32 implements Rng {
  private a: number;

  constructor(state: number) {
    this.a = state >>> 0;
  }

  next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(maxExclusive: number): number {
    if (!Number.isInteger(maxExclusive) || maxExclusive <= 0) {
      throw new RangeError(`int() 需要正整数上界，收到 ${maxExclusive}`);
    }
    return Math.floor(this.next() * maxExclusive);
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new RangeError('pick() 不能用于空数组');
    }
    return items[this.int(items.length)] as T;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      const tmp = out[i] as T;
      out[i] = out[j] as T;
      out[j] = tmp;
    }
    return out;
  }

  state(): RngState {
    return { s: this.a };
  }
}

export function createRng(seed: number | string): Rng {
  return new Mulberry32(hashSeed(seed));
}

export function rngFromState(state: RngState): Rng {
  return new Mulberry32(state.s);
}

/** 由任意数字稳定生成 6–8 位合法种子（兼容旧数字种子）。 */
export function seedFromNumber(seed: number, length = 6): string {
  const size = Math.max(6, Math.min(8, Math.trunc(length)));
  let value = seed >>> 0;
  let out = '';
  for (let i = 0; i < size; i++) {
    out += SEED_ALPHABET[value % SEED_ALPHABET.length];
    value = Math.floor(value / SEED_ALPHABET.length);
  }
  return out;
}

/** 主种子字符集：去掉容易混淆的 0/O/1/I/L。 */
export const SEED_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** 规范化玩家输入；长度 6–8，仅允许大写字母与数字（排除易混淆字符）。 */
export function normalizeMasterSeed(input: string): string | null {
  const seed = input.trim().toUpperCase();
  if (seed.length < 6 || seed.length > 8) return null;
  for (const ch of seed) {
    if (!SEED_ALPHABET.includes(ch)) return null;
  }
  return seed;
}

/** 生成 6–8 位随机主种子。 */
export function randomMasterSeed(length = 6): string {
  const size = Math.max(6, Math.min(8, Math.trunc(length)));
  const bytes = new Uint8Array(size);
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let i = 0; i < size; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (const byte of bytes) out += SEED_ALPHABET[byte % SEED_ALPHABET.length];
  return out;
}

export type RngStream = 'map' | 'card' | 'relic' | 'event' | 'combat';

/** 从主种子派生一条独立流的起始种子。 */
export function streamSeed(masterSeed: string, stream: RngStream, counter = 0): number {
  return hashSeed(`seed:${masterSeed}:${stream}:${counter}`);
}
