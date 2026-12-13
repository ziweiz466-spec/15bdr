import { describe, expect, it } from 'vitest';
import type { StorageAdapter } from '../src/core/save';
import {
  ALL_TUTORIAL_TIP_IDS,
  TUTORIAL_STORAGE_KEY,
  TUTORIAL_TIP_DEFS,
  TipTracker,
  loadTutorialTipState,
} from '../src/game/tutorial-tracker';
import { RunController } from '../src/game/run-state';
import { renderRunHudHtml } from '../src/ui/run-hud';
import { TUTORIAL_GUIDE_PAGE_COUNT } from '../src/ui/tutorial-guide-modal';

function createMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe('V6.2-B 尖塔式轻教程（3 页循环图解 & 勾选不再显示气泡）', () => {
  it('新手教程固定为 3 页直观图解，且 6 条情境提示均具备简明文案与锚点', () => {
    expect(TUTORIAL_GUIDE_PAGE_COUNT).toBe(3);
    expect(ALL_TUTORIAL_TIP_IDS).toHaveLength(6);
    for (const id of ALL_TUTORIAL_TIP_IDS) {
      const def = TUTORIAL_TIP_DEFS[id];
      expect(def.id).toBe(id);
      expect(def.badge.length).toBeGreaterThan(0);
      expect(def.title.length).toBeGreaterThan(0);
      expect(def.body.length).toBeGreaterThan(0);
      expect(def.body.length).toBeLessThanOrEqual(40);
      expect(def.anchorSelector.length).toBeGreaterThan(0);
    }
  });

  it('TipTracker 默认不自动静默，仅在玩家勾选「不再显示」调用 suppressTip 后持久化隐藏', () => {
    const storage = createMemoryStorage();
    const t1 = new TipTracker(storage);
    expect(t1.hasSeenIntroGuide()).toBe(false);
    expect(t1.getSuppressedCount()).toBe(0);
    expect(t1.getTotalTipCount()).toBe(6);

    t1.markIntroGuideSeen();
    expect(t1.hasSeenIntroGuide()).toBe(true);

    // 多次检查 shouldShowTip 不会自动静默提示
    expect(t1.shouldShowTip('stage_swap')).toBe(true);
    expect(t1.shouldShowTip('stage_swap')).toBe(true);
    expect(t1.getSuppressedCount()).toBe(0);

    // 勾选「不再显示」后调用 suppressTip，立即持久化静默
    t1.suppressTip('stage_swap');
    t1.suppressTip('backstage_stack');
    expect(t1.isTipSuppressed('stage_swap')).toBe(true);
    expect(t1.shouldShowTip('stage_swap')).toBe(false);
    expect(t1.shouldShowTip('score_perform')).toBe(true);
    expect(t1.getSuppressedCount()).toBe(2);

    // 重新实例读取同一存储，确认持久化生效
    const t2 = new TipTracker(storage);
    expect(t2.hasSeenIntroGuide()).toBe(true);
    expect(t2.isTipSuppressed('stage_swap')).toBe(true);
    expect(t2.isTipSuppressed('backstage_stack')).toBe(true);
    expect(t2.shouldShowTip('purple_bottom')).toBe(true);
    t2.suppressTip('purple_bottom');
    expect(t2.getSuppressedCount()).toBe(3);
  });

  it('旧版 seenTips 数据、损坏存储或未知 tip id 均安全降级而不崩溃', () => {
    const storage = createMemoryStorage();
    storage.setItem(TUTORIAL_STORAGE_KEY, '{broken-json');
    expect(loadTutorialTipState(storage)).toEqual({ introGuideSeen: false, suppressedTips: [] });

    // 旧版仅含 seenTips 时保留 introGuideSeen，但不误把未勾选不再显示的提示静默
    storage.setItem(
      TUTORIAL_STORAGE_KEY,
      JSON.stringify({
        introGuideSeen: true,
        seenTips: ['stage_swap', 'backstage_stack'],
      }),
    );
    expect(loadTutorialTipState(storage)).toEqual({ introGuideSeen: true, suppressedTips: [] });

    storage.setItem(
      TUTORIAL_STORAGE_KEY,
      JSON.stringify({
        introGuideSeen: true,
        suppressedTips: ['stage_swap', 'unknown_tip_xyz', 'stage_swap', 'score_perform'],
      }),
    );
    const loaded = loadTutorialTipState(storage);
    expect(loaded.introGuideSeen).toBe(true);
    expect(loaded.suppressedTips).toEqual(['stage_swap', 'score_perform']);

    const noStorage = new TipTracker(null);
    expect(noStorage.shouldShowTip('rehearsal_star')).toBe(true);
    noStorage.suppressTip('rehearsal_star');
    expect(noStorage.shouldShowTip('rehearsal_star')).toBe(false);
  });

  it('局内 Run HUD 顶部栏包含可随时打开的设置按钮（用于回顾新手教程）', () => {
    const runState = RunController.startNew(createMemoryStorage(), {
      seed: 'TUT-HUD-1',
      skipStarterBlessing: true,
    }).state;
    const html = renderRunHudHtml(runState);
    expect(html).toContain('id="btn-hud-settings"');
    expect(html).toContain('data-testid="btn-hud-settings"');
  });
});
