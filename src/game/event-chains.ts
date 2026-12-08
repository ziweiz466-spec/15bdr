/**
 * D-025 跨层连续剧情后篇（贝斯手 / 粉丝信）与 MyGO Ring 动态分支纯逻辑
 * 从 event-interactive.ts 拆分，严守单文件 350 行红线。
 */
import { PHASE1_CARDS } from '../content/catalog';
import type { EventDef } from '../content/types';
import type { RunController } from './run-state';
import type { DynamicEventChoiceView, EventPayload } from './run-types';

export interface ChainEventHelpers {
  grantPack: (run: RunController, tier: 'common' | 'select', payload: EventPayload) => void;
  addNervous: (run: RunController, stacks: number, payload: EventPayload) => void;
}

/** 为连续剧情后篇与 MyGO 动态事件生成待选选项列表 */
export function buildDynamicEventChoices(run: RunController, def: EventDef): DynamicEventChoiceView[] | undefined {
  if (def.kind === 'chain_bassist_2') {
    const branch = String(run.state.eventFlags?.helpedBassist ?? 'ignored');
    if (branch === 'paid') {
      return [{
        id: 'bassist2_paid',
        label: '收下她的旧款效果器踏板并一起整理歌单',
        resultHint: '获得专属遗物【旧款效果器踏板】+ 免费永久移除 1 张牌',
      }];
    }
    if (branch === 'tuned') {
      return [{
        id: 'bassist2_tuned',
        label: '收下她回赠的精选巡演包与排练心得',
        resultHint: '获得 1 个精选巡演包 + 1 排练点',
      }];
    }
    return [{
      id: 'bassist2_ignored',
      label: '点点头擦肩而过',
      resultHint: '在地上捡到 +10 金币',
    }];
  }

  if (def.kind === 'chain_letter_2') {
    const hasLyrics = run.state.deck.some((c) => c.defId === 'event_faded_lyrics');
    return hasLyrics
      ? [{
          id: 'letter2_reward',
          label: '向匿名写信人亮出【老旧歌词纸】',
          resultHint: '获得专属遗物【未拆封的应援花篮】，【老旧歌词纸】升华为全息工艺(+12基础分)',
        }]
      : [{
          id: 'letter2_missed',
          label: '歌词纸早已不在卡组中，只能遗憾挥手',
          resultHint: '获得 +15 金币',
        }];
  }

  if (def.kind === 'dynamic_ring') {
    const unlocked = run.state.members.filter((m) => m.level >= 1).slice(0, 2);
    const list: DynamicEventChoiceView[] = [];
    for (const m of unlocked) {
      if (m.defId === 'member_anon') {
        list.push({
          id: 'ring_anon',
          memberDefId: m.defId,
          label: '千早爱音：“这种时候就该由我来救场！”',
          resultHint: '将 1 张初始红/蓝卡蜕变为随机爱音 LV2 专属卡',
        });
      } else if (m.defId === 'member_tomori') {
        list.push({
          id: 'ring_tomori',
          memberDefId: m.defId,
          label: '高松灯：“我、我捡到一颗很亮的石头……”',
          resultHint: '获得 1 张带「闪膜」工艺的【捡到小石头】',
        });
      } else if (m.defId === 'member_soyo') {
        list.push({
          id: 'ring_soyo',
          memberDefId: m.defId,
          label: '长崎素世：“有些多余的东西，还是趁早清理掉吧。”',
          resultHint: '免费从主牌组永久移除 1 张牌',
        });
      } else if (m.defId === 'member_taki') {
        list.push({
          id: 'ring_taki',
          memberDefId: m.defId,
          label: '椎名立希：“哈？别废话了，立刻回去加练！”',
          resultHint: '获得 +2 排练点，下场战斗开场后台 +2 层「紧张」',
        });
      } else if (m.defId === 'member_rana') {
        list.push({
          id: 'ring_rana',
          memberDefId: m.defId,
          label: '要乐奈：“抹茶芭菲，好吃。”',
          resultHint: '获得 1 张带「闪膜」工艺的【再来一杯！】+ 15 金币',
        });
      }
    }
    list.push({ id: 'ring_retreat', label: '先绕道去隔壁排练房避避风头', resultHint: '获得 +20 金币' });
    return list;
  }

  return undefined;
}

