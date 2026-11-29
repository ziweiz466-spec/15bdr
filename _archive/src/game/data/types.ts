/**
 * 内容数据类型（角色 / 卡牌 / 敌人 / 遗物）。
 *
 * 约束：本文件只描述数据形状，不含规则执行代码；数据文件不得包含函数或 eval。
 * 卡牌效果用可序列化的 DSL 表示，执行由 `src/game/` 下的引擎负责。
 */

export type Color = 'red' | 'yellow' | 'blue';
/** 卡牌颜色；无色牌不进入正常构筑的颜色统计。 */
export type CardColor = Color | 'colorless';
export type Rarity = 'common' | 'uncommon' | 'rare' | 'legendary';
export type BandId = 'b1' | 'b2' | 'b3' | 'b4' | 'b5' | 'b6' | 'b7' | 'b8';

/** 战斗内条件。所有条件只读当前回合的战斗状态。 */
export type Condition =
  | { kind: 'cardsPlayedAtLeast'; count: number }
  | { kind: 'cardsPlayedParity'; parity: 'even' | 'odd' }
  | { kind: 'notFirst' }
  | { kind: 'solo' }
  | { kind: 'highestBaseScore' }
  | { kind: 'backstageEmpty' }
  | { kind: 'backstageFull' }
  | { kind: 'exhaustedAtLeast'; count: number }
  | { kind: 'handRedAtLeast'; count: number }
  | { kind: 'baseLoweredThisTurn' }
  | { kind: 'copiedThisTurn' }
  | { kind: 'targetBaseAtLeast'; target: 'leftOfOwner' | 'rightOfOwner'; amount: number }
  | { kind: 'othersBaseAtLeast'; amount: number; count: number }
  | { kind: 'colorPlayed'; color: Color }
  /** 本回合某颜色的出牌张数达到 count。 */
  | { kind: 'colorPlayedAtLeast'; color: Color; count: number }
  | { kind: 'colorsPlayedAtLeast'; count: number }
  | { kind: 'backstageEnteredAtLeast'; count: number }
  | { kind: 'backstageLeftAtLeast'; count: number }
  | { kind: 'handAtLeast'; count: number }
  | { kind: 'handAtMost'; count: number }
  | { kind: 'cardsPlayedAtMost'; count: number }
  | { kind: 'allColor' }
  | { kind: 'backstageAtLeast'; count: number }
  /** 后台同时存在红、黄、蓝三种颜色。 */
  | { kind: 'backstageHasAllColors' }
  /** 后台顶部（最后进入）的卡牌颜色。 */
  | { kind: 'backstageTopColor'; color: Color }
  /** 本回合抽过至少 count 张牌（用于"曾抽过牌"类条件）。 */
  | { kind: 'drewAtLeast'; count: number }
  /** 本张牌本次结算中成功移入过后台（用于"未成功置入则不抽"类效果）。 */
  | { kind: 'movedToBackstageThisPlay' }
  /** 本张牌本次结算中成功解放过后台（用于"成功解放才抽"类效果）。 */
  | { kind: 'releasedThisPlay' }
  | { kind: 'previousColorDifferent' }
  /** 上一张打出的牌为指定颜色。 */
  | { kind: 'previousColor'; color: Color }
  /** 当前结算角色位于指定站位（0 起始）。 */
  | { kind: 'positionIs'; pos: number }
  | { kind: 'not'; of: Condition }
  | { kind: 'all'; of: Condition[] }
  | { kind: 'any'; of: Condition[] };

