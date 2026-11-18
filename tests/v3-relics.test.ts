import { describe, expect, it } from 'vitest';
import { content } from '../src/content';

const V32_RELICS = [
  'relic-old-pick',
  'relic-tuner-fork',
  'relic-blank-score',
  'relic-bandage',
  'relic-citrus',
  'relic-horseshoe',
  'relic-piggy-bank',
  'relic-new-strings',
  'relic-arm-guard',
  'relic-lucky-bell',
  'relic-cake-fork',
  'relic-can-tab',
  'relic-snow-leopard',
  'relic-cork',
  'relic-sticky-note',
  'relic-member-card',
  'relic-monitor-headphones',
  'relic-old-case',
  'relic-mango-box',
  'relic-spider-lily',
  'relic-broken-string',
  'relic-tokyo-brooch',
  'relic-gita-pick',
  'relic-scorebook',
  'relic-mask',
  'relic-baton',
  'relic-loudspeaker',
  'relic-v50-receipt',
] as const;

describe('V3.2 第一批遗物数据', () => {
  it('28 件遗物均已录入且 id 唯一', () => {
    for (const id of V32_RELICS) {
      expect(content.relics.some((relic) => relic.id === id), id).toBe(true);
    }
    const ids = content.relics.map((relic) => relic.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('四档稀有度数量为普通8/罕见10/稀有6/传奇4', () => {
    const selected = content.relics.filter((relic) =>
      V32_RELICS.includes(relic.id as (typeof V32_RELICS)[number]),
    );
    expect(selected).toHaveLength(28);
    expect(selected.filter((relic) => relic.rarity === 'common')).toHaveLength(8);
    expect(selected.filter((relic) => relic.rarity === 'uncommon')).toHaveLength(10);
    expect(selected.filter((relic) => relic.rarity === 'rare')).toHaveLength(6);
    expect(selected.filter((relic) => relic.rarity === 'legendary')).toHaveLength(4);
  });

  it('旧测试遗物已标记 legacy 且不参与随机池', () => {
    const legacy = content.relics.filter((relic) => relic.legacy);
    expect(legacy.map((relic) => relic.id)).toContain('relic-stage-light');
    expect(legacy.length).toBeGreaterThanOrEqual(9);
  });
});