/** 结算动态分支与连续剧情后篇选项 */
export function resolveChainOrDynamicChoice(
  run: RunController,
  payload: EventPayload,
  choiceId: string,
  helpers: ChainEventHelpers,
): boolean {
  if (choiceId === 'bassist2_paid') {
    run.addRelic('relic_vintage_pedal');
    payload.addedRelicIds.push('relic_vintage_pedal');
    payload.resultLines.push('获得专属遗物【旧款效果器踏板】');
    if (run.state.deck.length > 1) payload.pendingRemoveCount = 1;
    return true;
  }
  if (choiceId === 'bassist2_tuned') {
    run.addRehearsalPoints(1);
    payload.rehearsalPointsDelta += 1;
    payload.resultLines.push('获得 +1 排练点');
    helpers.grantPack(run, 'select', payload);
    return true;
  }
  if (choiceId === 'bassist2_ignored') {
    run.addGold(10);
    payload.goldDelta += 10;
    payload.resultLines.push('获得 +10 金币');
    return true;
  }
  if (choiceId === 'letter2_reward') {
    run.addRelic('relic_fan_basket');
    payload.addedRelicIds.push('relic_fan_basket');
    payload.resultLines.push('获得专属遗物【未拆封的应援花篮】');
    const lyrics = run.state.deck.find((c) => c.defId === 'event_faded_lyrics');
    if (lyrics) {
      lyrics.craft = 'holo';
      lyrics.permBonusScore = (lyrics.permBonusScore ?? 0) + 12;
      payload.resultLines.push('【老旧歌词纸】升华为全息工艺（+12 永久基本分）');
    }
    return true;
  }
  if (choiceId === 'letter2_missed') {
    run.addGold(15);
    payload.goldDelta += 15;
    payload.resultLines.push('获得 +15 金币');
    return true;
  }
  if (choiceId === 'ring_anon') {
    const starterIdx = run.state.deck.findIndex((c) => c.defId === 'starter_full_play' || c.defId === 'starter_backstage_prep');
    const anonCards = PHASE1_CARDS.filter((c) => c.id === 'red_duo_spotlight' || c.id === 'prism_chorus_cue' || c.id === 'sig_anon_1');
    const picked = run.rng.stream('event').pick(anonCards);
    if (starterIdx >= 0) run.removeCardFromDeck(starterIdx, { triggerRelics: false });
    run.addCardToDeck(picked.id, { origin: 'event', acquiredFloor: run.state.floor });
    payload.addedCardIds.push(picked.id);
    payload.resultLines.push(`蜕变成功！获得卡牌【${picked.name}】`);
    return true;
  }
  if (choiceId === 'ring_tomori') {
    const inst = run.addCardToDeck('blue_lyrics_sticky', { origin: 'event', acquiredFloor: run.state.floor, craft: 'foil' });
    payload.addedCardIds.push(inst.defId);
    payload.resultLines.push('获得「闪膜」工艺【歌词便利贴】');
    return true;
  }
  if (choiceId === 'ring_soyo') {
    if (run.state.deck.length > 1) payload.pendingRemoveCount = 1;
    payload.resultLines.push('获得 1 次免费永久删牌');
    return true;
  }
  if (choiceId === 'ring_taki') {
    run.addRehearsalPoints(2);
    payload.rehearsalPointsDelta += 2;
    payload.resultLines.push('获得 +2 排练点');
    helpers.addNervous(run, 2, payload);
    return true;
  }
  if (choiceId === 'ring_rana') {
    const inst = run.addCardToDeck('red_duo_spotlight', { origin: 'event', acquiredFloor: run.state.floor, craft: 'foil' });
    payload.addedCardIds.push(inst.defId);
    run.addGold(15);
    payload.goldDelta += 15;
    payload.resultLines.push('获得「闪膜」工艺【双人聚光和弦】与 +15 金币');
    return true;
  }
  if (choiceId === 'ring_retreat') {
    run.addGold(20);
    payload.goldDelta += 20;
    payload.resultLines.push('绕道避让，获得 +20 金币');
    return true;
  }
  return false;
}
