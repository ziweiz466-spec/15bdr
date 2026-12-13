/**
 * 尖塔式轻教程状态追踪与持久化（纯逻辑，通过 StorageAdapter 读写，严禁依赖 DOM 或浏览器 API）
 * - 账号首次进入战斗弹出 2 页极简图解（introGuideSeen）
 * - 6 条情境首次触发气泡（seenTips，localStorage 持久化）
 * - 支持设置页一键重看图解与重置全部教程提示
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
    badge: '站位提示',
    title: '自由换位 & 3号 C位',
    body: '悬停角色点击 ◀ ▶ 或直接拖动可随时免费换位；3 号位是 C 位，结算按 1→5 号位依次进行。',
    anchorSelector: '#stage-members',
    preferredSide: 'top',
  },
  backstage_stack: {
    id: 'backstage_stack',
    badge: '后台堆栈',
    title: '6 格透明磁带后台',
    body: '后台最多 6 格。「投入」进栈顶，「解放/取回」从顶部出；带【驻场】的牌演完留场持续生效。',
    anchorSelector: '#backstage-panel',
    preferredSide: 'left',
  },
  score_perform: {
    id: 'score_perform',
    badge: '演出算分',
    title: '基本分(蓝) × 倍率(红)',
    body: '先出牌拉高角色能力与后台倍率，最后点 ▶ LIVE! 按「蓝盒基本分 × 红盒倍率」合算冲击目标分！',
    anchorSelector: '#perform-btn',
    preferredSide: 'left',
  },
  purple_bottom: {
    id: 'purple_bottom',
    badge: '负面状态',
    title: '紫牌默认入后台栈底',
    body: '「紧张/破音/走神/僵直」会落到后台最底端并叠层，可用底部解放、消耗或净化牌及时清掉。',
    anchorSelector: '#backstage-panel',
    preferredSide: 'left',
  },
  stamina_overtime: {
    id: 'stamina_overtime',
    badge: '体力续命',
    title: '3 格电量超时加演',
    body: '常规战斗限 6 回合；超时未达标时有体力会自动耗电 1 格追加 1 回合，电量耗尽再败才算结束！',
    anchorSelector: '.battery-stamina',
    preferredSide: 'bottom',
  },
  rehearsal_star: {
    id: 'rehearsal_star',
    badge: '排练成长',
    title: '排练点双线加分与升星',
    body: '点顶栏「★ 阵容」分配排练点：1★/2★ 每次 +2 能力并推进升星进化招牌卡（3★ 每次 +4）！',
    anchorSelector: '#btn-hud-roster',
    preferredSide: 'bottom',
  },
};

export interface TutorialTipState {
  introGuideSeen: boolean;
  seenTips: TutorialTipId[];
}

const DEFAULT_STATE: TutorialTipState = {
  introGuideSeen: false,
  seenTips: [],
};

const VALID_TIP_SET = new Set<string>(ALL_TUTORIAL_TIP_IDS);

export function loadTutorialTipState(
  storage: Pick<StorageAdapter, 'getItem'> | null,
): TutorialTipState {
  if (!storage) return { ...DEFAULT_STATE, seenTips: [] };
  try {
    const raw = storage.getItem(TUTORIAL_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE, seenTips: [] };
    const parsed = JSON.parse(raw) as Partial<TutorialTipState>;
    const seen = Array.isArray(parsed.seenTips)
      ? Array.from(new Set(parsed.seenTips.filter((id): id is TutorialTipId => typeof id === 'string' && VALID_TIP_SET.has(id))))
      : [];
    return {
      introGuideSeen: Boolean(parsed.introGuideSeen),
      seenTips: seen,
    };
  } catch {
    return { ...DEFAULT_STATE, seenTips: [] };
  }
}

export function saveTutorialTipState(
  storage: Pick<StorageAdapter, 'setItem'> | null,
  state: TutorialTipState,
): TutorialTipState {
  const normalized: TutorialTipState = {
    introGuideSeen: Boolean(state.introGuideSeen),
    seenTips: Array.from(new Set(state.seenTips.filter((id) => VALID_TIP_SET.has(id)))),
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
      seenTips: [...this.state.seenTips],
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

  hasSeenTip(id: TutorialTipId): boolean {
    return this.state.seenTips.includes(id);
  }

  /** 仅在首次触发时返回 true 并立即持久化记录 */
  tryTriggerTip(id: TutorialTipId): boolean {
    if (this.hasSeenTip(id)) return false;
    this.state = saveTutorialTipState(this.storage, {
      ...this.state,
      seenTips: [...this.state.seenTips, id],
    });
    return true;
  }

  getSeenCount(): number {
    return this.state.seenTips.length;
  }

  getTotalTipCount(): number {
    return ALL_TUTORIAL_TIP_IDS.length;
  }

  /** 重置新手图解与全部 6 条情境提示状态 */
  resetAll(): void {
    this.state = saveTutorialTipState(this.storage, {
      introGuideSeen: false,
      seenTips: [],
    });
  }
}
