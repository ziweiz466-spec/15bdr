import { createRng, hashSeed } from '../../core/rng';
import type { Color } from '../data/types';

export interface DraftTagMeta {
  dimension: Color;
  tags: [string, string, string, string];
}

/**
 * 公开盲选标签只用于展示；`dimension` 不能在 UI 中透出。
 * 键使用角色中文名，兼容“琴吹紬/琴吹䌷”两种写法。
 */
export const DRAFT_TAGS_BY_NAME: Record<string, DraftTagMeta> = {
  千早爱音: { dimension: 'yellow', tags: ['吉他', '粉发', '虚荣爱出风头', '逃跑前科'] },
  喜多郁代: { dimension: 'red', tags: ['吉他', '红发', '阳光现充', '逃跑前科'] },
  平泽唯: { dimension: 'yellow', tags: ['吉他', '棕发短发', '天然呆迷糊', '爱吃蛋糕'] },
  田井中律: { dimension: 'red', tags: ['鼓手', '浅棕露额发', '大大咧咧', '经常挨揍'] },
  长崎素世: { dimension: 'blue', tags: ['贝斯', '茶发大波浪', '表面温柔', '下跪复合'] },
  伊地知虹夏: { dimension: 'yellow', tags: ['鼓手', '金发', '元气小太阳', '大呆毛'] },
  安和昴: { dimension: 'blue', tags: ['鼓手', '黑发', '演技高超', '爱说谎话'] },
  鲁帕: { dimension: 'yellow', tags: ['贝斯', '浅褐卷发', '情绪稳定', '随身带酒'] },
  海老冢智: { dimension: 'blue', tags: ['键盘', '亚麻短发', '毒舌傲娇', '洁癖强迫症'] },
  高松灯: { dimension: 'blue', tags: ['主唱', '灰发短发', '笨拙内向', '喜欢捡石头'] },
  椎名立希: { dimension: 'red', tags: ['鼓手', '黑发', '嘴硬暴躁', '天天熬夜'] },
  山田凉: { dimension: 'blue', tags: ['贝斯', '蓝发短发', '高冷怪咖', '喜欢借钱'] },
  琴吹䌷: { dimension: 'blue', tags: ['键盘', '金发', '温柔大小姐', '天生神力'] },
  琴吹紬: { dimension: 'blue', tags: ['键盘', '金发', '温柔大小姐', '天生神力'] },
  中野梓: { dimension: 'red', tags: ['吉他', '黑发双马尾', '傲娇严谨', '戴猫耳'] },
  要乐奈: { dimension: 'red', tags: ['吉他', '白发短发', '随性自我', '爱吃甜点'] },
  秋山澪: { dimension: 'yellow', tags: ['贝斯', '黑长直', '胆小害羞', '动不动吓哭'] },
  井芹仁菜: { dimension: 'yellow', tags: ['主唱', '红褐短发', '狂躁易怒', '比中指'] },
  后藤一里: { dimension: 'red', tags: ['吉他', '粉发', '极度社恐', '纸箱藏身'] },
  河原木桃香: { dimension: 'red', tags: ['吉他', '金发', '暴躁老练', '罐装啤酒'] },
};

export function draftMetaForName(name: string): DraftTagMeta | undefined {
  return DRAFT_TAGS_BY_NAME[name];
}

export function qualityForPrice(price: number): 1 | 2 | 3 | 4 | 5 {
  return Math.max(1, Math.min(5, price)) as 1 | 2 | 3 | 4 | 5;
}

/** 同主种子 + 角色名 → 稳定的标签顺序；不消耗战斗随机流。 */
export function coverTagsFor(name: string, tags: readonly string[], masterSeed: string): [string, string] {
  const pool = [...tags];
  const rng = createRng(hashSeed(`${masterSeed}:draft-tags:${name}`));
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return [pool[0]!, pool[1]!];
}