/** 元素级效果。带 `when` 的效果只在条件成立时结算。 */
export type CardEffect =
  | { kind: 'score'; amount: number; when?: Condition }
  | { kind: 'baseMult'; amount: number; when?: Condition }
  | { kind: 'mult'; amount: number; when?: Condition }
  | { kind: 'draw'; count: number; when?: Condition }
  | { kind: 'drawToBackstage'; count: number; position?: 'top' | 'bottom'; when?: Condition }
  | { kind: 'drawIfNoHandColor'; count: number; color: Color; when?: Condition }
  | { kind: 'discard'; count: number; when?: Condition }
  | { kind: 'discardAllOf'; cardId: string; baseScore: number; scorePer: number; multPer: number; when?: Condition }
  | { kind: 'moveHandCardToDrawTop'; count: number; color?: Color; score?: number; when?: Condition }
  | { kind: 'scoreIfDiscarded'; cardId: string; amount: number; when?: Condition }
  | { kind: 'bonusIfFromTop'; amount: number; draw?: number; when?: Condition }
  | { kind: 'setNextRedToTop'; when?: Condition }
  | { kind: 'foreseeDiscardNonRed'; count: number; when?: Condition }
  | { kind: 'autoPlayTopTimes'; count: number; when?: Condition }
  | { kind: 'recoverBackstageBottom'; count: number; bonusIfRed?: number; when?: Condition }
  | { kind: 'moveBackstageTopToBottom'; count: number; when?: Condition }
  | { kind: 'armComposerBuff'; score: number; baseMult: number; count?: number; when?: Condition }
  | { kind: 'moveToBackstage'; count: number; position?: 'top' | 'bottom'; when?: Condition }
  | { kind: 'releaseBackstage'; count: number; when?: Condition }
  /** 从弃牌堆选择 count 张，置入后台（后台已满则溢出部分失败）。 */
  | { kind: 'recoverFromDiscard'; count: number; when?: Condition }
  /** 弃最多 max 张手牌，然后抽等量（队 C「重新编排」）。 */
  | { kind: 'discardThenDrawSame'; max: number; when?: Condition }
  /** 本回合下一张指定颜色的卡牌额外 +amount 固定分。 */
  | { kind: 'nextCardScore'; amount: number; colors: Color[]; when?: Condition }
  /** 本回合下一张指定颜色的卡牌使基础倍率额外 +amount。 */
  | { kind: 'nextCardBaseMult'; amount: number; color: Color; when?: Condition }
  /** 本回合下一张打出的卡牌获得独立倍率 factor（如 1.2）。 */
  | { kind: 'nextCardMult'; factor: number; when?: Condition }
  /** 永久提高本场战斗某名角色的基础表演分（默认自己）。 */
  | { kind: 'growCharacterScore'; amount: number; target?: 'self' | 'all' | 'leftOfOwner' | 'rightOfOwner' | 'lowest' | 'pos1' | 'pos2' | 'pos3' | 'pos4' | 'pos5'; anchorId?: string; when?: Condition }
  /** 手牌中每有 1 张保留牌，本次演奏 +amount（最多 cap）。 */
  | { kind: 'scorePerRetained'; amount: number; cap: number; when?: Condition }
  /** 每层气势额外 +amount 固定分（在本牌基础气势加成之外）。 */
  | { kind: 'scorePerMorale'; amount: number; when?: Condition }
  | { kind: 'scorePerDrawColor'; color: Color; amount: number; cap?: number; when?: Condition }
  /** 将抽牌堆顶 count 张埋入后台底部。 */
  | { kind: 'buryTop'; count: number; when?: Condition }
  /** 本次演奏 + (指定站位角色基础分 × factor)。 */
  | { kind: 'scorePerCharacterBase'; pos?: number; target?: 'self' | 'leftOfOwner' | 'rightOfOwner'; factor: number; when?: Condition }
  /** 本场战斗中所有同名牌的固定分永久 +amount。 */
  | { kind: 'growAllCopies'; amount: number; when?: Condition }
  /** 永久提高本场战斗中刚打出的这张牌的固定分。 */
  | { kind: 'growPlayedCardScore'; amount: number; when?: Condition }
  /** 永久提高本场战斗中一张手牌的固定分（自动选最左侧合法牌）。 */
  | { kind: 'growHandCardScore'; amount: number; color?: Color; when?: Condition }
  /** 手牌中所有指定颜色的牌本战 +amount。 */
  | { kind: 'growHandColorScore'; amount: number; color: Color; when?: Condition }
  /** 把弃牌堆顶 count 张放回抽牌堆顶。 */
  | { kind: 'discardToDrawTop'; count: number; when?: Condition }
  /** 后台每有 1 张牌，本次演奏 +amount（最多 cap）。 */
  | { kind: 'scorePerBackstage'; amount: number; cap: number; when?: Condition }
  | { kind: 'scoreRepeatPerHand'; amount: number; max: number; when?: Condition }
  | { kind: 'baseMultPerBackstage'; base: number; per: number; cap?: number; when?: Condition }
  | { kind: 'baseMultRepeatPerBackstage'; amount: number; baseTimes?: number; when?: Condition }
  | { kind: 'scoreIfAllColor'; amount: number; thenAllColor?: boolean; when?: Condition }
  /** 下回合抽牌阶段额外抽 count 张。 */
  | { kind: 'nextTurnDraw'; count: number; when?: Condition }
  /** 生成卡牌加入手牌；手牌满则进弃牌堆。 */
  | { kind: 'generate'; cardId: string; count: number; when?: Condition }
  /** 生成卡牌直接置入后台顶；后台满则落空。 */
  | { kind: 'generateToBackstage'; cardId: string; count: number; when?: Condition }
  /** 将弃牌堆洗入抽牌堆，再抽 count 张。 */
  | { kind: 'shuffleDiscardDraw'; count: number; when?: Condition }
  /** 获得 count 层气势（每层使红色牌固定分 +4）。 */
  | { kind: 'morale'; count: number; when?: Condition }
  /** 当前气势层数翻倍。 */
  | { kind: 'doubleMorale'; when?: Condition }
  /** 左右相邻角色本场战斗基础分 +amount。 */
  | { kind: 'growAdjacentScore'; amount: number; when?: Condition }
  /** 若抽牌堆顶为指定颜色，自动免费打出它。 */
  | { kind: 'autoPlayTopIfColor'; color?: Color; score?: number; when?: Condition }
  | { kind: 'enterSolo'; when?: Condition }
  | { kind: 'exitSolo'; when?: Condition }
  | { kind: 'lowerBaseScore'; amount: number; target?: 'self' | 'leftOfOwner' | 'rightOfOwner' | 'allOthers'; when?: Condition }
  | { kind: 'growBaseScore'; amount: number; target?: 'self' | 'leftOfOwner' | 'rightOfOwner' | 'all' | 'allOthers'; when?: Condition }
  | { kind: 'stealBaseScore'; target: 'allOthers'; when?: Condition }
  | { kind: 'exhaustBackstageAll'; max: number; scorePer?: number; drawPer?: number; moralePer?: number; when?: Condition }
  | { kind: 'discardHandAllScore'; base?: number; scorePer?: number; moralePer?: number; when?: Condition }
  | { kind: 'exhaustRandomHand'; count: number; when?: Condition }
  | { kind: 'moveNonRedToBackstageBottom'; count: number; when?: Condition }
  | { kind: 'scorePerColorPlayed'; amount: number; cap?: number; when?: Condition }
  | { kind: 'scorePerExhausted'; amount: number; cap?: number; when?: Condition }
  | { kind: 'scorePerNonRedPlayed'; amount: number; cap?: number; when?: Condition }
  | { kind: 'scorePerAdjacentBase'; factor: number; when?: Condition }
  | { kind: 'redCardFlatBonus'; amount: number; when?: Condition }
  | { kind: 'grantAllColor'; count?: number; when?: Condition }
  | { kind: 'copyHandCard'; count?: number; exhaustCopy?: boolean; when?: Condition }
  | { kind: 'copyHandCardByDef'; cardId: string; count?: number; exhaustCopy?: boolean; when?: Condition }
  | { kind: 'grantNextAllColor'; when?: Condition }
  | { kind: 'drawUntil'; count: number; when?: Condition };

