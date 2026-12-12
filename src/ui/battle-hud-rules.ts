/**
 * 战斗 HUD 特殊事件词缀、手牌/出牌上限及后台规则常驻胶囊（从 battle-hud.ts 拆分，严守 350 行红线）
 */
import { getAffixHandLimitDelta, getSpecialBattleAffix } from '../game/battle-affixes';
import type { BattleState } from '../game/battle-types';
import { getEnemyBaseHandLimit, getEnemyMaxPlaysPerTurn } from '../game/enemy-traits';
import { getRelicHandLimitBonus } from '../game/relics';
import { getRelicTurnPlayCap } from '../game/relic-hooks-extra';
import { escapeHtml } from './tooltip';

function buildHandLimitBreakdown(state: BattleState): string {
  const parts: string[] = [];
  const enemyBase = getEnemyBaseHandLimit(state.enemy);
  if (enemyBase !== 10) parts.push(`${state.enemy.name} ${enemyBase - 10}`);
  const relicDelta = getRelicHandLimitBonus(state.relicIds);
  if (relicDelta !== 0) parts.push(`遗物 ${relicDelta > 0 ? `+${relicDelta}` : relicDelta}`);
  const affixDelta = getAffixHandLimitDelta(state.specialAffix, state.turn);
  if (affixDelta !== 0) parts.push(`特殊事件 ${affixDelta > 0 ? `+${affixDelta}` : affixDelta}`);
  const enemyDelta = state.enemyState?.handLimitDelta ?? 0;
  if (enemyDelta !== 0) parts.push(`战中修正 ${enemyDelta > 0 ? `+${enemyDelta}` : enemyDelta}`);
  const turnDelta = state.turnCounters.turnHandLimitDelta ?? 0;
  if (turnDelta !== 0) parts.push(`本回合 ${turnDelta > 0 ? `+${turnDelta}` : turnDelta}`);
  return parts.length > 0 ? `修正来源：${parts.join(' / ')}` : '当前基础手牌上限 10 张';
}

