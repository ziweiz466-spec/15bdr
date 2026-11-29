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
export interface CombatConfig {
  seed: number;
  bandId: BandId;
  enemyId: string;
  deckCardIds?: string[];   // 覆盖初始卡组，便于测试
  levels?: Record<string, number>;
  relics?: string[];
  drawPerTurn?: number;      // 默认 5
  handLimit?: number;        // 默认 10
  maxPlaysPerTurn?: number | null; // 默认 null（不限）
  backstageCap?: number;     // 默认 10
}

export interface CombatState { /* 见 src/game/combat/types.ts，全部可 JSON 序列化 */ }
export interface PlayOptions { moveUids?: string[]; discardUids?: string[] }

export function createCombat(config: CombatConfig): CombatState;
export function canPlay(state: CombatState, uid: string): boolean;
export function playCard(
  state: CombatState,
  uid: string,
  options?: PlayOptions,
): { ok: boolean; error?: string };
export function endTurn(state: CombatState): void;
export function getCombatView(state: CombatState): CombatView; // 只读副本
```

- 阶段：`player`（出牌）→ `settling`（演奏结算）→ `player`（下一回合）或 `won` / `lost`。
- 结算：`floor(max(0, base + 卡牌分 + 被动分 - 惩罚) × 基础倍率 × Π独立倍率)`；`lastBreakdown` 保留明细。
- 随机只来自 `CombatState.rng`（mulberry32 状态）；同种子 + 同操作序列结果一致。
- 非法操作返回 `{ok:false,error}`，不抛异常；UI 不得直接改 `CombatState`。
- 遗物：`state.relics` 为遗物 id 列表；`createCombat` 应用后台上限与 battleStart 效果，`dispatch` 先触发遗物再触发被动，胜利结算写入 `lastReward.relicGold`。每回合首次类遗物与被动共用 `onceFlags`（startTurn 重置）。
- 抽牌数/手牌上限/出牌数/后台容量已可配置（`CombatConfig`，默认 5/10/不限/10）。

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

本作敌人没有生命/攻击，只有目标分、回合上限与干扰。实际类型见 `src/game/data/types.ts`：

```ts
export type EnemyKind = 'normal' | 'elite' | 'boss';
export interface EnemyDef {
  id: string;
  name: string;
  kind: EnemyKind;
  act: 1 | 2 | 3;
  targetScore: number;
  turnLimit: number;
  effects: EnemyEffect[];
  text: string;
}
```

`EnemyEffect` 覆盖：指定回合塞诅咒、开局/回合开始塞障碍、随机弃手牌、降后台上限、首次抽牌/首次倍率/首次进后台/首次黄卡触发塞牌。执行时点统一在**回合开始、抽牌之前**（战斗开始效果在首回合抽牌前）。

## 5. `src/game/run/` 单局

```ts
export interface RunState {
  seed: number;
  bandId: BandId;
  characterIds: string[];        // 本局五人，支持跨队自选
  phase: 'map' | 'battle' | 'reward' | 'won' | 'lost';
  layer: number;                 // -1 表示尚未选第一层
  nodeId: string | null;
  gold: number;
  expPool: number;
  charExp: Record<string, number>;
  levels: Record<string, number>; // 基础分加成（等级 - 1）
  deckCardIds: string[];
  relics: string[];
  map: MapNode[][];
  rewardOptions: string[];
  lastRelic: string | null;
  lastGold: number;
  lastExp: number;
  combat: CombatState | null;
}
export function createRun(config: RunConfig): RunState;
export function availableNodes(run: RunState): MapNode[];
export function chooseNode(run: RunState, nodeId: string): void;
export function settleBattle(run: RunState): void;
export function chooseReward(run: RunState, cardId: string | null): void;
export function allocateExp(run: RunState, charId: string, amount: number): { ok: boolean; error?: string };
```

存档：`src/game/run/save.ts` 提供 `saveRun/loadRun/clearRun`，使用 `schemaVersion`，迁移函数逐版本处理。

## 6. `src/ui/`

- 只负责：渲染 `CombatState` / `RunState` 快照、把用户操作转成命令。
- 不得包含伤害计算、抽牌、随机等规则。
- 通过 `subscribe(listener)` 获取更新。

## 7. 内容 `src/content/`

- 数据文件：`src/content/cards.json`、`characters.json`、`bands.json`、`fixed-cards.json`、`enemies.json`、`relics.json`、`index.ts`。
- 类型与校验：`src/game/data/types.ts` 与 `src/game/data/validate.ts`，`validateContent(bundle)` 返回 `Issue[]`。
- 第一幕完整内容表见 `docs/ACT1_CONTENT.md`；卡牌奖励池用 `rewardPool: 'common' | 'rare'` 标记。
- 校验在 `npm run check` 与单元测试中执行，错误不得进入构建。
- 禁止在数据中写函数或可执行片段；效果只能用类型定义中的 DSL。

## 8. 存档与测试隔离

- 生产存档 key：`fifteen-yuan-band.run.v1`；版本号 `SAVE_VERSION = 1`，写入 `{ version, savedAt, run }`。
- 实现：`src/game/run/save.ts`
  - `serializeRun(run) / deserializeRun(raw)`：纯函数，版本不符或结构损坏抛 `SaveError`。
  - `saveRun(storage, run) / loadRun(storage) / clearRun(storage)`：`RunStorage` 端口只有 `getItem/setItem/removeItem`。
  - `loadRun` 遇到损坏/旧版本返回 `null` 并删除该项，不阻塞进入游戏。
- 战斗状态中的 `rng` 已是 `RngState` 快照，可直接 JSON 序列化；读档后引擎用 `rngFromState` 继续。
- UI 生产实现为 `localStorage`；隐私模式不可用时退化为页内内存存储。
- 测试使用 `createMemoryStorage()`，与浏览器存储严格隔离；浏览器交互检查每次启动先 `localStorage.clear()`。

## 9. 测试接口（TestHarness）

实现：`src/game/testharness.ts`，面向 Node 测试与脚本；不接触存档。

```ts
export interface HarnessScenario {
  id: string;
  name: string;
  bandId: BandId;
  enemyId: string;
  seed: number;
  deckCardIds?: string[];
}