/** 打出费用。移入后台是"移动"，不是消耗。 */
export type BackstagePick = 'top' | 'bottom' | 'random' | 'choose';

export type CardCost =
  | { kind: 'none' }
  | { kind: 'moveHandToBackstage'; count: number }
  | { kind: 'discardBackstage'; count: number; position?: BackstagePick }
  | { kind: 'releaseBackstage'; count: number }
  | { kind: 'exhaustBackstage'; count: number; position?: BackstagePick };

/** 被动触发时机。执行器按枚举处理，数据只选择时机。 */
export type PassiveTrigger =
  | 'turnStart'
  | 'firstDraw'
  | 'firstDiscard'
  | 'firstCardOfColorPlayed'
  | 'firstCardToBackstage'
  | 'firstCardToBackstageBottom'
  | 'firstBackstageLeave'
  | 'firstColorSwitch'
  | 'firstMultiplierGain'
  | 'firstCardNotOfColorPlayed'
  | 'thirdCardPlayed'
  | 'onBaseScoreLowered'
  | 'onCardExhausted'
  | 'onBaseScoreLoweredOrExhausted'
  | 'onHandAtMost'
  | 'onConsecutiveRed'
  | 'onColorSwitch'
  | 'onScoreSettlement';

export type PassiveDef = {
  id: string;
  trigger: PassiveTrigger;
  /** 触发限定的颜色（如"首次打出红色卡牌"）。 */
  color?: Color;
  /** 每回合限一次。 */
  oncePerTurn?: boolean;
  /** 每回合最多触发次数（优先于 oncePerTurn）。 */
  maxPerTurn?: number;
  /** 被动效果；复杂条件用 when 表达。 */
  effects: CardEffect[];
  /** 面向玩家的中文说明。 */
  text: string;
};

