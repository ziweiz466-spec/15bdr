/**
 * 新版卡牌 2D 低多边形卡图与磁带竖脊元数据（对齐 public/美术参考/卡牌设计.html）
 */
import type { CardColor, CardRarity } from '../content/types';
import type { CardInstance } from '../game/battle-types';

export type LowPolyArtKind =
  | 'pick'
  | 'bolt'
  | 'cards'
  | 'camera'
  | 'glitch'
  | 'wave'
  | 'crack'
  | 'prism'
  | 'cassette'
  | 'star';

export interface CardCassetteMeta {
  artKind: LowPolyArtKind;
  typeTag: string;
  watermark: string;
  serial: string;
  rarityTier: 'R' | 'SR' | 'SSR';
  rarityLabel: string;
}

const ART_SVGS: Record<LowPolyArtKind, string> = {
  pick: `
    <polygon points="18,32 36,18 42,40" fill="#ffe600" stroke="#14151a" stroke-width="2.5"/>
    <polygon points="88,78 106,66 102,92" fill="#ffffff" stroke="#14151a" stroke-width="2.5"/>
    <polygon points="60,18 98,38 86,84 60,104" fill="#0060c7" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="60,18 22,38 34,84 60,104" fill="#38b6ff" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="60,18 82,46 60,104 38,46" fill="#99e2ff" stroke="#14151a" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="48,50 72,50 60,74" fill="#ffffff" stroke="#14151a" stroke-width="2.5" stroke-linejoin="round"/>
  `,
  bolt: `
    <polygon points="20,76 42,58 34,86" fill="#ffe600" stroke="#14151a" stroke-width="2.5"/>
    <polygon points="84,26 104,34 88,48" fill="#ffffff" stroke="#14151a" stroke-width="2.5"/>
    <polygon points="68,14 30,64 58,64 46,108 64,54 50,54" fill="#ffeb3b" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="68,14 64,54 90,54 46,108 58,64 50,54" fill="#ff9800" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="68,14 58,54 78,54" fill="#ffffff" opacity="0.65"/>
  `,
  cards: `
    <polygon points="22,28 64,20 74,82 32,90" fill="#d7e4f2" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="22,28 64,20 48,58" fill="#ffffff" stroke="#14151a" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="52,32 96,38 88,98 44,92" fill="#0066cc" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="52,32 96,38 66,68" fill="#4ec3ff" stroke="#14151a" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="52,32 66,68 44,92" fill="#99e2ff" stroke="#14151a" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="74,56 98,64 80,76" fill="#ffe600" stroke="#14151a" stroke-width="2.5" stroke-linejoin="round"/>
  `,
  camera: `
    <polygon points="18,40 42,40 48,28 74,28 80,40 102,40 102,88 18,88" fill="#14151a" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="18,40 48,28 60,64 18,88" fill="#2d303d" stroke="#14151a" stroke-width="2.5"/>
    <polygon points="84,48 96,48 90,58" fill="#00d4ff" stroke="#ffffff" stroke-width="1.5"/>
    <polygon points="60,44 76,50 80,66 72,80 54,80 44,66 48,50" fill="#ffffff" stroke="#14151a" stroke-width="2.5"/>
    <polygon points="60,50 70,55 72,66 64,74 52,72 50,60" fill="#ff2e7e" stroke="#14151a" stroke-width="2"/>
    <polygon points="60,50 70,55 58,64" fill="#ffe600"/>
  `,
  glitch: `
    <polygon points="60,18 102,94 18,94" fill="#ffe600" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="60,18 102,94 60,72" fill="#e0b800" stroke="#14151a" stroke-width="2.5" stroke-linejoin="round"/>
    <rect x="24" y="54" width="66" height="8" fill="#ff2e63" stroke="#14151a" stroke-width="2"/>
    <polygon points="56,38 64,38 62,68 58,68" fill="#14151a"/>
    <rect x="56" y="76" width="8" height="8" fill="#14151a"/>
  `,
  star: `
    <polygon points="22,26 36,20 34,38" fill="#ffffff" stroke="#14151a" stroke-width="2.2"/>
    <polygon points="94,82 106,72 102,94" fill="#ff2e63" stroke="#14151a" stroke-width="2.2"/>
    <polygon points="60,14 73,43 104,46 80,67 88,98 60,82 32,98 40,67 16,46 47,43" fill="#ffe600" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="60,14 73,43 60,56 47,43" fill="#ffffff" opacity="0.72"/>
    <polygon points="60,56 80,67 88,98 60,82" fill="#f59e0b" opacity="0.88"/>
  `,
  wave: `
    <polygon points="60,18 96,42 84,92 36,92 24,42" fill="#10b981" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="60,18 96,42 60,58 24,42" fill="#6ee7b7" stroke="#14151a" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="60,36 78,56 60,82 42,56" fill="#ffffff" stroke="#14151a" stroke-width="2.5" stroke-linejoin="round"/>
    <polygon points="60,46 70,58 60,72 50,58" fill="#d9f926"/>
  `,
  crack: `
    <circle cx="60" cy="60" r="38" fill="#7c3aed" stroke="#14151a" stroke-width="3"/>
    <polygon points="60,22 78,52 60,60 46,42" fill="#c4b5fd"/>
    <polygon points="34,42 54,60 36,80 62,68 84,84 68,58 86,38 60,52" fill="#ffe600" stroke="#14151a" stroke-width="2.5" stroke-linejoin="round"/>
  `,
  prism: `
    <polygon points="60,16 100,60 60,104 20,60" fill="#ffffff" stroke="#14151a" stroke-width="3" stroke-linejoin="round"/>
    <polygon points="60,16 100,60 60,60" fill="#ff2e63" stroke="#14151a" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="20,60 60,16 60,60" fill="#ffe600" stroke="#14151a" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="20,60 60,60 60,104" fill="#0088ff" stroke="#14151a" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="100,60 60,104 60,60" fill="#12c978" stroke="#14151a" stroke-width="2" stroke-linejoin="round"/>
    <polygon points="60,42 74,60 60,78 46,60" fill="#ffffff" stroke="#14151a" stroke-width="2.5"/>
  `,
  cassette: `
    <rect x="20" y="34" width="80" height="52" rx="6" fill="#cbd5e1" stroke="#14151a" stroke-width="3"/>
    <polygon points="20,34 100,34 86,54 34,54" fill="#f8fafc" stroke="#14151a" stroke-width="2.2"/>
    <rect x="30" y="52" width="60" height="20" rx="4" fill="#14151a"/>
    <circle cx="44" cy="62" r="6" fill="#ffffff"/>
    <circle cx="76" cy="62" r="6" fill="#ffffff"/>
    <polygon points="32,86 88,86 82,76 38,76" fill="#64748b" stroke="#14151a" stroke-width="2"/>
  `,
};

