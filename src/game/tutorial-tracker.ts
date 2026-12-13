/**
 * 尖塔式轻教程状态追踪与持久化（纯逻辑，通过 StorageAdapter 读写，严禁依赖 DOM 或浏览器 API）
 * - 账号首次进入战斗自动弹出 3 页图解教程（introGuideSeen）
 * - 6 条情境提示气泡采用「勾选不再显示」模式（suppressedTips），未勾选时仅本次关闭
 */
import type { StorageAdapter } from '../core/save';

export const TUTORIAL_STORAGE_KEY = 'fifteen_band_v4_tutorial_tips';

export type TutorialTipId =
  | 'stage_swap'
  | 'backstage_stack'
  | 'score_perform'
  | 'purple_bottom'
  | 'stamina_overtime'
  | 'rehearsal_star';

export interface TutorialTipDef {
  id: TutorialTipId;
  badge: string;
  title: string;
  body: string;
  anchorSelector: string;
  preferredSide: 'top' | 'bottom' | 'left' | 'right';
}

export const ALL_TUTORIAL_TIP_IDS: readonly TutorialTipId[] = [
  'stage_swap',
  'backstage_stack',
  'score_perform',
  'purple_bottom',
  'stamina_overtime',
  'rehearsal_star',
];

export const TUTORIAL_TIP_DEFS: Readonly<Record<TutorialTipId, TutorialTipDef>> = {
  stage_swap: {
    id: 'stage_swap',
    badge: '站位',
    title: '免费换位 & 3号 C位',
    body: '拖动或点 ◀ ▶ 随时免费调序；3 号为 C 位，演出按 1→5 依次结算。',
    anchorSelector: '#stage-members',
    preferredSide: 'bottom',
  },
  backstage_stack: {
    id: 'backstage_stack',
    badge: '后台',
    title: '6 格磁带后台',
    body: '常规牌从顶部投入 / 解放；带【驻场】的牌演完常留后台。',
    anchorSelector: '#backstage-panel',
    preferredSide: 'left',
  },
  score_perform: {
    id: 'score_perform',
    badge: '演出',
    title: '点击 LIVE! 结算得分',
    body: '按「蓝盒基本分 × 红盒倍率」计分，先加能力、再叠倍率最赚！',
    anchorSelector: '#perform-btn',
    preferredSide: 'left',
  },
  purple_bottom: {
    id: 'purple_bottom',
    badge: '负面',
    title: '紫牌落入后台最底端',
    body: '负面紫牌会叠在栈底，用底部解放或消耗牌及时清掉。',
    anchorSelector: '#backstage-panel',
    preferredSide: 'left',
  },
  stamina_overtime: {
    id: 'stamina_overtime',
    badge: '体力',
    title: '超时耗电续演 1 回合',
    body: '6 回合未达标自动耗 1 格体力加演；去排练室可恢复体力。',
    anchorSelector: '.battery-stamina',
    preferredSide: 'bottom',
  },
  rehearsal_star: {
    id: 'rehearsal_star',
    badge: '成长',
    title: '排练点加分并升星',
    body: '点顶栏「★ 阵容」分配排练点，加分同时推进 2★ / 3★ 招牌卡进化。',
    anchorSelector: '#btn-hud-roster',
    preferredSide: 'bottom',
  },
};

export interface TutorialTipState {
  introGuideSeen: boolean;
  suppressedTips: TutorialTipId[];
}

const DEFAULT_STATE: TutorialTipState = {
  introGuideSeen: false,
  suppressedTips: [],
};

const VALID_TIP_SET = new Set<string>(ALL_TUTORIAL_TIP_IDS);

export function loadTutorialTipState(
  storage: Pick<StorageAdapter, 'getItem'> | null,
): TutorialTipState {
  if (!storage) return { ...DEFAULT_STATE, suppressedTips: [] };
  try {
    const raw = storage.getItem(TUTORIAL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE, suppressedTips: [] };
    const parsed = JSON.parse(raw) as Partial<TutorialTipState>;
    const suppressed = Array.isArray(parsed.suppressedTips)
      ? Array.from(
          new Set(
            parsed.suppressedTips.filter(
              (id): id is TutorialTipId => typeof id === 'string' && VALID_TIP_SET.has(id),
            ),
          ),
        )
      : [];
    return {
      introGuideSeen: Boolean(parsed.introGuideSeen),
      suppressedTips: suppressed,
    };
  } catch {
    return { ...DEFAULT_STATE, suppressedTips: [] };
  }
}

export function saveTutorialTipState(
  storage: Pick<StorageAdapter, 'setItem'> | null,
  state: TutorialTipState,
): TutorialTipState {
  const normalized: TutorialTipState = {
    introGuideSeen: Boolean(state.introGuideSeen),
    suppressedTips: Array.from(new Set(state.suppressedTips.filter((id) => VALID_TIP_SET.has(id)))),
  };
  if (storage) {
    try {
      storage.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // 隐私模式或配额受限时静默忽略
    }
  }
  return normalized;
}

export class TipTracker {
  private readonly storage: Pick<StorageAdapter, 'getItem' | 'setItem'> | null;
  private state: TutorialTipState;

  constructor(storage: Pick<StorageAdapter, 'getItem' | 'setItem'> | null) {
    this.storage = storage;
    this.state = loadTutorialTipState(storage);
  }

  reload(): void {
    this.state = loadTutorialTipState(this.storage);
  }

  getState(): TutorialTipState {
    return {
      introGuideSeen: this.state.introGuideSeen,
      suppressedTips: [...this.state.suppressedTips],
    };
  }

  hasSeenIntroGuide(): boolean {
    return this.state.introGuideSeen;
  }

  markIntroGuideSeen(): void {
    if (this.state.introGuideSeen) return;
    this.state = saveTutorialTipState(this.storage, {
      ...this.state,
      introGuideSeen: true,
    });
  }

  isTipSuppressed(id: TutorialTipId): boolean {
    return this.state.suppressedTips.includes(id);
  }

  shouldShowTip(id: TutorialTipId): boolean {
    return !this.isTipSuppressed(id);
  }

  /** 仅当玩家勾选「不再显示」时持久化静默该提示 */
  suppressTip(id: TutorialTipId): void {
    if (this.isTipSuppressed(id)) return;
    this.state = saveTutorialTipState(this.storage, {
      ...this.state,
      suppressedTips: [...this.state.suppressedTips, id],
    });
  }

  getSuppressedCount(): number {
    return this.state.suppressedTips.length;
  }

  getTotalTipCount(): number {
    return ALL_TUTORIAL_TIP_IDS.length;
  }
}