/** 卡组中的一张具体卡牌实例；uid 在整局内唯一，强化按实例记录。 */
export interface CardRef {
  uid: string;
  cardId: string;
  upgraded?: boolean;
}

export type CardDef = {
  id: string;
  name: string;
  /** 角色专属牌的所有者；用于站位/邻座条件。 */
  ownerId?: string;
  color: CardColor;
  rarity: Rarity;
  cost: CardCost;
  effects: CardEffect[];
  /** 面向玩家的中文说明。 */
  text: string;
  /** 额外打出条件；不满足时不可打出。 */
  requires?: Condition;
  /** 战斗奖励池；初始卡不填。 */
  rewardPool?: 'common' | 'rare' | 'legendary';
  /** 关键词：保留，回合结束不自动弃置。 */
  retain?: boolean;
  /** 关键词：装备，打出后进入后台并持续提供效果。 */
  deployToBackstage?: boolean;
  /** 回合结束时若仍在手牌，计入的固定分（可为负）。 */
  endTurnInHandScore?: number;
  /** 关键词：装备，在后台时持续提供效果。 */
  equip?: {
    trigger: 'turnStart' | 'settle' | 'backstageLeft' | 'discard' | 'thirdCard' | 'colorSwitch';
    effects: CardEffect[];
    text: string;
    /** 每回合只触发一次（如后台扩音器）。 */
    oncePerTurn?: boolean;
    /** 仅当这张装备自身离开后台时触发（如节奏大师）。 */
    selfOnly?: boolean;
  };
  /** 关键词：消耗，打出后进入消耗区，本场不再回到牌堆。 */
  exhaust?: boolean;
  /** 状态牌：驻留后台，倒计时归零后消耗并触发 countdownEffects。 */
  statusCard?: boolean;
  statusMorale?: boolean;
  /** 状态牌初始倒计时；回合末或有牌离开后台时 -1。 */
  countdown?: number;
  layers?: number;
  /** 倒计时归零时结算。 */
  countdownEffects?: CardEffect[];
};

export type CharacterDef = {
  id: string;
  bandId: BandId;
  letter: 'A' | 'B' | 'C' | 'D' | 'E';
  /** M1 显示名，如"第一队 A"。正式 IP 映射后只改这里。 */
  displayName: string;
  price: 1 | 2 | 3 | 4 | 5;
  baseScore: number;
  attrs: Record<Color, number>;
  passive: PassiveDef;
  /** 额外的触发式被动（例如灯的遗落弃牌生成）。 */
  extraPassives?: PassiveDef[];
  /** LV2 三选一的专属卡。 */
  lv2Cards?: string[];
  /** LV3 解锁后仅进入掉落池的 2 张稀有专属。 */
  lv3Cards?: [string, string];
  /** LV1 解锁时加入卡组的 2 张入队卡。 */
  starterCards?: [string, string];
  /** LV3 二选一的被动升级。 */
  lv3Options?: Lv3Option[];
}

export interface Lv3Option {
  id: string;
  name: string;
  description: string;
  /** 单条旧格式；新数据优先使用 passives。 */
  passive?: PassiveDef;
  /** LV3 完整被动列表：保留/升级原 LV1，并追加顺位结算。 */
  passives?: PassiveDef[];
};

export type BandDef = {
  id: BandId;
  name: string;
  characterIds: string[];
  /** 旧测试乐队数据保留给回归，但不进入可玩目录。 */
  playable?: boolean;
};

/** 固定初始卡：所有队伍都有。 */
export type FixedCardEntry = {
  cardId: string;
  count: number;
};

export type EnemyKind = 'normal' | 'elite' | 'boss';

