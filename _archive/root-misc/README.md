# 15块组乐队

一款单机 Roguelike 卡牌构筑游戏，运行在桌面浏览器中。

> 当前阶段：M1 可玩原型。已实现跨队选人、第一幕路线图、战斗、结算、奖励、经验升级、遗物与单局存档。

## 玩法一句话

用 15 块预算从四支乐队里挑 5 人，在 6 回合内把演出得分推到目标分；一路打赢 6 层路线（含精英与 Boss），中途用金币、经验、卡牌和遗物把乐队 build 起来。

## 当前可玩内容

- 20 名角色、四支乐队，开局自由混编 5 人，实时显示预算、卡组与三维。
- 6 层路线图：普通战、精英战、Boss；战前可查看敌人机制与奖励，路线图可查看卡组。
- 战斗：抽牌 / 出牌 / 后台 / 费用支付 / 被动触发 / 敌人干扰 / 结算动画与公式。
- 胜利后三选一奖励卡、经验分配与升级；精英/Boss 掉落遗物。
- 提前达成目标按剩余回合追加金币；Boss 无提前奖励。
- 单局自动存档，刷新后可继续。

## 运行

```bash
npm install
npm run dev        # 本地开发服务器，默认 http://localhost:5173
npm run build      # 生产构建到 dist/
npm run check      # 一键体检：结构、数据、类型、测试、构建
npm run ui:check   # 浏览器交互验证（需要本机 Chrome）
npm run test       # 仅单元测试
```

首次运行 `npm run dev` 后打开终端提示的地址。游戏为纯前端静态站点，`dist/` 可直接用任意静态服务器托管。

## 操作

- 点击手牌选中；带费用的牌需要再点足够数量的其他手牌作为费用，然后点「打出卡牌」。
- 「结束回合」进入演奏结算；结算动画可跳过。
- 路线图点击节点先看战前预览，再确认开战。

## 目录

```
src/core/          随机数与通用工具
src/game/combat/   战斗引擎（无 DOM 依赖）
src/game/run/      单局流程、路线图、存档
src/game/draft/    跨队选人
src/game/data/     内容类型与校验
src/content/       卡牌、角色、敌人、遗物数据（JSON）
src/ui/            浏览器界面
tests/             单元与流程测试
tools/             check / ui-check / 预算报告
docs/              设计、路线图、任务板等文档
```

## 文档

- [项目总览](docs/PROJECT_MASTER.md)
- [游戏设计](docs/GAME_DESIGN.md)
- [第一幕内容表](docs/ACT1_CONTENT.md)
- [工程原则](docs/ENGINEERING_PRINCIPLES.md)
- [路线图](docs/ROADMAP.md)
- [任务板](docs/TASK_BOARD.md)
- [当前状态](docs/CURRENT_STATUS.md)
- [开发规则](AGENTS.md)

## 说明

玩法类型参考《杀戮尖塔》，但世界观、角色、卡牌文本、美术与数值均为原创，不使用任何受版权保护的素材。角色命名与视觉目前为占位，正式 IP 映射后置，只替换显示层，不改数值与 id。
