/**
 * 全卡动态括号预览规范（“每 N 次 / 每有 1 张 / 手牌酝酿”等动态增益末尾实时渲染 `（当前：...）`）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API，严守 350 行红线。
 */
import { countBackstageColorStacks, countBackstageDistinctColors } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { countCardsInExhaustById } from './card-effects-extra';
import { PEBBLE_CARD_ID } from './member-passives';
import { getBattleWhiteConsumedCount } from './member-passives-exp';

function fmtPreviewNum(val: number): string {
  return String(Number(val.toFixed(2)));
}

function getTargetHandRetainCount(state: BattleState, card: Pick<CardInstance, 'uid'>): number {
  const inBackstage = state.backstage.some((c) => c.uid === card.uid);
  return state.hand.filter((c) => Boolean(c.retain) && (inBackstage || c.uid !== card.uid)).length;
}

/** 计算卡牌正文末尾实时括号预览文案（不适用返回 undefined） */
export function buildCardDynamicPreviewSuffix(
  state: BattleState,
  card: Pick<CardInstance, 'uid' | 'defId' | 'brewBonus' | 'handBrewPerTurn'>,
): string | undefined {
  if (card.defId === 'red_underground_demo') {
    return `（当前：+${6 + Math.floor(card.brewBonus ?? 0)}）`;
  }
  if (card.defId === 'red_trump_solo') {
    return `（当前：×${fmtPreviewNum(1.6 + (card.brewBonus ?? 0))}）`;
  }
  if (card.defId === 'yellow_rare_master_tape') {
    return `（当前：+${fmtPreviewNum(0.35 + (card.brewBonus ?? 0))}）`;
  }
  if (typeof card.handBrewPerTurn === 'number' && card.handBrewPerTurn > 0) {
    return `（当前：+${Math.floor(card.brewBonus ?? 0)}）`;
  }

  switch (card.defId) {
    case 'red_burnout_encore': {
      const n = countBackstageColorStacks(state.backstage, ['green', 'white']);
      return `（当前：×${fmtPreviewNum(Math.pow(1.15, n))}）`;
    }
    case 'red_ash_fugue': {
      const units = Math.floor(state.exhaustPile.length / 2);
      return `（当前：×${fmtPreviewNum(Math.pow(1.12, units))}）`;
    }
    case 'yellow_lightstick_sea': {
      const units = Math.floor((state.turnCounters.derivativesTriggeredThisTurn ?? 0) / 2);
      return `（当前：×${fmtPreviewNum(Math.pow(1.12, units))}）`;
    }
    case 'sig_tomori_1': {
      const pebbles = state.backstage.filter((c) => c.defId === PEBBLE_CARD_ID).length;
      return `（当前：+${pebbles * 7}）`;
    }
    case 'sig_tomori_2': {
      const pebbles = state.backstage.filter((c) => c.defId === PEBBLE_CARD_ID).length;
      return `（当前：全队+${pebbles * 2}/灯+${pebbles * 9}）`;
    }
    case 'sig_tomori_3': {
      const pebbles = state.backstage.filter((c) => c.defId === PEBBLE_CARD_ID).length;
      return `（当前：×${fmtPreviewNum(Math.pow(1.35, pebbles))}，全队+${pebbles * 3}）`;
    }
    case 'sig_uika_3': {
      const handRetain = getTargetHandRetainCount(state, card);
      const bsWhitePurple = countBackstageColorStacks(state.backstage, ['white', 'purple']);
      const units = handRetain + bsWhitePurple;
      return `（当前：+${fmtPreviewNum(units * 0.2)}/×${fmtPreviewNum(Math.pow(1.1, units))}）`;
    }
    case 'red_eject_energy':
      return `（当前：+${(state.turnCounters.backstageLeftCount + 1) * 5}）`;
    case 'yellow_dense_arrange': {
      const groups = Math.floor(state.turnCounters.cardsPlayed / 3);
      return `（当前：+${fmtPreviewNum(groups * 0.4)}）`;
    }
    case 'red_louder_fight': {
      const purples = countBackstageColorStacks(state.backstage, ['purple']);
      return `（当前：+${purples * 2}）`;
    }
    case 'yellow_rainbow_lights': {
      const colors = countBackstageDistinctColors(state.backstage);
      return `（当前：+${fmtPreviewNum(colors * 0.3)}）`;
    }
    case 'yellow_vinyl_collector': {
      const crafted = state.backstage.filter((c) => Boolean(c.craft)).length;
      return `（当前：×${fmtPreviewNum(Math.pow(1.2, crafted))}）`;
    }
    case 'yellow_old_dreams': {
      const units = Math.floor(state.discardPile.length / 4);
      return `（当前：+${fmtPreviewNum(units * 0.25)}）`;
    }
    case 'yellow_human_wave': {
      const units = Math.floor(state.drawPile.length / 5);
      return `（当前：+${units * 2}）`;
    }
    case 'yellow_freeze_note': {
      const retained = getTargetHandRetainCount(state, card);
      return `（当前：+${retained * 2}）`;
    }
    case 'yellow_fixed_camera': {
      const locked = state.members.filter((m) => !m.absent && m.locked).length;
      return `（当前：+${locked * 2}）`;
    }
    case 'yellow_scandal_traffic': {
      const blackCnt =
        state.hand.filter((c) => c.color === 'black').length +
        state.drawPile.filter((c) => c.color === 'black').length;
      return `（当前：×${fmtPreviewNum(Math.pow(1.15, blackCnt))}）`;
    }
    case 'prism_budokan_dream': {
      const prev = Number(state.battleCounters.extraFlags?.budokanTriggers ?? 0);
      return `（当前：基本分+25，×${fmtPreviewNum(1.5 + prev * 0.35)}）`;
    }
    case 'blue_deep_tidy': {
      const cnt = Math.min(2, state.backstage.length);
      return `（当前：抽${cnt}）`;
    }
    case 'blue_stage_sprint': {
      const locked = state.members.filter((m) => !m.absent && m.locked).length;
      return `（当前：抽${locked}）`;
    }
    case 'sig_soyo_3': {
      const drawCnt = state.backstage.filter((c) => ['red', 'blue', 'yellow', 'prism'].includes(c.color)).length;
      return `（当前：抽${drawCnt}）`;
    }
    case 'sig_rana_3': {
      const exhausted = countCardsInExhaustById(state, 'token_matcha_parfait');
      const freeCnt = Math.min(2, Math.floor(exhausted / 2));
      return `（当前：免费打${freeCnt}）`;
    }
    case 'sig_bocchi_1':
    case 'sig_bocchi_2':
    case 'sig_bocchi_3': {
      const purples = countBackstageColorStacks(state.backstage, ['purple']);
      const per = card.defId === 'sig_bocchi_3' ? 13 : card.defId === 'sig_bocchi_2' ? 9 : 6;
      return `（当前：+${purples * per}）`;
    }
    case 'sig_kikuri_3': {
      const purples = countBackstageColorStacks(state.backstage, ['purple']);
      return `（当前：×${fmtPreviewNum(Math.pow(1.12, purples))}）`;
    }
    case 'sig_yui_1':
    case 'sig_yui_2':
    case 'sig_yui_3': {
      const consumed = getBattleWhiteConsumedCount(state);
      const units = Math.max(1, Math.ceil(consumed / 2));
      const factor = card.defId === 'sig_yui_3' ? 1.55 : card.defId === 'sig_yui_2' ? 1.4 : 1.3;
      return `（当前：×${fmtPreviewNum(Math.pow(factor, units))}）`;
    }
    case 'sig_nina_1':
    case 'sig_nina_2':
    case 'sig_nina_3': {
      const purples = countBackstageColorStacks(state.backstage, ['purple']);
      const factor = card.defId === 'sig_nina_3' ? 1.2 : card.defId === 'sig_nina_2' ? 1.16 : 1.12;
      return `（当前：×${fmtPreviewNum(Math.pow(factor, purples))}）`;
    }
    case 'sig_momoka_1':
    case 'sig_momoka_2':
    case 'sig_momoka_3': {
      const others = state.hand.filter((c) => c.uid !== card.uid).length;
      const per = card.defId === 'sig_momoka_3' ? 7 : card.defId === 'sig_momoka_2' ? 6 : 4;
      return `（当前：+${others * per}/抽${others}）`;
    }
    case 'sig_subaru_2': {
      const locked = state.members.filter((m) => !m.absent && m.locked).length;
      return `（当前：全队+${locked * 6}）`;
    }
    case 'sig_tomo_1':
    case 'sig_tomo_2':
    case 'sig_tomo_3': {
      const inHand = state.hand.some((c) => c.uid === card.uid);
      const afterDiscard = inHand ? Math.max(0, state.hand.length - 2) : Math.max(0, state.hand.length - 1);
      const missing = Math.max(0, 7 - afterDiscard);
      const per = card.defId === 'sig_tomo_3' ? 6 : card.defId === 'sig_tomo_2' ? 4 : 3;
      return `（当前：+${missing * per}）`;
    }
    default:
      return undefined;
  }
}
