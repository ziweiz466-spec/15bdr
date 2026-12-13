/**
 * 第二/三幕 30 敌人实时 Buff / 计数状态评估器（从 enemy-buff-status.ts 拆分，严守 350 行红线）
 * 纯逻辑模块，严禁依赖 DOM 或浏览器 API。
 */
import type { BattleState, CardInstance } from './battle-types';
import type { EnemyLiveBuffItem, EnemyLiveStatusSummary } from './enemy-buff-status';
import { colorToZh, MADARA_MEMBER_SCORE_CAP, MIMIC_CHEST_CARD_ID, RICKROLL_TAPE_CARD_ID, SIGNAL_CROSSTALK_CARD_ID } from './enemy-trait-types';
import { countJinkelaBackstageDerivatives } from './enemy-traits-query';
import { getMemberCurrentScore } from './scoring';

function makeSummary(traitActive: boolean, items: EnemyLiveBuffItem[]): EnemyLiveStatusSummary {
  const first = items[0];
  return { traitActive, items, badge: first ? `${first.label} ${first.value}`.trim() : undefined };
}

export function evaluateAct2EnemyBuffs(state: BattleState, activeCard?: CardInstance | null): EnemyLiveStatusSummary | null {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  const played = state.turnCounters.actualCardsPlayed;

  switch (trait) {
    case 'act2_dashima':
      return makeSummary(!es?.firstPlayedCardUid, [{
        id: 'dsm_1st', icon: '↩', label: '回手掏',
        value: es?.firstPlayedCardUid ? '首牌已标记' : '首牌末洗底', tone: es?.firstPlayedCardUid ? 'info' : 'warn',
      }]);

    case 'act2_wangjingze': {
      const items: EnemyLiveBuffItem[] = [];
      if (state.turn % 2 === 0) items.push({ id: 'wjz_ban', icon: '🚫', label: '偶数禁令', value: '禁打红牌', tone: 'danger' });
      if ((es?.currentTurnBaseMultBonus ?? 0) > 0) items.push({ id: 'wjz_buff', icon: '✨', label: '真香倍率', value: `+${Number(es!.currentTurnBaseMultBonus.toFixed(2))}`, tone: 'buff' });
      if ((es?.nextTurnBaseMultBonus ?? 0) > 0) items.push({ id: 'wjz_next', icon: '🔥', label: '下回倍率', value: `+${Number(es!.nextTurnBaseMultBonus.toFixed(2))}`, tone: 'info' });
      if (items.length === 0) items.push({ id: 'wjz_idle', icon: '🍜', label: '蓝黄蓄力', value: '下回倍率+0.15', tone: 'info' });
      return makeSummary(state.turn % 2 === 0 || (es?.currentTurnBaseMultBonus ?? 0) > 0, items);
    }

    case 'act2_zhiyin': {
      const mod = played % 2;
      return makeSummary(mod === 1, [{
        id: 'zy_swap', icon: '🏀', label: mod === 1 ? '下张C位换位' : '铁山靠计数',
        value: `${mod}/2`, tone: mod === 1 ? 'danger' : 'info', progress: { current: mod, max: 2 },
      }]);
    }

    case 'act2_jinkela': {
      const derivs = countJinkelaBackstageDerivatives(state.backstage);
      return makeSummary(derivs > 0, [{
        id: 'jkl_deriv', icon: derivs > 0 ? '🌱' : '✓', label: '双向衍生物',
        value: derivs > 0 ? `目标+${derivs * 25}/倍+${Number((derivs * 0.1).toFixed(1))}` : '后台无衍生物',
        tone: derivs > 0 ? 'warn' : 'safe',
      }]);
    }

    case 'act2_frieren': {
      const delta = es?.handLimitDelta ?? 0;
      const inHand = state.hand.some((c) => c.defId === MIMIC_CHEST_CARD_ID);
      if (delta < 0) return makeSummary(true, [{ id: 'fr_debuff', icon: '📦', label: '手牌上限', value: `${delta}`, tone: 'danger' }]);
      return makeSummary(inHand, [{ id: 'fr_chest', icon: '🎁', label: '闪耀宝箱', value: inHand ? '在手中' : '未触发', tone: inHand ? 'warn' : 'safe' }]);
    }

    case 'act2_pangmailang': {
      const moved = new Set(es?.movedMemberIdsThisTurn ?? []);
      const unmoved = state.members.filter((m) => !m.absent && !moved.has(m.defId)).length;
      return makeSummary(unmoved > 0, [{
        id: 'pml_move', icon: unmoved > 0 ? '👟' : '✓', label: '未换位惩罚',
        value: unmoved > 0 ? `${unmoved}人 (-3)` : '全员已动', tone: unmoved > 0 ? 'warn' : 'safe',
      }]);
    }

    case 'act2_happycat': {
      const even = state.turn % 2 === 0;
      return makeSummary(true, [{
        id: 'hc_mood', icon: even ? '😸' : '🙀', label: even ? '偶数激励' : '奇数阻尼',
        value: even ? '基本分 +20' : '基础倍率≤×2.0', tone: even ? 'buff' : 'danger',
      }]);
    }

    case 'act2_dazhangwei': {
      const last = state.turnCounters.lastCardColor;
      const lockedColor = last && last !== 'prism' && last !== 'white' ? last : undefined;
      const conflict = Boolean(lockedColor && activeCard && activeCard.color === lockedColor);
      return makeSummary(Boolean(lockedColor), [{
        id: 'dzw_lock', icon: conflict ? '🚨' : lockedColor ? '🌈' : '✓', label: '同色生紧张',
        value: lockedColor ? `连打${colorToZh(lockedColor)}生紧张` : '彩/白豁免',
        tone: conflict ? 'danger' : lockedColor ? 'warn' : 'info',
      }]);
    }

    case 'act2_laoba': {
      const cnt = state.drawPile.filter((c) => c.defId === SIGNAL_CROSSTALK_CARD_ID).length;
      const odd = state.turn % 2 === 1;
      return makeSummary(cnt > 0 || odd, [{
        id: 'lb_xtalk', icon: '🍔', label: odd ? '奇回串扰' : '下奇洗串扰',
        value: `库余 ${cnt} 张`, tone: cnt > 0 ? 'danger' : 'warn',
      }]);
    }

    case 'act2_tiger': {
      const parried = Boolean(es?.tigerParriedThisTurn);
      return makeSummary(!parried, [{
        id: 'tg_parry', icon: parried ? '✓' : '🛡', label: '铜头铁臂',
        value: parried ? '已破防' : '首红弹反!', tone: parried ? 'safe' : 'danger',
      }]);
    }

    case 'act2_huaqiang': {
      const lockedCnt = es?.huaqiangPermLockedIds.length ?? 0;
      const items: EnemyLiveBuffItem[] = [{ id: 'hq_check', icon: '🍉', label: '单回底线', value: '≥180分', tone: 'warn' }];
      if (lockedCnt > 0) items.push({ id: 'hq_lock', icon: '🔒', label: '永久锁位', value: `${lockedCnt}人`, tone: 'danger' });
      return makeSummary(lockedCnt > 0, items);
    }

    case 'act2_zhuge': {
      const odd = state.turn % 2 === 1;
      return makeSummary(true, [{ id: 'zg_disc', icon: '📢', label: '回末弃牌', value: odd ? '需高稀牌' : '需普通牌', tone: 'warn' }]);
    }

    case 'act2_furina': {
      const ban = es?.furinaBannedColor ? `禁${colorToZh(es.furinaBannedColor)}牌` : '审判定色';
      const side = state.turn % 2 === 1 ? '仅前3人' : '仅后3人';
      return makeSummary(true, [
        { id: 'fu_ban', icon: '🚫', label: '众水审判', value: ban, tone: 'danger' },
        { id: 'fu_side', icon: '⚖', label: '荒芒计分', value: side, tone: 'warn' },
      ]);
    }

    case 'act2_aventurine': {
      const active = played >= 2;
      return makeSummary(active, [
        { id: 'av_disc', icon: '🎲', label: active ? '打牌随机弃1' : '安全出牌', value: active ? '生效中!' : `${played}/2`, tone: active ? 'danger' : 'info', progress: { current: Math.min(2, played), max: 2 } },
        { id: 'av_gold', icon: '💰', label: '底注全押', value: '≥350:+15金/-10金', tone: 'buff' },
      ]);
    }

    case 'act2_robin': {
      const empty = Math.max(0, state.backstageCapacity - state.backstage.length);
      return makeSummary(empty > 0, [
        { id: 'rb_empty', icon: empty > 0 ? '⚠' : '✓', label: '后台空槽', value: empty > 0 ? `目标+${empty * 80}` : '已满安全', tone: empty > 0 ? 'danger' : 'safe' },
        { id: 'rb_mult', icon: '🎵', label: '非彩绿倍率', value: '-30%', tone: 'info' },
      ]);
    }

    default:
      return null;
  }
}

