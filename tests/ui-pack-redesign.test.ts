import { describe, expect, it } from 'vitest';
import { MultiStreamRng } from '../src/core/rng';
import { generateMixedPack } from '../src/game/mixed-pack';
import { generateStarterSrPack } from '../src/game/starter-pack';
import { renderCharPackHtml } from '../src/ui/char-pack-view';
import { markMixedPackPendingReveal, renderMixedPackStageHtml } from '../src/ui/mixed-pack-view';
import { renderPackCoverHtml } from '../src/ui/pack-cover-renderer';

describe('UI-2 & UI-3: 卡包封面换装、开局包新版角色卡与开包全流程', () => {
  it('渲染白银/黄金/黑金铝箔卡包与单人/新手珠光包封面', () => {
    const silver = renderPackCoverHtml({ tier: 'silver', openAttr: 'data-mp-open' });
    const gold = renderPackCoverHtml({ tier: 'gold', openAttr: 'data-mp-open' });
    const blackgold = renderPackCoverHtml({ tier: 'blackgold', openAttr: 'data-mp-open' });
    const solo = renderPackCoverHtml({ tier: 'character', openAttr: 'data-mp-open' });
    const starter = renderPackCoverHtml({ tier: 'starter', openAttr: 'data-cp-open' });

    expect(silver).toContain('data-tier="silver"');
    expect(silver).toContain('SILVER');
    expect(silver).toContain('SLIDE TO TEAR');
    expect(gold).toContain('data-tier="gold"');
    expect(gold).toContain('FEVER!!');
    expect(blackgold).toContain('data-tier="blackgold"');
    expect(blackgold).toContain('MASTER');
    expect(solo).toContain('class="char-pack');
    expect(solo).toContain('SOLO');
    expect(starter).toContain('STARTER');
    expect(starter).toContain('SR 3选1');
  });

  it('开局新手包保留三选一与免费换批，并使用新版磁带塑料盒角色卡', () => {
    const rng = new MultiStreamRng('UI2-STARTER').stream('char');
    const pack = generateStarterSrPack(rng);

    const sealedHtml = renderCharPackHtml(pack, [], { testPrefix: 'starter-pack' });
    expect(sealedHtml).toContain('class="char-pack');
    expect(sealedHtml).toContain('data-cp-open');

    pack.opened = true;
    const openedHtml = renderCharPackHtml(pack, [], { testPrefix: 'starter-pack' });
    expect(openedHtml).toContain('starter-pack-reroll-btn');
    expect(openedHtml).toContain('mc-acrylic-shell');
    expect(openedHtml).toContain('cp-cassette-card');
    expect(openedHtml).toContain('data-cp-member-tip');
    expect(openedHtml).toContain('exclusive-attachment');
    expect(openedHtml).toContain('>招募</button>');
  });

  it('混搭包开包流程：未撕封封面 -> 刚撕开卡背入场 -> 包含角色磁带背/黑胶背与绑定招牌卡滑出结构', () => {
    const rng = new MultiStreamRng('UI3-MIXED').stream('reward');
    const pack = generateMixedPack(
      {
        members: [],
        relicIds: [],
        shunnedMemberIds: [],
        lastMixedPackGeneralCardIds: [],
        charPity: { packsSinceSrPlus: 0, packsSinceSsrPlus: 0 },
      },
      'common',
      rng,
    );

    const sealedHtml = renderMixedPackStageHtml(pack, [], [], { testPrefix: 'test-mp' });
    expect(sealedHtml).toContain('data-tier="silver"');
    expect(sealedHtml).toContain('data-mp-open');

    pack.opened = true;
    markMixedPackPendingReveal(pack, 'test-mp');
    const backStageHtml = renderMixedPackStageHtml(pack, [], [], { testPrefix: 'test-mp' });
    expect(backStageHtml).toContain('mp-reveal-slot');
    expect(backStageHtml).toContain('is-char-back');
    expect(backStageHtml).toContain('is-card-back');
    expect(backStageHtml).toContain('exclusive-attachment');
    expect(backStageHtml).toContain('tether-connector');
    expect(backStageHtml).toContain('mc-acrylic-shell');
    expect(backStageHtml).toContain('data-mp-flip-all');
  });
});
