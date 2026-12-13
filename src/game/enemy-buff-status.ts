/**
 * 三幕 45 敌人实时 Buff / 计数状态评估主入口（P3-11b，纯逻辑，严禁依赖 DOM）
 * 第一幕在本文件评估，第二/三幕拆至 enemy-buff-status-acts.ts 以严守 350 行红线。
 */
import { cardMatchesColor } from './backstage';
import type { BattleState, CardInstance } from './battle-types';
import { evaluateAct2EnemyBuffs, evaluateAct3EnemyBuffs } from './enemy-buff-status-acts';
import { colorToZh, STAGE_FRIGHT_CARD_ID } from './enemy-traits';
import { getMemberCurrentScore } from './scoring';

export type EnemyBuffTone = 'danger' | 'warn' | 'buff' | 'info' | 'safe';

export interface EnemyLiveBuffItem {
  id: string;
  icon: string;
  label: string;
  value: string;
  tone: EnemyBuffTone;
  progress?: { current: number; max: number };
  detail?: string;
}

export interface EnemyLiveStatusSummary {
  traitActive: boolean;
  items: EnemyLiveBuffItem[];
  badge?: string;
}

function summarize(traitActive: boolean, items: EnemyLiveBuffItem[]): EnemyLiveStatusSummary {
  const first = items[0];
  return { traitActive, items, badge: first ? `${first.label} ${first.value}`.trim() : undefined };
}

