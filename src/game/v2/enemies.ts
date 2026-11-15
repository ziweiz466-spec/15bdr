/** V2 第一幕敌人池：目标分与一句话干扰。正式机制后续接入。 */
export type V2EnemyKind = 'warmup' | 'battle' | 'elite' | 'boss';

export interface V2Enemy {
  id: string;
  name: string;
  kind: V2EnemyKind;
  target: number;
  text: string;
}

export const V2_ACT1_ENEMIES: V2Enemy[] = [
  { id: 'v2-e-empty', name: '空旷练习室', kind: 'warmup', target: 380, text: '无干扰，纯得分挑战。' },
  { id: 'v2-e-capybara', name: '卡皮巴拉', kind: 'battle', target: 430, text: '慢半拍：本场第 1 回合不计分。' },
  { id: 'v2-e-milk', name: '奶龙', kind: 'battle', target: 450, text: '每回合结束时若未出牌，损失 10 分。' },
  { id: 'v2-e-spring', name: '听泉赏宝', kind: 'battle', target: 460, text: '每回合首张蓝牌费用 +1 分。' },
  { id: 'v2-e-ding', name: '丁真', kind: 'battle', target: 480, text: '每回合少抽 1 张牌。' },
  { id: 'v2-e-mambo', name: '曼波', kind: 'battle', target: 490, text: '第 2 回合结束时弃置 1 张手牌。' },
  { id: 'v2-e-thursday', name: '疯狂星期四', kind: 'battle', target: 500, text: '本次演奏的固定分 -10。' },
  { id: 'v2-e-maodie', name: '圆头耄耋', kind: 'elite', target: 540, text: '每回合首张牌颜色必须与上一回合不同。' },
  { id: 'v2-e-tiger', name: '虎先锋', kind: 'elite', target: 550, text: '后台上限降为 4 张。' },
  { id: 'v2-e-usagi', name: '乌萨奇', kind: 'elite', target: 560, text: '每回合结束时手牌多于 5 张则扣 5 分。' },
  { id: 'v2-e-wendy', name: '温迪', kind: 'boss', target: 600, text: '每回合风场改变主色，异色牌固定分 -6。' },
  { id: 'v2-e-teio', name: '东海帝王', kind: 'boss', target: 620, text: '第 3、6 回合结算分减半。' },
  { id: 'v2-e-fururu', name: '弗洛洛', kind: 'boss', target: 640, text: '每回合首张后台牌无效。' },
];

export function enemiesByKind(kind: V2EnemyKind): V2Enemy[] {
  return V2_ACT1_ENEMIES.filter((enemy) => enemy.kind === kind);
}


