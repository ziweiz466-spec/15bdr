# 视觉与演出第一波（2026-11-17）

用户任务：m28609（视觉与演出第一波）、m28955（后台状态卡分区）。

## 已完成

- 状态卡费用：状态卡（气势、倒计时）不再作为常规弃置/回收后台费用，只消耗非状态牌。
- 后台分区：`backstage-status-zone` 固定放状态卡，`backstage-normal-zone` 只放普通牌；顶/底/随机/自选与取回只针对普通牌栈；总占用仍共享 6 格。
- 倍速统一：展示层读取 `fifteen-yuan-band.anim`，正常 1x、快速 0.55x、极速 0.25x；测试/URL instant 为 0。
- 展示节奏：120ms 进 + 360ms 停 + 180ms 出；敌人横幅 800ms；被动飘字 620ms。
- 真实被动飘字：按效果前后差值显示 `+N 分`、`+N 基础分`、`+0.2 倍率`、`抽 N`、`+N 后台` 等，不再固定“被动触发”。
- 顺位结算：1→5 角色逐个亮起，同时滚动该角色的基础分、本回合得分与倍率。
- 爆发反馈：单角色贡献 ≥ 目标 30% 时金红流光 + 暗角 + 60ms 微震；达标后进度条转金绿并显示 CLEAR!。
- Web Audio：出牌按颜色合成短音，顺位按五声音阶，敌低音，过关上行三和弦；右上角静音开关，偏好存 `fifteen-yuan-band.muted`。
- 奶龙塞牌：`addCurse` 同时推 `CARD_FORCE_MOVE`（TO_HAND），走中央展示槽。
- 状态卡材质：磨砂玻璃、发光边框；层数/倒计时变化缩放弹跳。
- 离场动效：普通牌离开后台先红/紫闪 280ms，再缩高右/上淡出；状态卡用蓝色。
- 清理废弃 `.drag-ghost` / `.scorePop`。

## 验证

- `npm run check` 通过（390 项）。
- `npm run ui:check` 通过，截图：
  - `artifacts/ui-backstage-status.png`（状态区 1 + 普通区 5）
  - `artifacts/ui-battle.png`、`ui-settlement.png`
  - `artifacts/ui-presentation-passive.png`
- 音效通过临时 Fake AudioContext 探针验证触发频率与开关状态；探针已删除。
- 尚未用真人耳朵试听音色；音量为代码内固定包络，后续可按试听再调。

## 未完成 / 下一波

- 路线图重绘、5 轮翻牌等按用户要求暂缓。
- 爆发场景的 Playwright 截图断言尚未单独加入。
- 状态文档 `CURRENT_STATUS.md` / `MAINLINE_STATUS.md` 仍保留旧版口径，待统一重写。