export function renderLowPolyCardArtSvg(kind: LowPolyArtKind): string {
  return `<svg class="lowpoly-art" viewBox="0 0 120 120" aria-hidden="true">${ART_SVGS[kind]}</svg>`;
}

const COLOR_META: Record<CardColor, { art: LowPolyArtKind; typeTag: string; watermark: string }> = {
  red: { art: 'bolt', typeTag: 'BOOST // AMP', watermark: 'AMP' },
  blue: { art: 'cards', typeTag: 'TACTIC // DECK', watermark: 'CUE' },
  yellow: { art: 'star', typeTag: 'LIVE // MULT', watermark: 'LIVE' },
  green: { art: 'wave', typeTag: 'BUFF // SYNC', watermark: 'SYNC' },
  purple: { art: 'crack', typeTag: 'DEBUFF // ERR', watermark: 'ERR' },
  black: { art: 'glitch', typeTag: 'CURSE // ERR', watermark: 'NOISE' },
  gray: { art: 'cassette', typeTag: 'TOKEN // FUEL', watermark: 'FUEL' },
  white: { art: 'camera', typeTag: 'EVENT // SP', watermark: 'SPEC' },
  prism: { art: 'prism', typeTag: 'PRISM // ALL', watermark: 'PRISM' },
};

const RARITY_MAP: Record<CardRarity, { tier: 'R' | 'SR' | 'SSR'; label: string }> = {
  starter: { tier: 'R', label: 'INIT' },
  common: { tier: 'R', label: 'R' },
  uncommon: { tier: 'SR', label: 'SR' },
  rare: { tier: 'SSR', label: 'SSR' },
  signature: { tier: 'SSR', label: 'SIG' },
  npc_tool: { tier: 'R', label: 'NPC' },
  token: { tier: 'R', label: 'TKN' },
  status: { tier: 'R', label: 'STS' },
};

function hashSerialNum(defId: string): string {
  let h = 0;
  for (let i = 0; i < defId.length; i += 1) {
    h = (h * 31 + defId.charCodeAt(i)) % 99;
  }
  return String(h + 1).padStart(2, '0');
}

function resolveCardArtKind(
  card: Pick<CardInstance, 'defId' | 'color' | 'keywords' | 'backstageSupport' | 'backstagePerform'>,
): LowPolyArtKind {
  const id = card.defId;
  if (id.includes('pick') || id.includes('solo') || id.includes('guitar')) return 'pick';
  if (id.includes('shot') || id.includes('light') || id.includes('spotlight') || id.includes('wing')) return 'camera';
  if (id.includes('tape') || id.includes('cassette') || id.includes('eject') || id.includes('bottom_draw') || id.includes('deep_tidy')) return 'cassette';
  if (id.includes('doubler') || id.includes('fast_forward')) return 'wave';
  if (card.keywords?.includes('任务')) return 'star';
  if (card.backstageSupport && card.color === 'yellow') return 'camera';
  return COLOR_META[card.color].art;
}

export function getCardCassetteMeta(
  card: Pick<CardInstance, 'defId' | 'color' | 'rarity' | 'keywords' | 'backstageSupport' | 'backstagePerform'>,
): CardCassetteMeta {
  const base = COLOR_META[card.color] ?? COLOR_META.white;
  const rar = RARITY_MAP[card.rarity] ?? { tier: 'R', label: 'R' };
  const prefix =
    card.rarity === 'signature'
      ? 'SG'
      : card.rarity === 'npc_tool'
        ? 'NP'
        : card.color === 'black' || card.color === 'purple'
          ? 'ER'
          : 'PK';

  return {
    artKind: resolveCardArtKind(card),
    typeTag: base.typeTag,
    watermark: base.watermark,
    serial: `${prefix}-${hashSerialNum(card.defId)}`,
    rarityTier: rar.tier,
    rarityLabel: rar.label,
  };
}