/** 渲染战斗顶栏遗物区同行的特殊挑战词缀与动态规则提示胶囊 */
export function renderStageRulePillsHtml(state: BattleState): string {
  const pills: string[] = [];

  const affix = getSpecialBattleAffix(state.specialAffix);
  if (affix) {
    let icon = '⚔';
    let label = affix.title;
    let toneCls = 'is-warn';
    if (affix.id === 'record_shop_duel') {
      icon = '💿';
      const limitActive = state.turn <= 2;
      const redTag = state.turnCounters.redPlayedThisTurn ? '首红已触发' : '首红+6待触发';
      label = limitActive
        ? `秘密擂台 · 上限${state.handLimit} · ${redTag}`
        : `秘密擂台 · 上限恢复 · ${redTag}`;
      toneCls = limitActive ? 'is-warn' : 'is-buff';
    } else if (affix.id === 'black_fest_encore') {
      icon = '🔥';
      label = `加演赌约 · 目标+20% (${state.targetScore})`;
      toneCls = 'is-danger';
    } else if (affix.id === 'street_speedrun') {
      icon = '⚡';
      label = `速通悬赏 · 限${state.turn}/${state.maxTurns}回 超时脱战`;
      toneCls = state.turn >= state.maxTurns ? 'is-danger' : 'is-warn';
    } else if (affix.id === 'livehouse_duel') {
      icon = '⚔';
      label = `踢馆赛 · 锁位 · 限${state.turn}/${state.maxTurns}回`;
      toneCls = state.turn >= state.maxTurns ? 'is-danger' : 'is-warn';
    } else if (affix.id === 'hell_audition') {
      icon = '🔥';
      label = '地狱试音 · 基本分-20 · 掉2遗物';
      toneCls = 'is-danger';
    } else if (affix.id === 'rehearsal_tryout') {
      icon = '🥁';
      label = `磨合试音 · 限${state.turn}/${state.maxTurns}回`;
      toneCls = 'is-warn';
    }
    pills.push(
      `<div class="stage-rule-pill is-affix ${toneCls}" data-testid="hud-special-affix"><span>${icon} ${escapeHtml(label)}</span><div class="relic-tip"><b>特殊挑战 · ${escapeHtml(affix.title)}</b><br/>${escapeHtml(affix.desc)}</div></div>`,
    );
  }

  if (state.handLimit !== 10 || state.specialAffix === 'record_shop_duel') {
    // 手牌上限已移至出牌区与 ▶ LIVE! 上方常驻展示（见 renderHandLimitsHtml）
  }

  const nextDrawBonus = state.battleCounters.nextTurnDrawBonus ?? 0;
  if (nextDrawBonus !== 0) {
    const sign = nextDrawBonus > 0 ? `+${nextDrawBonus}` : `${nextDrawBonus}`;
    pills.push(
      `<div class="stage-rule-pill ${nextDrawBonus < 0 ? 'is-warn' : 'is-buff'}" data-testid="hud-next-draw"><span>🃏 下回抽牌 ${sign}</span><div class="relic-tip"><b>下回合抽牌修正</b><br/>已打出卡牌效果将在下回合初使抽牌数 ${sign} 张。</div></div>`,
    );
  }

  const postGold = state.battleCounters.postBattleBonusGold ?? 0;
  if (postGold > 0) {
    pills.push(
      `<div class="stage-rule-pill is-buff" data-testid="hud-bonus-gold"><span>🍰 战后 +${postGold}金</span><div class="relic-tip"><b>本场战后额外金币</b><br/>演奏获胜后将额外获得 +${postGold} 金币（如草莓蛋糕效果）。</div></div>`,
    );
  }

  if (state.turnCursePenalty > 0) {
    pills.push(
      `<div class="stage-rule-pill is-danger" data-testid="hud-curse-penalty"><span>🔇 啸叫 -${state.turnCursePenalty}分</span><div class="relic-tip"><b>高音啸叫惩罚已锁定</b><br/>上回合末留手诅咒使本回合演奏基本分 -${state.turnCursePenalty}。</div></div>`,
    );
  }

  if (state.initialBlankPrepRule) {
    pills.push(
      `<div class="stage-rule-pill" data-testid="hud-f6-blank-prep"><span>📼 开场筹备</span><div class="relic-tip"><b>中后期场馆规则（F6+ / 第 2–3 幕）</b><br/>每场战斗开局自动向后台置入 1 张「空白筹备」，与角色被动无关。</div></div>`,
    );
  }

  return pills.join('');
}

/** 渲染出牌区与 ▶ LIVE! 上方的手牌上限与回合出牌上限胶囊 */
export function renderHandLimitsHtml(state: BattleState): string {
  const pills: string[] = [];
  const nearOrAtLimit = state.hand.length >= state.handLimit;
  const toneCls =
    state.handLimit < 10 || nearOrAtLimit ? 'is-warn' : state.handLimit > 10 ? 'is-buff' : '';
  const detail = buildHandLimitBreakdown(state);
  pills.push(
    `<div class="action-limit-pill ${toneCls}" data-testid="hud-hand-limit"><span>✋ 手牌 ${state.hand.length}/${state.handLimit}</span><div class="relic-tip"><b>当前手牌上限：${state.handLimit} 张</b><br/>${escapeHtml(detail)}</div></div>`,
  );

  const maxPlays = Math.min(getEnemyMaxPlaysPerTurn(state.enemy), getRelicTurnPlayCap(state.relicIds));
  if (Number.isFinite(maxPlays)) {
    const atCap = state.turnCounters.actualCardsPlayed >= maxPlays;
    pills.push(
      `<div class="action-limit-pill ${atCap ? 'is-danger' : 'is-warn'}" data-testid="hud-play-cap"><span>⚡ 出牌 ${state.turnCounters.actualCardsPlayed}/${maxPlays}</span><div class="relic-tip"><b>本回合出牌上限</b><br/>当前规则限制每回合最多打出 ${maxPlays} 张牌（已打出 ${state.turnCounters.actualCardsPlayed} 张）。</div></div>`,
    );
  }

  return pills.join('');
}
