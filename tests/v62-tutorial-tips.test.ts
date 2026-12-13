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

describe('V6.2-B 尖塔式轻教程（TipTracker & 教程状态机）', () => {
  it('共定义 6 条情境首次触发提示，且均具备标题、角标、正文与锚点选择器', () => {
    expect(ALL_TUTORIAL_TIP_IDS).toHaveLength(6);
    for (const id of ALL_TUTORIAL_TIP_IDS) {
      const def = TUTORIAL_TIP_DEFS[id];
      expect(def.id).toBe(id);
      expect(def.badge.length).toBeGreaterThan(0);
      expect(def.title.length).toBeGreaterThan(0);
      expect(def.body.length).toBeGreaterThan(0);
      expect(def.anchorSelector.length).toBeGreaterThan(0);
    }
  });

  it('TipTracker 支持首次触发、localStorage 持久化去重、图解已读标记与全部重置', () => {
    const storage = createMemoryStorage();
    const t1 = new TipTracker(storage);
    expect(t1.hasSeenIntroGuide()).toBe(false);
    expect(t1.getSeenCount()).toBe(0);
    expect(t1.getTotalTipCount()).toBe(6);

    t1.markIntroGuideSeen();
    expect(t1.hasSeenIntroGuide()).toBe(true);

    expect(t1.tryTriggerTip('stage_swap')).toBe(true);
    expect(t1.tryTriggerTip('stage_swap')).toBe(false);
    expect(t1.tryTriggerTip('backstage_stack')).toBe(true);
    expect(t1.getSeenCount()).toBe(2);

    // 重新实例读取同一存储，确认持久化生效
    const t2 = new TipTracker(storage);
    expect(t2.hasSeenIntroGuide()).toBe(true);
    expect(t2.hasSeenTip('stage_swap')).toBe(true);
    expect(t2.hasSeenTip('backstage_stack')).toBe(true);
    expect(t2.tryTriggerTip('backstage_stack')).toBe(false);
    expect(t2.tryTriggerTip('purple_bottom')).toBe(true);
    expect(t2.getSeenCount()).toBe(3);

    // 重置全部教程提示后，图解与 6 条气泡全部可重新触发
    t2.resetAll();
    expect(t2.hasSeenIntroGuide()).toBe(false);
    expect(t2.getSeenCount()).toBe(0);
    expect(t2.hasSeenTip('stage_swap')).toBe(false);
    expect(t2.tryTriggerTip('stage_swap')).toBe(true);

    const t3 = new TipTracker(storage);
    expect(t3.hasSeenIntroGuide()).toBe(false);
    expect(t3.getSeenCount()).toBe(1);
  });

  it('存储损坏或包含未知 tip id 时安全降级而不崩溃', () => {
    const storage = createMemoryStorage();
    storage.setItem(TUTORIAL_STORAGE_KEY, '{broken-json');
    expect(loadTutorialTipState(storage)).toEqual({ introGuideSeen: false, seenTips: [] });

    storage.setItem(
      TUTORIAL_STORAGE_KEY,
      JSON.stringify({
        introGuideSeen: true,
        seenTips: ['stage_swap', 'unknown_tip_xyz', 'stage_swap', 'score_perform'],
      }),
    );
    const loaded = loadTutorialTipState(storage);
    expect(loaded.introGuideSeen).toBe(true);
    expect(loaded.seenTips).toEqual(['stage_swap', 'score_perform']);

    const noStorage = new TipTracker(null);
    expect(noStorage.tryTriggerTip('rehearsal_star')).toBe(true);
    expect(noStorage.tryTriggerTip('rehearsal_star')).toBe(false);
  });

  it('局内 Run HUD 顶部栏包含可随时打开的设置按钮（用于重看新手教程与重置提示）', () => {
    const runState = RunController.startNew(createMemoryStorage(), {
      seed: 'TUT-HUD-1',
      skipStarterBlessing: true,
    }).state;
    const html = renderRunHudHtml(runState);
    expect(html).toContain('id="btn-hud-settings"');
    expect(html).toContain('data-testid="btn-hud-settings"');
  });
});
