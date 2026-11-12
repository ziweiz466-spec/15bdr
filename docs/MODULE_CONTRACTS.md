# 模块契约 — MODULE CONTRACTS

规则：跨模块只能通过本文件列出的接口通信。UI 不得直接修改游戏状态对象。

## 1. `src/core/rng.ts`

```ts
export interface Rng {
  next(): number;                 // [0,1)
  int(maxExclusive: number): number;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];  // 返回新数组
  state(): RngState;              // 可序列化，用于存档/复现
}
export function createRng(seed: number | string): Rng;
export function rngFromState(state: RngState): Rng;
```

约束：规则内所有随机必须使用同一个 Rng 实例；`Math.random` 禁止出现在 `src/game` 与 `src/content`。

## 2. `src/game/combat/` 战斗

```ts
export type CardTag = 'blade' | 'gear' | 'tide' | 'neutral';
export type CombatPhase = 'playerTurn' | 'enemyTurn' | 'won' | 'lost';

export interface CombatState {
  readonly seed: number;
  readonly turn: number;
  readonly phase: CombatPhase;
  readonly player: PlayerCombatant;
  readonly enemies: readonly EnemyCombatant[];
  readonly hand: readonly CardInstance[];
  readonly drawPile: readonly CardInstance[];
  readonly discardPile: readonly CardInstance[];
  readonly exhaustPile: readonly CardInstance[];
  readonly energy: number;
  readonly energyPerTurn: number;
  readonly lastTag: CardTag | null;   // 本回合上一张牌的系，用于回响
  readonly log: readonly CombatEvent[];
}

export type CombatCommand =
  | { type: 'playCard'; cardId: string; targetId?: string }
  | { type: 'endTurn' }
  | { type: 'concede' };

export interface CombatResult {
  readonly state: CombatState;
  readonly events: readonly CombatEvent[];  // 供 UI 播放动画
}

export function createCombat(setup: CombatSetup): CombatState;
export function dispatch(state: CombatState, cmd: CombatCommand): CombatResult;
```

- `dispatch` 必须是纯函数：不修改入参，返回新状态。
- 非法命令返回原状态 + `{type:'rejected', reason}` 事件，不抛异常（除非编程错误）。
- 敌人行动在 `endTurn` 内结算：玩家回合结束 → 敌人依次行动 → 新回合开始。

## 3. `src/game/cards/` 卡牌

```ts
export interface CardDef {
  id: string;
  name: string;
  cost: number;
  tag: CardTag;
  rarity: 'common' | 'uncommon' | 'rare';
  type: 'attack' | 'skill' | 'power';
  text: string;              // 基础描述（可由效果生成，v1 手写）
  effects: Effect[];
  echo?: Effect[];           // 同系回响
  exhaust?: boolean;
  retain?: boolean;
  upgrade?: Partial<Pick<CardDef, 'cost' | 'text' | 'effects' | 'echo'>>;
}
export interface CardInstance { uid: string; defId: string; upgraded: boolean; }
```

效果 DSL（v1）：

```ts
type Effect =
  | { kind: 'damage'; amount: number; times?: number }
  | { kind: 'block'; amount: number }
  | { kind: 'draw'; amount: number }
  | { kind: 'energy'; amount: number }
  | { kind: 'applyStatus'; status: StatusId; stacks: number; target: 'self' | 'target' | 'allEnemies' }
  | { kind: 'heal'; amount: number }
  | { kind: 'loseHp'; amount: number }
  | { kind: 'addCard'; defId: string; pile: 'hand' | 'draw' | 'discard' }
  | { kind: 'multi'; effects: Effect[] };
```

约束：禁止函数、禁止 `eval`；新增效果必须同时在执行器与测试中登记。

## 4. `src/game/enemies/`

```ts
export interface EnemyDef {
  id: string; name: string; maxHp: number;
  moves: EnemyMove[];          // 意图脚本
  ai: 'cycle' | 'weighted' | 'scripted';
}
export interface EnemyMove { id: string; intent: Intent; effects: Effect[]; weight?: number; }
export interface Intent { kind: 'attack' | 'defend' | 'buff' | 'debuff' | 'unknown'; damage?: number; times?: number; }
```

敌人在回合开始时确定下一次意图并写入状态，UI 只读。

## 5. `src/game/run/` 单局

```ts
export interface RunState {
  readonly seed: number;
  readonly hp: number; maxHp: number;
  readonly gold: number;
  readonly deck: readonly CardInstance[];
  readonly relics: readonly string[];
  readonly map: MapState;
  readonly nodeIndex: number;
  readonly phase: 'map' | 'combat' | 'reward' | 'shop' | 'rest' | 'event' | 'boss' | 'gameover' | 'victory';
}
export type RunCommand = ...;
export function createRun(seed: number, characterId: string): RunState;
export function dispatchRun(state: RunState, cmd: RunCommand): RunResult;
```

存档：`src/game/run/save.ts` 提供 `saveRun/loadRun/clearRun`，使用 `schemaVersion`，迁移函数逐版本处理。

## 6. `src/ui/`

- 只负责：渲染 `CombatState` / `RunState` 快照、把用户操作转成命令。
- 不得包含伤害计算、抽牌、随机等规则。
- 通过 `subscribe(listener)` 获取更新。

## 7. 内容 `src/content/`

- `cards.ts`、`enemies.ts`、`relics.ts`、`events.ts`。
- 只导出数据；加载时由 `validateContent()` 校验 ID 唯一、引用存在、数值合法。
- 测试中跑全量校验，防止内容错误进入构建。
