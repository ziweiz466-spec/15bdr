# M2 规格验收（M2.6）

日期：2026-11-14
基线：`docs/BASELINE_M1_5.md`
对照：`docs/MECHANICS_GAP_2026-11-14.md`、`docs/TASK_BOOK_M2.md`

## 结论

| 项 | 状态 | 证据 |
|---|---|---|
| M2.1 CardViewModel | 通过 | `src/game/cards/view.ts`；卡组/牌堆显示当前固定分 chip；手牌显示强化与待触发提示；`ui:check` 断言卡组实例分值 |
| M2.2 CardOps / 消耗区 | 通过（最小） | `src/game/combat/ops.ts`；`exhaust` 区域与弹层标签；障碍离开后台进弃牌堆 |
| M2.3 Modifier | 通过（基础结构） | `CardModifier` + `PendingMeta`；成长写入实例；不跨战斗残留 |
| M2.4 GameEvent | 通过 | `gameEvents` 顺序流；10 类事件；旧存档补 `gameEvents/copySeq` |
| M2.5 复制 / 目标选择 | 通过 | 复制 API 与事件；`selection.ts` 门面；`pendingQueue` 多请求按发生顺序排队，UI 依次弹出选择 |
| M2.6 验收 | 通过（带遗留） | 163 项测试；`npm run check`、`ui:check` 通过 |

## 已确认的规则

- 复制特殊牌：允许；复制品进抽牌堆；不能复制复制品（防套娃）。
- 基础回收：从弃牌堆选 1 张置入后台；弃牌堆为空或后台满时不能打出。
- 设备障碍：离开后台 -10 分并进入弃牌堆，不是永久移除。
- 卡牌展示：每张实例显示“基础 + 永久强化 + 战斗成长 + 待触发”的当前值，UI 不自行计算。

## 遗留（不阻塞当前可玩闭环）

1. 暂无明显遗留；后续新卡可直接使用 `pendingQueue` / `applySelection`。
2. M2-305 保留状态/后台支援：等卡牌设计确定后实现。
3. 卡牌“生成”尚无数据驱动入口；复制 API 已可作为生成基础。
4. `spent` 仅作旧存档兼容，新逻辑统一走 `exhaust`。

## 验证命令

```
npm run check
npm run ui:check
```
