/**
 * 多流独立可复现随机数生成器（Mulberry32 + FNV-1a）
 * 严禁在核心逻辑中使用 Math.random()，统一通过命名流派生与推进。
 */

export type RngStreamName = 'map' | 'band' | 'draw' | 'shop' | 'event' | 'reward' | 'enemy';

export interface RngSnapshot {
  masterSeed: string;
  streams: Record<string, number>;
}

/** FNV-1a 32位哈希，将字符串种子映射为无符号32位整数 */
export function hashSeed(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) || 0x9e3779b9;
}

/** Mulberry32 单步推进，返回 [0, 1) 浮点数与下一状态 */
function nextMulberry32(state: number): [number, number] {
  let t = (state + 0x6d2b79f5) | 0;
  let r = Math.imul(t ^ (t >>> 15), 1 | t);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  const value = ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  return [value, t >>> 0];
}

export class SeededRngStream {
  private state: number;

  constructor(initialState: number) {
    this.state = initialState >>> 0;
  }

  /** 返回 [0, 1) 之间的随机浮点数 */
  next(): number {
    const [value, nextState] = nextMulberry32(this.state);
    this.state = nextState;
    return value;
  }

  /** 返回 [min, max] 之间的随机整数（含两端） */
  int(min: number, max: number): number {
    if (max < min) {
      throw new Error(`Invalid int range: [${min}, ${max}]`);
    }
    return min + Math.floor(this.next() * (max - min + 1));
  }

  /** 按概率 p (0~1) 返回布尔值 */
  chance(p: number): boolean {
    return this.next() < p;
  }

  /** 从非空数组中随机选取一个元素 */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array');
    }
    const idx = this.int(0, items.length - 1);
    return items[idx]!;
  }

  /** 原地 Fisher-Yates 洗牌并返回新数组 */
  shuffle<T>(items: readonly T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = this.int(0, i);
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    return copy;
  }

  getState(): number {
    return this.state;
  }
}

export class MultiStreamRng {
  readonly masterSeed: string;
  private readonly streams = new Map<string, SeededRngStream>();

  constructor(masterSeed: string, snapshot?: RngSnapshot) {
    this.masterSeed = masterSeed;
    if (snapshot) {
      for (const [name, state] of Object.entries(snapshot.streams)) {
        this.streams.set(name, new SeededRngStream(state));
      }
    }
  }

  stream(name: RngStreamName | string): SeededRngStream {
    let instance = this.streams.get(name);
    if (!instance) {
      instance = new SeededRngStream(hashSeed(`${this.masterSeed}::${name}`));
      this.streams.set(name, instance);
    }
    return instance;
  }

  snapshot(): RngSnapshot {
    const streams: Record<string, number> = {};
    for (const [name, s] of this.streams.entries()) {
      streams[name] = s.getState();
    }
    return { masterSeed: this.masterSeed, streams };
  }
}