/** 敌人干扰效果。 */
export type EnemyEffect =
  | { kind: 'addCurseToHand'; cardId: string; turns: number[]; count?: number }
  | {
      kind: 'addObstacleToBackstage';
      count: number;
      trigger: 'battleStart' | 'turnStart';
      /** 仅在后台未满时放入（否则落空）。 */
      onlyIfSpace?: boolean;
      /** turnStart 时仅在指定回合生效。 */
      turns?: number[];
    }
  | {
      kind: 'discardRandomHandCard';
      trigger: 'turnStart' | 'afterFirstCardPlayed';
      turns?: number[];
    }
  | { kind: 'reduceBackstageCap'; amount: number }
  | { kind: 'addCurseOnFirstDraw'; cardId: string }
  | { kind: 'addCurseOnFirstMultiplierGain'; cardId: string }
  | { kind: 'addCurseOnFirstCardToBackstage'; cardId: string }
  | { kind: 'addCurseOnFirstYellowCard'; cardId: string };

export type EnemyMods = {
  baseMultCap?: number;
  flatPerCard?: number;
  firstPlayFlat?: number;
  extraDraw?: number;
  lowPlayPenalty?: { plays: number; factor: number };
  singleColorPenalty?: number;
  thirdPlayDiscard?: boolean;
  firstPlayToBackstage?: boolean;
  sameColorZero?: boolean;
  firstTwoHalf?: boolean;
  backstageTrioPenalty?: number;
  endRoundFlatPerCard?: number;
  noRetain?: boolean;
  handLimit?: number;
  startScore?: number;
  invalidSameColor?: boolean;
  firstTwoPlaysBackstage?: boolean;
  lockHand?: number;
  catCounter?: boolean;
  nextTurnDrawPenalty?: number;
};

export type EnemyDef = {
  id: string;
  name: string;
  kind: EnemyKind;
  act: 1 | 2 | 3;
  targetScore: number;
  turnLimit: number;
  rewardGold: number;
  effects: EnemyEffect[];
  mods?: EnemyMods;
  text: string;
};

/** 遗物效果：由引擎在对应时机调用，数据只声明触发条件。 */
export type RelicEffect =
  | {
      kind: 'score';
      amount: number;
      trigger: 'firstRedCard' | 'firstYellowCard' | 'firstBackstageLeave';
    }
  | {
      kind: 'baseMult';
      amount: number;
      trigger: 'firstMultiplierGain' | 'battleStart';
    }
  | { kind: 'draw'; count: number; trigger: 'firstDraw' | 'battleStart' }
  | { kind: 'goldOnWin'; amount: number }
  | { kind: 'backstageCap'; amount: number };

export type RelicDef = {
  id: string;
  name: string;
  rarity: Rarity;
  effects: RelicEffect[];
  text: string;
  /** 旧测试遗物：保留给引擎单测，不进入随机掉落池。 */
  legacy?: boolean;
  /** 未完成机制的遗物暂不进入随机池。 */
  active?: boolean;
};

/** 事件选项效果：数据只声明结果，由 `src/game/run/events.ts` 执行。 */
export type EventEffect =
  | { kind: 'gold'; amount: number }
  | { kind: 'grantExp'; amount: number }
  | { kind: 'addCard'; choices: number; pool: 'common' | 'rare' }
  | { kind: 'removeCard'; filter?: 'basic' | 'nonBasic' | 'rare'; rewardGold?: number }
  | { kind: 'grantRelic'; rarity?: 'common' | 'uncommon' | 'rare' | 'commonOrUncommon' }
  | { kind: 'grantRelicById'; relicId: string }
  | { kind: 'grantRelicChance'; chance: number; rarity: 'common' | 'uncommon' | 'rare'; elseGold: number }
  | { kind: 'addCardById'; cardId: string; count: number }
  | {
      kind: 'adjustBase';
      target: 'random' | 'highest' | 'all' | 'chosen' | 'chosenAdjacent';
      amount: number;
      adjacentAmount?: number;
    }
  | { kind: 'grantCharacterExp'; amount: number };

export type EventOptionDef = {
  id: string;
  label: string;
  text: string;
  /** 需要并消耗的金币；不足时不可选。 */
  cost?: number;
  effects: EventEffect[];
};

export type EventDef = {
  id: string;
  title: string;
  /** 设计标签，如“金币收益”“卡组调整”。 */
  tag: string;
  text: string;
  /** 旧版事件保留供测试/调试；不进入正式随机池。 */
  active?: boolean;
  options: EventOptionDef[];
};

/** 一次校验使用的完整内容包。 */
export type ContentBundle = {
  cards: CardDef[];
  characters: CharacterDef[];
  bands: BandDef[];
  fixedCards: FixedCardEntry[];
  enemies: EnemyDef[];
  relics: RelicDef[];
  events: EventDef[];
};
