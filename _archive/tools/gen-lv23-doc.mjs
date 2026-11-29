import { readFileSync, writeFileSync } from 'node:fs';

const chars = JSON.parse(readFileSync('src/content/characters.json', 'utf8'));
const cards = JSON.parse(readFileSync('src/content/cards.json', 'utf8'));
const byId = new Map(cards.map((card) => [card.id, card]));
const colorName = { red: '红', yellow: '黄', blue: '蓝', colorless: '无色' };

let md = `# 角色 LV2 / LV3 设计 V1（2026-11-14）

状态：草案，已进数据；升级时的三选一/二选一流程尚待实现。
规则：Lv2 从 3 张专属卡中选 1 张加入卡组；Lv3 从 2 个被动升级中选 1 个，替换基础被动。
专属卡不进入奖励池，不会出现在商店/奖励中。

`;

for (const char of chars) {
  if (!char.lv2Cards) continue;
  md += `## ${char.displayName}（${char.id}，${char.price} 块）\n\n`;
  md += `基础被动：${char.passive.text}\n\n### LV2 专属卡\n\n`;
  md += '| 卡牌 | 颜色 | 效果 |\n|---|---|---|\n';
  for (const id of char.lv2Cards) {
    const card = byId.get(id);
    if (!card) continue;
    md += `| ${card.name} | ${colorName[card.color] ?? card.color} | ${card.text} |\n`;
  }
  md += '\n### LV3 被动升级\n\n';
  for (const option of char.lv3Options ?? []) {
    md += `- **${option.name}**：${option.description}  \n  ${option.passive.text}\n`;
  }
  md += '\n';
}

md += `## 设计说明

- LV2 卡覆盖角色两条构筑：红卡输出、黄卡倍率、蓝卡调度；三张都能独立使用，不强制绑定队友。
- LV3 目前是通用模板：强化（首个效果数值 ×1.5）或扩展（触发时额外抽 1）。这是可玩性优先的 V1；后续可按角色改写成更独特的升级。
- 专属卡没有稀有度奖励池标记，避免污染通用奖励池。

## 待办

- 升级时弹出选择：Lv2 三选一、Lv3 二选一。
- 选择结果写入存档，并在战斗/卡组中生效。
- 13 名角色各跑 LV2/LV3 模拟，检查升级收益是否过强。
`;

writeFileSync('docs/CHARACTERS_LV23.md', md);
console.log('doc written');
