/**
 * V2 角色名单元数据（选人阶段）。
 *
 * 这里只放选人可公开的信息：价格、主色、关键词、乐队、解锁条件。
 * 具体卡牌、被动与数值在战斗内容层，不进入盲选候选。
 */

export type V2Band = 'mygo' | 'gbc' | 'bocchi' | 'keion' | 'unlock';
export type V2Color = 'red' | 'yellow' | 'blue';

export interface V2RosterEntry {
  id: string;
  band: V2Band;
  name: string;
  price: 1 | 2 | 3 | 4 | 5;
  /** 主维度：红=基础分，黄=倍率，蓝=调度。 */
  color: 'red' | 'yellow' | 'blue';
  keywords: string[];
  /** 击败哪个 Boss 后解锁；初始池角色不填。 */
  unlock?: string;
  /** V3 复用同一张翻牌时的真实基础分（缺省按 7+价格）。 */
  baseScore?: number;
  /** V3 复用同一张翻牌时的 LV1 被动文案。 */
  passiveText?: string;
  /** V3 复用同一张翻牌时的定位行。 */
  roleText?: string;
  /** V3 品质色档位，按价格 1-5 映射；V2 不填。 */
  quality?: 1 | 2 | 3 | 4 | 5;
  /** V3 盲盒正面公开的 2 个标签；V2 不填。 */
  coverTags?: [string, string];
  /** V3 不公开红/黄/蓝倾向。 */
  hideColor?: boolean;
}

export const V2_BAND_NAMES: Record<V2Band, string> = {
  mygo: 'MyGO!!!!!',
  gbc: 'GBC',
  bocchi: '孤独摇滚',
  keion: '轻音少女',
  unlock: 'Boss 解锁',
};

export const V2_ROSTER: V2RosterEntry[] = [
  // MyGO!!!!!
  { id: 'v2-tomori', band: 'mygo', name: '高松灯', price: 3, color: 'blue', keywords: ['主唱', '鹅卵石', '弃牌'] },
  { id: 'v2-anon', band: 'mygo', name: '千早爱音', price: 1, color: 'yellow', keywords: ['吉他', '3号位', '邻座'] },
  { id: 'v2-rana', band: 'mygo', name: '要乐奈', price: 4, color: 'red', keywords: ['吉他', '顶牌', '免费打出'] },
  { id: 'v2-soyo', band: 'mygo', name: '长崎素世', price: 2, color: 'blue', keywords: ['贝斯', '埋底', '抽牌'] },
  { id: 'v2-taki', band: 'mygo', name: '椎名立希', price: 3, color: 'red', keywords: ['鼓', '第三张', '连击'] },
  // GBC
  { id: 'v2-momoka', band: 'gbc', name: '河原木桃香', price: 5, color: 'red', keywords: ['吉他', '后台成长', '取回'] },
  { id: 'v2-nina', band: 'gbc', name: '井芹仁菜', price: 4, color: 'yellow', keywords: ['主唱', '消耗', '空后台'] },
  { id: 'v2-subaru', band: 'gbc', name: '安和昴', price: 2, color: 'blue', keywords: ['鼓', '复制', '换色'] },
  { id: 'v2-rupa', band: 'gbc', name: '鲁帕', price: 2, color: 'yellow', keywords: ['贝斯', '弃置', '消耗'] },
  { id: 'v2-tomo', band: 'gbc', name: '海老冢智', price: 2, color: 'blue', keywords: ['键盘', '弃牌库顶', '过牌'] },
  // 孤独摇滚
  { id: 'v2-bocchi', band: 'bocchi', name: '后藤一里', price: 5, color: 'red', keywords: ['吉他', '气势', '独奏态'] },
  { id: 'v2-nijika', band: 'bocchi', name: '伊地知虹夏', price: 2, color: 'yellow', keywords: ['鼓', '低手牌', '邻座'] },
  { id: 'v2-ryo', band: 'bocchi', name: '山田凉', price: 3, color: 'blue', keywords: ['贝斯', '降分', '最高基础分'] },
  { id: 'v2-kita', band: 'bocchi', name: '喜多郁代', price: 1, color: 'red', keywords: ['吉他', '非红牌', '多色'] },
  // 轻音少女
  { id: 'v2-yui', band: 'keion', name: '平泽唯', price: 1, color: 'yellow', keywords: ['吉他', '全色', '三色'] },
  { id: 'v2-ritsu', band: 'keion', name: '田井中律', price: 1, color: 'red', keywords: ['鼓', '1号位', '红牌'] },
  { id: 'v2-mugi', band: 'keion', name: '琴吹䌷', price: 3, color: 'blue', keywords: ['键盘', '茶点', '后台'] },
  { id: 'v2-azusa', band: 'keion', name: '中野梓', price: 3, color: 'red', keywords: ['吉他', '连红', '红牌成长'] },
  { id: 'v2-mio', band: 'keion', name: '秋山澪', price: 4, color: 'yellow', keywords: ['贝斯', '后台厚度', '独立倍率'] },
  // Boss 解锁
  { id: 'v2-phrolova', band: 'unlock', name: '弗洛洛', price: 4, color: 'blue', keywords: ['后台', '三色', '谢幕'], unlock: '第一幕 Boss「彼岸序曲·残星指挥」' },
  { id: 'v2-venti', band: 'unlock', name: '温迪', price: 3, color: 'blue', keywords: ['扩散', '蓝红', '蓝黄'], unlock: '第一幕 Boss「天使的馈赠·狂风骤起」' },
  { id: 'v2-teio', band: 'unlock', name: '东海帝王', price: 3, color: 'red', keywords: ['领跑', '第三张', '红牌'], unlock: '第一幕 Boss「特雷森感谢祭·绝对领跑」' },
  { id: 'v2-sakiko', band: 'unlock', name: '丰川祥子', price: 5, color: 'yellow', keywords: ['Oblivionis', '归零', '5号位'], unlock: '第三幕 Boss「神明的剧本」' },
  { id: 'v2-uika', band: 'unlock', name: '三角初华', price: 4, color: 'red', keywords: ['Doloris', '吸取', '左邻'], unlock: '第三幕 Boss「悲恸的独唱」' },
  { id: 'v2-mutsumi', band: 'unlock', name: '若叶睦', price: 3, color: 'blue', keywords: ['Mortis', '零分牌', '暂离'], unlock: '第二幕 Boss「傀儡的独角戏」' },
  { id: 'v2-umiri', band: 'unlock', name: '八幡海铃', price: 2, color: 'blue', keywords: ['Timoris', '负分', '账单'], unlock: '第二幕 Boss「冷酷的雇佣账单」' },
  { id: 'v2-nyamu', band: 'unlock', name: '祐天寺若麦', price: 1, color: 'yellow', keywords: ['Amoris', '离台', '倍率'], unlock: '第二幕 Boss「假面崩坏之夜」' },
];

export function rosterById(id: string): V2RosterEntry | undefined {
  return V2_ROSTER.find((entry) => entry.id === id);
}
