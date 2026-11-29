import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { createRun, claimRelic, resolveRelicChoice } from '../src/game/run/run';

describe('拾取遗物选牌', () => {
  it('新琴弦让红牌定义永久 +6', () => {
    const run = createRun({ seed: 5, bandId: 'b1' });
    const red = run.deck.find((ref) => {
      const card = content.cards.find((item) => item.id === ref.cardId);
      return card?.color === 'red';
    });
    expect(red).toBeDefined();
    run.pendingRelic = 'relic-new-strings';
    claimRelic(run, true);
    expect(run.relicChoice?.kind).toBe('red-upgrade');
    resolveRelicChoice(run, red!.uid);
    expect(run.cardIdBonus?.[red!.cardId]).toBe(6);
    expect(run.relicChoice).toBeNull();
  });

  it('旧琴盒移除所选牌并同步定义列表', () => {
    const run = createRun({ seed: 6, bandId: 'b1' });
    const target = run.deck[0]!;
    const before = run.deck.length;
    run.pendingRelic = 'relic-old-case';
    claimRelic(run, true);
    expect(run.relicChoice?.kind).toBe('remove');
    resolveRelicChoice(run, target.uid);
    expect(run.deck).toHaveLength(before - 1);
    expect(run.deckCardIds).toHaveLength(before - 1);
  });
});