function evaluateAct1EnemyBuffs(state: BattleState, activeCard?: CardInstance | null): EnemyLiveStatusSummary | null {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  const played = state.turnCounters.actualCardsPlayed;

  switch (trait) {
    case 'act1_nyanpasu':
      return state.turn === 1
        ? summarize(true, [{ id: 'nyanpasu_lock', icon: '🔒', label: '倍率锁定', value: '×1.0', tone: 'danger', detail: '第 1 回合总演奏倍率强制锁定为 ×1.0' }])
        : summarize(false, [{ id: 'nyanpasu_free', icon: '✓', label: '田园起拍', value: '已解除', tone: 'safe' }]);

    case 'act1_dingzhen': {
      const triggered = state.turnCounters.enemyYellowFeedbackTriggered;
      const hoverYellow = Boolean(activeCard && cardMatchesColor(activeCard.color, 'yellow') && !triggered);
      return summarize(!triggered, [
        { id: 'dz_yellow', icon: triggered ? '✓' : '⚠', label: '首黄僵直', value: triggered ? '已触发' : '待触发', tone: triggered ? 'safe' : hoverYellow ? 'danger' : 'warn' },
        { id: 'dz_hand', icon: '✋', label: '手牌上限', value: `${state.handLimit}张`, tone: 'info' },
      ]);
    }

    case 'act1_lanlanlu': {
      const over = Math.max(0, played - 4);
      if (over > 0) {
        return summarize(true, [{
          id: 'lll_tax', icon: '🔥', label: '连打加分', value: `目标+${over * 12}`, tone: 'danger',
          progress: { current: 4, max: 4 }, detail: `本回合第 5 张起已额外打出 ${over} 张，敌方目标分累计 +${over * 12}`,
        }]);
      }
      return summarize(played >= 4, [{
        id: 'lll_cnt', icon: played === 4 ? '⚠' : '⚡', label: played === 4 ? '下张目标+12' : '免税出牌',
        value: `${played}/4`, tone: played === 4 ? 'warn' : 'info',
        progress: { current: played, max: 4 },
      }]);
    }

    case 'act1_bolange': {
      const hitTurn = state.turn === 2 || state.turn === 4;
      const pending = state.turn < 4;
      return summarize(hitTurn, [{
        id: 'blg_turn', icon: hitTurn ? '🔊' : pending ? '⏳' : '✓',
        label: hitTurn ? `第${state.turn}回合栈顶` : pending ? '波澜啸叫' : '波澜已过',
        value: hitTurn ? '已投音频啸叫' : pending ? '第2/4回栈顶' : '安全',
        tone: hitTurn ? 'danger' : pending ? 'warn' : 'safe',
      }]);
    }

    case 'act1_maodie': {
      const scores = state.members.map((m) => (m.absent ? 0 : getMemberCurrentScore(m)));
      const maxScore = Math.max(0, ...scores);
      const cScore = scores[2] ?? 0;
      const atRisk = maxScore > 0 && cScore >= maxScore;
      return summarize(atRisk, [{
        id: 'md_center', icon: atRisk ? '⚠' : '✓', label: 'C位检定',
        value: atRisk ? '最高分减半!' : '安全', tone: atRisk ? 'danger' : 'safe',
        detail: atRisk ? `当前 3 号位(${cScore})为全队最高，演奏时分值将减半` : '当前 3 号位非全队最高，不受减半影响',
      }]);
    }

    case 'act1_teio': {
      const active = state.turn >= 3;
      return summarize(active, [{
        id: 'teio_acc', icon: active ? '🔥' : '⏳', label: active ? '帝王加速中' : '加速倒数',
        value: active ? '+100/回' : '第3回起', tone: active ? 'danger' : 'warn',
        progress: { current: Math.min(3, state.turn), max: 3 },
      }]);
    }

    case 'act1_mianjin': {
      const hasBs = state.backstage.length > 0;
      return summarize(hasBs, [{
        id: 'mj_eat', icon: hasBs ? '🍢' : '✓', label: '回末吞底牌',
        value: hasBs ? '目标+40' : '后台空', tone: hasBs ? 'warn' : 'safe',
      }]);
    }

    case 'act1_xuewang': {
      const last = state.turnCounters.lastCardColor;
      const sameHover = Boolean(
        last && activeCard && (last === activeCard.color ||
          (['red', 'blue', 'yellow'] as const).some((c) => cardMatchesColor(last, c) && cardMatchesColor(activeCard.color, c))),
      );
      if (last) {
        return summarize(sameHover, [{
          id: 'xw_color', icon: sameHover ? '🚨' : '🍦', label: '避打同色',
          value: `${colorToZh(last)}牌`, tone: sameHover ? 'danger' : 'warn',
        }]);
      }
      return summarize(false, [{ id: 'xw_idle', icon: '🍦', label: '同色连打', value: '暂无前牌', tone: 'info' }]);
    }

    case 'act1_leijun':
      return summarize(true, [{ id: 'lj_draw', icon: '📱', label: '主动抽牌', value: '随机弃1', tone: 'warn' }]);

    case 'act1_tiancan': {
      const firstDone = played > 0;
      return summarize(!firstDone, [
        { id: 'tc_first', icon: firstDone ? '✓' : '⚠', label: '首牌检定', value: firstDone ? '已通过' : '需红/蓝', tone: firstDone ? 'safe' : 'warn' },
        { id: 'tc_lock', icon: '🔒', label: '边路锁位', value: '1/5号位', tone: 'info' },
      ]);
    }

    case 'act1_sadaharu': {
      const tight = state.backstage.length >= Math.max(1, state.backstageCapacity - 1);
      const pen = Math.max(0, 18 - state.turnCounters.redCardsPlayedThisTurn * 6);
      return summarize(tight || pen > 0, [
        { id: 'sd_cap', icon: '📦', label: '后台上限', value: `${state.backstage.length}/${state.backstageCapacity}`, tone: tight ? 'danger' : 'info', progress: { current: state.backstage.length, max: state.backstageCapacity } },
        { id: 'sd_noise', icon: pen > 0 ? '🔇' : '✓', label: '噪音壁垒', value: pen > 0 ? `基本分-${pen}` : '已破除', tone: pen > 0 ? 'warn' : 'safe', detail: '演奏基本分固定 -18（每打 1 张红牌减免 6）' },
      ]);
    }

    case 'act1_viola': {
      const hasFright = state.backstage.some((c) => c.defId === STAGE_FRIGHT_CARD_ID);
      const retCnt = state.hand.filter((c) => c.retain).length;
      const items: EnemyLiveBuffItem[] = [];
      if (hasFright) {
        const redCnt = state.turnCounters.redCardsPlayedThisTurn;
        items.push({
          id: 'vi_fright', icon: '😰', label: '怯场诅咒', value: `红牌 ${Math.min(2, redCnt)}/2`,
          tone: 'danger', progress: { current: Math.min(2, redCnt), max: 2 },
        });
      }
      items.push({
        id: 'vi_ret', icon: retCnt > 0 ? '⚠' : '✓', label: '保留牌风险',
        value: retCnt > 0 ? `${retCnt}张可被弃` : '无保留牌', tone: retCnt > 0 ? 'danger' : 'safe',
      });
      return summarize(hasFright || retCnt > 0, items);
    }

    case 'act1_phrolova': {
      const odd = state.turn % 2 === 1;
      const added = es?.phrolovaTargetAdded ?? 0;
      const items: EnemyLiveBuffItem[] = [{
        id: 'ph_half', icon: '🔥', label: odd ? '奇回合惩罚' : '偶回合惩罚',
        value: odd ? '红牌能力值½' : '黄牌倍率½', tone: 'danger',
      }];
      items.push(added > 0
        ? { id: 'ph_add', icon: '📈', label: '离场加目标', value: `+${added}`, tone: 'warn' }
        : { id: 'ph_cap', icon: '📦', label: '后台上限', value: `${state.backstageCapacity}格`, tone: 'info' });
      return summarize(true, items);
    }

    case 'act1_venti': {
      const active = played >= 2;
      return summarize(active, [{
        id: 'vt_wind', icon: '🌪', label: active ? '风眼生效中' : '风眼充能',
        value: active ? '打牌吞手牌!' : `${played}/2`, tone: active ? 'danger' : 'info',
        progress: { current: Math.min(2, played), max: 2 },
        detail: '从第 3 张牌起，每打 1 张牌将随机把 1 张手牌投入后台',
      }]);
    }

    case 'act1_mambo': {
      const extra = es?.mamboPlayCount ?? 0;
      const items: EnemyLiveBuffItem[] = [{
        id: 'mb_beat', icon: extra > 0 ? '😰' : '🥁', label: extra > 0 ? '超额紧张' : '节拍阈值',
        value: extra > 0 ? `回末+${extra}紧张` : `${Math.min(4, played)}/4`,
        tone: extra > 0 ? 'danger' : played >= 4 ? 'warn' : 'info',
        progress: { current: Math.min(4, played), max: 4 },
      }];
      if (state.turn >= 4) {
        items.push({ id: 'mb_scale', icon: '🔥', label: '祭典加速', value: '目标×1.2', tone: 'danger' });
      }
      return summarize(extra > 0 || state.turn >= 4, items);
    }

    default:
      return null;
  }
}

/** 评估当前敌人的高对比度实时 Buff / 计数状态栏数据 */
export function evaluateEnemyLiveStatus(
  state: BattleState,
  activeCard?: CardInstance | null,
): EnemyLiveStatusSummary {
  return (
    evaluateAct1EnemyBuffs(state, activeCard) ??
    evaluateAct2EnemyBuffs(state, activeCard) ??
    evaluateAct3EnemyBuffs(state) ??
    { traitActive: false, items: [] }
  );
}
