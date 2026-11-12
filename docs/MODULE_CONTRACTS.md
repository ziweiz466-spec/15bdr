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

> 说明：上面 `CardDef` / `Effect` 仍是《灯渊》旧方案的字段（能量、攻击、格挡）。本作 v1.3 的卡牌字段（颜色、罕贵度、后台支援、得分效果）在 M0.5 一并重写；在那之前以 `GAME_DESIGN.md` 第 12 节为准，不得按旧字段建数据。

本作确定需要的得分/区域效果族（M0.5 定稿）：

```ts
| { kind: 'scoreAdd'; amount: number }                  // 加算池 +n
| { kind: 'baseMultiplierAdd'; amount: number }         // 基础倍率 +n（如基础强化 +0.2）
| { kind: 'multiplier'; factor: number }                // 独立乘区因子（1+m，如 1.5 / 1.3）
| { kind: 'moveToBackstage'; count: number; from: 'hand' | 'self' }  // 后台费用=移入，不消耗
| { kind: 'draw'; amount: number }                      // 受手牌上限限制
| { kind: 'discard'; amount: number }
```

`scoreAdd` 与 `baseMultiplierAdd` 进基础池；`multiplier` 必须作为独立乘区记录，不得并入基础倍率。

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

- 数据文件：`src/content/data/cards.json`、`characters.json`、`bands.json`、`generic-pools.json`、`enemies.json`、`relics.json`、`events.json`、`rewards.json`、`balance.json`、`i18n/zh-CN.json`。
- 类型与校验：`src/content/schema.ts` 提供类型定义与 `validateContent(data)`，返回 `Issue[]`（`level: 'error' | 'warn'`、`path`、`message`）。
- 只导出数据与校验结果；加载时由 `validateContent()` 校验 ID 唯一、引用存在、数值范围、效果类型。
- 校验在 `npm run check` 与单元测试中执行，错误不得进入构建。
- 禁止在数据中写函数或可执行片段；效果只能用第 3 节的效果 DSL。

## 8. 存档与测试隔离

- 生产存档 key 前缀：`beacon:save:`；设置 key：`beacon:settings:`。
- 测试存档 key 前缀：`beacon:test:`，由测试接口注入独立的 `StoragePort`，**禁止**访问生产 key。
- `StoragePort` 接口：`get(key)`, `set(key, value)`, `remove(key)`, `keys(prefix)`。
- UI 与测试都通过 `StoragePort` 访问存储，不直接调用 `localStorage`（生产实现为 `localStoragePort`）。

## 9. 测试接口（TestHarness）

```ts
export interface TestScenario {
  seed: number;
  deck: string[];          // 卡牌 defId
  hand?: string[];
  enemies: string[];
  playerHp?: number;
  energy?: number;
}

export interface TestHarness {
  init(scenario: TestScenario): void;
  setSeed(seed: number): void;
  state(): PublicGameState;              // 只读快照
  playCard(uid: string, targetId?: string): TestResult;
  endTurn(): TestResult;
  chooseReward(index: number | 'skip'): TestResult;
  reset(): void;
  errors(): string[];
}
```

- Node 测试直接 `import { createTestHarness }`。
- 浏览器仅在 URL 含 `?test=1` 时挂载 `window.__beaconTest`，正式页面不暴露。
- `TestResult` 包含 `ok`、`events`、`state`、`error`，失败不抛异常。
- 所有测试场景必须可仅凭种子复现。

## 10. 统一体检（`npm run check`）

当前实现（`tools/check.mjs`）按顺序执行，任一阶段失败即非零退出：

1. 项目结构与必需路径检查。
2. `tsc --noEmit`。
3. 自动化测试（含 `tests/content.test.ts` 的数据 Schema 校验、引用完整性、卡组生成、检查器负向样例）。
4. 生产构建（`tsc --noEmit && vite build`）。

后续随模块增加，逐步把战斗流程、奖励、存档往返纳入集成测试阶段。

体检工具自身的负向测试当前位于 `tests/content.test.ts` 的“校验器负向测试”，用固定坏数据断言必须报错。

## 11. 角色与开局选人 `src/game/characters/` + `src/game/draft/`

```ts
export type Attrs = { red: number; yellow: number; blue: number };
export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary';

export interface CharacterDef {
  id: string;
  name: string;
  bandId: string;
  portraitKey: string;
  price: 1 | 2 | 3 | 4 | 5;
  baseScore: number;
  attrs: Attrs;                     // 仅展示/均衡度，不参与卡组生成
  passive: PassiveDef;
  uniqueCard: string;               // 恰好 1 张，卡牌 defId，不得为传奇
  extraCommons: readonly string[];  // 4 块=1，5 块=1~2，其余 0
}

export interface DraftState {
  readonly budget: number;            // 固定 15
  readonly selectedIds: readonly string[];
  readonly order: readonly string[];  // 被动触发顺序
}

export interface DeckSummary {
  byColor: { red: number; yellow: number; blue: number };
  byRarity: Record<Rarity, number>;
  total: number;
}

export interface TeamBalance {
  totals: Attrs;
  averages: Attrs;
  lowAttrs: readonly (keyof Attrs)[];  // 低于阈值的属性
}

export function toggleCharacter(draft: DraftState, charId: string): DraftResult;
export function canConfirm(draft: DraftState): boolean;          // 恰好 5 人且总价 ≤ 15
export function buildStartingDeck(
  characters: readonly CharacterDef[],   // 按队伍顺序
  fixedCards: readonly CardInstance[],   // 6 张固定初始卡
): CardInstance[];                      // 纯组合，无 RNG；同输入 → 同输出
export function summarizeDeck(deck: readonly CardInstance[]): DeckSummary;
export function teamBalance(chars: readonly CharacterDef[]): TeamBalance;
```

约束：

- 选人逻辑与卡组生成是纯函数，UI 只调用。
- **预览与最终生成必须调用同一个 `buildStartingDeck`**（同输入 → 同结果），禁止两套实现。
- 初始卡组合成不使用 RNG；洗牌才使用种子 RNG。
- 校验：5 人、ID 不重复、总价 ≤15、每支乐队五人总价 ≤15、价格 1–5、独特卡恰好 1、额外普通卡数量符合价格档、传奇卡不得进入初始卡、卡牌引用存在。
- 三维属性不得进入卡组生成逻辑；只允许出现在展示与（DEC-110 确认后的）卡牌条件中。

## 12. 得分结算 `src/game/scoring/`

```ts
export interface ScorePart {
  source: string;
  kind: 'add' | 'baseMult' | 'mult';  // add=加算池；baseMult=基础倍率增量；mult=独立乘区因子
  value: number;                      // add: 分数；baseMult: 增量；mult: 因子(1+m)
  note?: string;
}
export interface ScoreBreakdown {
  base: number;                       // 加算池
  baseMultiplier: number;             // 1 + Σ baseMult 增量（基础强化、同源增量）
  multipliers: readonly number[];     // 独立乘区因子（B/E 独特卡等），互相相乘
  multiplier: number;                 // baseMultiplier × Π multipliers
  total: number;                      // floor(base * multiplier)
  parts: readonly ScorePart[];
}
export function scorePerformance(state: CombatState): ScoreBreakdown;
export function applyPerformance(state: CombatState): CombatState;
```

`scorePerformance` 必须是纯函数且可解释；UI 展示 `parts`，测试断言逐项来源。倍率不设上限。基础倍率增量与独立乘区必须用不同 `kind`，禁止合并成一个加法池（DEC-112）。

