import { describe, expect, it } from 'vitest';
import { PHASE1_ENEMIES, PHASE1_MEMBERS } from '../src/content/catalog';
import { MultiStreamRng } from '../src/core/rng';
import { BattleSession } from '../src/game/battle';
import { buildPresetDeck } from '../src/ui/battle-hud';
import { renderScoreBannerHtml, resolveMultHeatTier } from '../src/ui/score-board-dom';

describe('D-2.6A Task 1 计分板红蓝反转与三档热度', () => {
  it('resolveMultHeatTier 按 ≥1.5 / ≥3.0 / ≥5.0 分档且慢热锁定时强制归 0', () => {
    expect(resolveMultHeatTier(1.0)).toBe(0);
    expect(resolveMultHeatTier(1.49)).toBe(0);
    expect(resolveMultHeatTier(1.5)).toBe(1);
    expect(resolveMultHeatTier(2.99)).toBe(1);
    expect(resolveMultHeatTier(3.0)).toBe(2);
    expect(resolveMultHeatTier(4.99)).toBe(2);
    expect(resolveMultHeatTier(5.0)).toBe(3);
    expect(resolveMultHeatTier(8.5, true)).toBe(0);
  });

  it('renderScoreBannerHtml 输出蓝=基础/红=倍率双盒、移除 .mult-tip、支持热度与碰撞态', () => {
    const { deck, levels } = buildPresetDeck('starter_lv1');
    const nonSlowEnemy = PHASE1_ENEMIES.find((e) => e.traitId !== 'act1_nyanpasu') ?? PHASE1_ENEMIES[1]!;
    const session = new BattleSession({
      rng: new MultiStreamRng('score-board-test'),
      enemy: nonSlowEnemy,
      members: PHASE1_MEMBERS,
      memberLevels: levels,
      deck,
    });

    const standby = renderScoreBannerHtml(session.state);
    expect(standby.html).toContain('fc-box is-chips');
    expect(standby.html).toContain('fc-box is-mult');
    expect(standby.html).toContain('fc-total-chip');
    expect(standby.html).not.toContain('mult-tip');
    expect(standby.html).toContain('data-mult-heat="0"');

    const hotCollide = renderScoreBannerHtml(session.state, {
      liveScore: 120,
      liveBaseMult: 2.5,
      liveIndep: 2.0,
      liveTurnScore: 600,
      isColliding: true,
    });
    expect(hotCollide.html).toContain('is-mult-heat-3');
    expect(hotCollide.html).toContain('is-colliding');
    expect(hotCollide.html).toContain('data-mult-heat="3"');
    expect(hotCollide.metrics.combinedMult).toBe(5);
    expect(hotCollide.metrics.turnPreview).toBe(600);
  });
});