export function evaluateAct3EnemyBuffs(state: BattleState): EnemyLiveStatusSummary | null {
  const trait = state.enemy.traitId;
  const es = state.enemyState;
  const played = state.turnCounters.actualCardsPlayed;

  switch (trait) {
    case 'act3_coffin': {
      const rem = Math.max(0, state.maxTurns - state.turn + 1);
      return makeSummary(true, [{
        id: 'cf_turn', icon: '⚰', label: '绝命倒计时', value: `剩${rem}回`, tone: 'danger',
        progress: { current: state.turn, max: state.maxTurns },
        detail: '第 3 回合末未达标时，将扣除 1 点体力并延长 1 回合',
      }]);
    }

    case 'act3_rickroll': {
      if (es?.noExtraDrawThisTurn) {
        return makeSummary(true, [{ id: 'rr_ban', icon: '🚫', label: '诈骗生效', value: '禁额外抽牌', tone: 'danger' }]);
      }
      const tapes = state.drawPile.filter((c) => c.defId === RICKROLL_TAPE_CARD_ID).length;
      return makeSummary(tapes > 0, [{ id: 'rr_tape', icon: '📼', label: '牌库诈骗带', value: `余 ${tapes} 张`, tone: tapes > 0 ? 'warn' : 'safe' }]);
    }

    case 'act3_gojo': {
      const active = played < 1;
      return makeSummary(active, [{
        id: 'gj_inf', icon: active ? '🌀' : '✓', label: active ? '无下限归0' : '无下限已破',
        value: `${Math.min(1, played)}/1`, tone: active ? 'danger' : 'safe', progress: { current: Math.min(1, played), max: 1 },
        detail: '每回合第 1 张打出的牌所有数值与效果归 0，且不可触发【安可】或【连击】',
      }]);
    }

    case 'act3_kafka': {
      const forcedCard = es?.kafkaForcedUid ? state.hand.find((c) => c.uid === es.kafkaForcedUid) : undefined;
      return makeSummary(Boolean(forcedCard), [{
        id: 'kf_cmd', icon: forcedCard ? '👁' : '✓', label: forcedCard ? '言灵优先打' : '言灵状态',
        value: forcedCard ? `《${forcedCard.name}》` : '已解除', tone: forcedCard ? 'danger' : 'safe',
      }]);
    }

    case 'act3_dio': {
      const stopped = state.turn === 2 || state.turn === 4;
      return makeSummary(stopped, [{
        id: 'dio_ts', icon: stopped ? '⏱' : '⏳', label: stopped ? '砸瓦鲁多' : '下次时停',
        value: stopped ? '后台失效!' : state.turn < 2 ? '第2回合' : state.turn < 4 ? '第4回合' : '已结束',
        tone: stopped ? 'danger' : state.turn < 4 ? 'warn' : 'safe',
      }]);
    }

    case 'act3_kanna': {
      const targets = Math.min(2, state.backstage.filter((c) => c.color === 'white' || c.color === 'green').length);
      return makeSummary(targets > 0, [{
        id: 'kn_eat', icon: targets > 0 ? '🐉' : '✓', label: '回末吞绿/白',
        value: targets > 0 ? `目标+${targets * 150}` : '无绿/白牌', tone: targets > 0 ? 'danger' : 'safe',
      }]);
    }

    case 'act3_okabe':
      return makeSummary(state.turn === 3, [{
        id: 'ok_wl', icon: '🧪', label: '世界线变动',
        value: state.turn < 3 ? '第3回全洗' : state.turn === 3 ? '已重洗!' : '已度过',
        tone: state.turn === 3 ? 'danger' : state.turn < 3 ? 'warn' : 'safe',
      }]);

    case 'act3_madara': {
      const over = state.members.filter((m) => !m.absent && getMemberCurrentScore(m) > MADARA_MEMBER_SCORE_CAP).length;
      return makeSummary(over > 0, [{
        id: 'mdr_cap', icon: over > 0 ? '🔥' : '🛡', label: '单核限伤',
        value: over > 0 ? `${over}人超90!` : '单人上限90', tone: over > 0 ? 'danger' : 'warn',
        detail: '单名角色演奏有效能力值上限 90，每次触发截断目标分 +150',
      }]);
    }

    case 'act3_treesentinel':
      return state.turn === 1
        ? makeSummary(true, [{ id: 'ts_t1', icon: '🐴', label: '首回门槛', value: `≥${Math.ceil(state.targetScore * 0.15)}`, tone: 'danger', detail: '首回合不足 15% 时目标分 +450 并往栈顶投入「音频啸叫」' }])
        : makeSummary(false, [{ id: 'ts_ok', icon: '✓', label: '劝退检定', value: '已度过', tone: 'safe' }]);

    case 'act3_wukong':
      return makeSummary(state.turn >= 2, [{
        id: 'wk_copy', icon: '🐒', label: '六根未净',
        value: state.turn >= 2 ? '复制最高+锁2' : '第2回生效', tone: state.turn >= 2 ? 'danger' : 'warn',
      }]);

    case 'act3_bainan': {
      const scores = state.members.filter((m) => !m.absent).map((m) => getMemberCurrentScore(m));
      const low = scores.filter((s) => s < 12).length;
      const high = scores.filter((s) => s >= 30).length;
      const atRisk = low > 0 || high < 2;
      return makeSummary(atRisk, [{
        id: 'bn_low', icon: atRisk ? '⚡' : '✓', label: '磁场检定',
        value: low > 0 ? `${low}人<12分!` : high < 2 ? `≥30仅${high}/2` : '双核达标',
        tone: atRisk ? 'danger' : 'safe',
      }]);
    }

    case 'act3_malenia':
      return makeSummary(played >= 5, [{
        id: 'ml_cnt', icon: played >= 7 ? '🚨' : played >= 5 ? '🗡' : '⚔',
        label: played >= 7 ? '水鸟+啸叫' : played >= 5 ? '水鸟破音' : '水鸟阈值',
        value: `${played}/5`, tone: played >= 5 ? 'danger' : 'warn', progress: { current: Math.min(5, played), max: 5 },
      }]);

    case 'act3_miku': {
      const cnt = state.turnCounters.cardsPlayed;
      const locked = cnt < 5;
      return makeSummary(locked, [{
        id: 'mk_wall', icon: locked ? '🎤' : '✓', label: locked ? '歌姬墙(封×3)' : '倍率已解封',
        value: `${Math.min(5, cnt)}/5`, tone: locked ? 'danger' : 'safe', progress: { current: Math.min(5, cnt), max: 5 },
      }]);
    }

    case 'act3_aha':
      if (es?.ahaDoubleColor && es?.ahaZeroColor) {
        const dblZh = colorToZh(es.ahaDoubleColor);
        const zeroZh = colorToZh(es.ahaZeroColor);
        return makeSummary(true, [
          {
            id: 'aha_dbl', icon: '✨', label: '欢愉翻倍', value: `${dblZh} 分/倍×2`, tone: 'buff',
            detail: `本回合【${dblZh}】牌提供的能力值、基本分与倍率 ×2（不影响抽牌数、生成数与代价）`,
          },
          {
            id: 'aha_zero', icon: '🚫', label: '欢愉归零', value: `${zeroZh} 分/倍×0`, tone: 'danger',
            detail: `本回合【${zeroZh}】牌提供的能力值、基本分与倍率归 0（不影响抽牌数、生成数与代价）`,
          },
        ]);
      }
      return makeSummary(false, []);

    case 'act3_flandre': {
      const left = Math.max(0, 4 - (es?.flandreShieldsBroken ?? 0));
      const cap = es?.flandreShieldCap ?? Math.max(1, Math.ceil(state.targetScore / 4));
      return makeSummary(left > 0, [
        { id: 'fl_sh', icon: '🛡', label: '四重护盾', value: `${left}/4`, tone: left > 0 ? 'danger' : 'safe', progress: { current: left, max: 4 } },
        { id: 'fl_cap', icon: '⛔', label: '单回上限', value: `${cap}`, tone: 'warn' },
      ]);
    }

    default:
      return null;
  }
}