export class CombatHarness {
  constructor(scenarioId: string);
  reset(): void;
  view(): CombatView;              // 只读视图
  snapshot(): CombatState;         // 深拷贝，便于断言
  playByCardId(cardId: string, options?: PlayOptions): { ok: boolean; error?: string };
  canPlayCardId(cardId: string): boolean;
  endTurn(): void;
}
```

- 内置 4 个场景（`HARNESS_SCENARIOS`）；同场景 + 同操作序列必须产生相同快照。
- 暂不向浏览器暴露 `window.__test`；UI 落地后仅允许 `?test=1` 时挂载。
- 存档隔离（StoragePort）待 T-306。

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
}

export const DRAFT_BUDGET = 15;
export const DRAFT_SIZE = 5;

export interface DraftResult {
  ok: boolean;
  error?: string;
  selected: string[];               // 成功时为新的选择列表
}

export interface DeckSummary {
  total: number;
  byColor: { red: number; yellow: number; blue: number; colorless: number };
  byRarity: Record<Rarity, number>;
}

export function toggleDraftCharacter(selected: readonly string[], charId: string): DraftResult;
export function draftCost(selected: readonly string[]): number;       // 超出 15 时阻止加入
export function draftCharacters(selected: readonly string[]): CharacterDef[];
export function draftDeck(selected: readonly string[]): string[];
export function fillDraftWithBand(bandId: string): string[];
export function buildStartingDeck(
  characters: readonly CharacterDef[],
  fixedCards: readonly FixedCardEntry[],
): string[];                          // 纯组合，无 RNG；同输入 → 同输出
export function summarizeDeck(deck: readonly string[], cards: readonly CardDef[]): DeckSummary;
```

约束：

