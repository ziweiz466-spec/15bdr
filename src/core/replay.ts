/**
 * 操作序列回放与排错包导出（种子 + 版本 + 操作流）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器全局对象。
 */

export interface ReplayAction {
  seq: number;
  type: string;
  payload?: unknown;
  atTurn?: number;
}

export interface ReplayBundle {
  version: 'v4';
  seed: string;
  createdAt: string;
  actions: ReplayAction[];
}

export class ReplayRecorder {
  private readonly seed: string;
  private readonly createdAt: string;
  private readonly actions: ReplayAction[] = [];

  constructor(seed: string, createdAt = new Date().toISOString()) {
    this.seed = seed;
    this.createdAt = createdAt;
  }

  record(type: string, payload?: unknown, atTurn?: number): ReplayAction {
    const action: ReplayAction = {
      seq: this.actions.length + 1,
      type,
      ...(payload !== undefined ? { payload } : {}),
      ...(atTurn !== undefined ? { atTurn } : {}),
    };
    this.actions.push(action);
    return action;
  }

  list(): readonly ReplayAction[] {
    return this.actions;
  }

  exportBundle(): ReplayBundle {
    return {
      version: 'v4',
      seed: this.seed,
      createdAt: this.createdAt,
      actions: this.actions.map((a) => ({ ...a })),
    };
  }

  serialize(): string {
    return JSON.stringify(this.exportBundle(), null, 2);
  }

  static parse(raw: string): ReplayBundle {
    const parsed = JSON.parse(raw) as Partial<ReplayBundle>;
    if (
      parsed.version !== 'v4' ||
      typeof parsed.seed !== 'string' ||
      !Array.isArray(parsed.actions)
    ) {
      throw new Error('Invalid V4 replay bundle');
    }
    return {
      version: 'v4',
      seed: parsed.seed,
      createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : '',
      actions: parsed.actions,
    };
  }
}