- 选人逻辑与卡组生成是纯函数，UI 只调用。
- **预览与最终生成必须调用同一个 `buildStartingDeck`**（同输入 → 同结果），禁止两套实现。
- 初始卡组合成不使用 RNG；洗牌才使用种子 RNG。
- 校验：5 人、ID 不重复、总价 ≤15、每支乐队五人总价 ≤15、价格 1–5、传奇卡不得进入初始卡、卡牌引用存在。角色不再有独特卡/额外普通卡字段。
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
  multipliers: readonly number[];     // 独立乘区因子（角色被动/遗物等），互相相乘
  multiplier: number;                 // baseMultiplier × Π multipliers
  total: number;                      // floor(base * multiplier)
  parts: readonly ScorePart[];
}
export function scorePerformance(state: CombatState): ScoreBreakdown;
export function applyPerformance(state: CombatState): CombatState;
```

`scorePerformance` 必须是纯函数且可解释；UI 展示 `parts`，测试断言逐项来源。倍率不设上限。基础倍率增量与独立乘区必须用不同 `kind`，禁止合并成一个加法池（DEC-112）。

## 13. 战斗 UI `src/ui/`

```ts
export function mountApp(container: HTMLElement): void;
```

约束：

- UI 只通过 `createCombat / playCard / endTurn / getCombatView / canPlay` 与引擎交互，不直接改写 `CombatState`。
- UI 不参与规则计算；得分明细直接使用引擎的 `ScoreBreakdown`。
- 显示用数据（卡牌文本、角色被动、敌人描述）只从 `src/content` 读取。
- 交互验证走 `tools/ui-check.mjs`（真实 Chrome 无头），不把截图当作功能验证。
- 生产构建前必须通过 `tsc --noEmit`。

## 14. 单局流程 `src/game/run/`

> 说明：单局状态与命令以 `src/game/run/types.ts`、`src/game/run/run.ts` 为准；战斗种子由 `run.seed + (layer + 1) * 1009` 派生，同种子同层可复现。路线图节点决定敌人与普通/精英/Boss 奖励池。


### 商店（src/game/run/shop.ts）

- `startShop(run)` / `buyItem(run,itemId)` / `beginRemove(run)` / `removeCard(run,cardId)` / `continueShopping(run)` / `closeShop(run)`。
- `generateShop(seed, layer, ownedRelics)` 纯函数，同种子可复现。
- 状态：`RunState.shop`（stage: browse/pickRemove/result，items，removeUsed）；存档兼容，缺失时补 null。

### 卡牌实例（存档 v2）

- `CardRef{ uid, cardId, upgraded? }` 存在于 `RunState.deck`；`deckCardIds` 仅作兼容镜像。
- 战斗 `CardInstance.upgraded` 由卡组实例传入；`playCard` 优先按实例判断强化。
- `SAVE_VERSION=2`；读取 v1 时把 `upgradedCardIds` 迁移为实例标记。

### 奖励防重（src/game/run/run.ts）

- `settleBattle` 只在 `phase=battle` 且战斗胜利时结算一次；重复调用不重复发金币。
- `chooseReward` 在 `phase!=reward` 时直接返回；奖励候选清空后不能再次领取。
- `claimRelic(take)` 清空 `pendingRelic`；重复调用不再加入遗物。
- 存档保存 `pendingRelic/relicResolved`，旧档缺失时补默认值。

## CardOps（M2.2）

- 入口：`src/game/combat/ops.ts`。
- `CardZone = 'draw'|'hand'|'discard'|'backstage'|'exhaust'`；`zoneOf(state, uid)` 只读查询。
- `exhaust(state, uid)` 把一张手牌/弃牌堆实例移入通用消耗区；后台牌需先经过 `release`。
- 设备障碍离开后台后按规则进入弃牌堆并 -10 分；`spent` 仅保留兼容旧存档。

## CardModifier / PendingModifier（M2.3）

- `CardModifier{id,source,property,value,duration,stackRule}` 挂在 `CardInstance.modifiers` 上；当前实现 `property: 'score'`、`duration: 'battle'`。
- `CombatState.cardBonus` 保留为兼容镜像；新增成长通过 `addCardModifier` 同时写两者。
- `PendingBuff` 扩展可选 `id/source/remaining/duration`，现有“下一张牌”行为不变。
- 战斗结束由新 `CombatState` 自然清理，不跨战斗残留（测试覆盖）。

## GameEvent（M2.4）

- `GameEvent{seq,turn,type,source?,cardUid?,cardId?,data?}` 追加到 `CombatState.gameEvents`，只记录已发生事实，不驱动逻辑。
- 类型：turnStart / turnEnd / draw / cardPlayed / backstageEntered / backstageLeft / discard / exhaust / enemyEffect / settle。
- 旧存档缺少 gameEvents 时补空数组（save.ts）。

## 卡牌复制（M2.5）

- `copyCardToDrawPile(state, uid)`：把指定实例的复制品随机放入抽牌堆；复制品 `createdInBattle: true`、不继承强化/战斗成长、不能再次复制。
- 事件流追加 `cardCopied{cardUid,cardId,data.from}`；旧存档 `copySeq` 缺失补 0。

## 目标选择门面（M2-502）

- `pendingSelection(state)` 返回 `{kind:'discard'|'recover', count, zone, options}` 或 null。
- `applySelection(state, uid)` 统一提交；非法 uid 返回 false。
- `hasPendingSelection(state)` 用于 UI 判断是否阻塞。
- 现有弃牌/回收 UI 仍走原接口，行为不变；后续卡牌效果可直接复用该门面。
