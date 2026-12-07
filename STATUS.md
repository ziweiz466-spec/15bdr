# 项目进度与路线图 — STATUS

> 更新时间：2026-12-07
> 当前阶段：**Phase 3.1（V5.0 第一幕试玩体验整改 `P3-8a`~`P3-8e` 已全数收口 → 下一步：热梗内容扩充派单 `D-4.5` / `P3-9` → 多乐队与第 2–4 幕 `D-5`）**

## 当前冲刺（Current Sprint）

- [x] **P0-1**：归档旧代码与混乱文档至 `_archive/`，建立极简协作文档（`AGENTS.md` / `STATUS.md` / `DECISION_LOG.md` / `IDEAS.md`）。
- [x] **P0-2**：开启新会话，与用户对齐并定稿 `GAME_SPEC.md`（三幕结构、小丑牌式计分、角色区交互、后台区规则）。
- [x] **P0-3**：搭建 V4 工程骨架与 `npm run check`（含单文件 350 行红线、TS 检查、Vitest、Vite 构建）。
- [x] **P1-1**：拍板后台满 6 格溢出规则（方案 B：顶出另一端），并实现 V4 战斗核心引擎（6 回合演出流、角色区站位与个人倍率、后台 6 格 LIFO 堆栈与状态牌、小丑牌计分公式）及单元测试。
- [x] **P1-2**：编写 Phase 1 数据表（MyGO!!!!! 5 人、9 张通用初始卡组 + 5 人初始卡 + 21 张精选通用卡 + 2 张状态牌 + 3 个代表性敌人），扩展引擎支持新机制（后台演出/支援、角色 LV1/LV3 被动、敌人特质、可试探隐藏机制、10 张手牌上限）并完成数据校验与对局联调测试。
- [x] **P1-3**：搭建 Phase 1 战斗 UI 与交互手感（5 人站位拖拽/点击换位、后台 6 格双端堆栈与满格顶出预览、卡牌拖拽/点击出牌与分步选牌、前置代价校验、动态卡面与条件亮边、词条/共鸣悬浮窗、小丑牌式跳字计分动画 + WebAudio 合成音效 + `1x/2x/极速` 倍速开关、`?dev=1` 开发者调试模式）。
- [x] **P1-3a**：交互提示与特质显示 Bug 修复（1.「即兴编排」投入气势满格顶出警告及选牌提示；2.「星探」拖拽悬停禁指提示；3.「暗箱评审团」额外 cost 与容量动态卡面直显）。
- [x] **P1-3b**：卡面可读性与颜色辨识度升级（1. 动态数值绿升红降、去括号来源改悬停提示，cost 同理；2. 条件亮边改为对角流光；3. 手牌与后台区改卡底主色调）。
- [x] **D-1**：Phase 2 核心规则拍板与 `P2-1` 微任务拆解（已完成回传并同步至 `DECISION_LOG.md` / `STATUS.md`）。
- [x] **P2-1a**：全局 `RunState` 状态机与房间级自动存档/SL（含主界面【继续演出】入口、防坏档备份恢复及 Phase 1 独立沙盒入口）。
- [x] **P2-1b**：三幕通用 5×10 随机拓扑地图引擎 + 第一幕地图视图（3 起点、防交叉、4 锚点、巡演头牌、`ActMapConfig`、顶部 Boss 公示）。
- [x] **P2-1c**：极简出发页（MyGO 5 人 + AI 经纪人占位 + 站位预调）+ 局内持久顶部 HUD（金币/排练点/层数/遗物/查看卡组弹窗）。
- [x] **P2-1d**：战后奖励结算流（剩余回合 15 金币/回合折算、左 2 通用 + 右 1 LV2+ 专属三选一、落盘自动存档）。
- [x] **P2-1e**：遗物钩子引擎 + 第一幕 ~10 件遗物 + 第 6 层赞助宝箱 + 9 色枚举与新「紧张」（紫/基础分 `-6`/自动 `-1`）对齐。
- [x] **P2-1f**：排练室（`+2` 排练点分配含 LV1/2/3 解锁 vs 永久删牌）与乐器行商店（买牌/买遗物/递增价删牌）。
- [x] **P2-1g**：`?` 突发事件动态保底池（`85/10/3/2`）+ 第一幕 7 个事件库与选择弹窗。
- [x] **P2-1h**：局末战绩结算页 + 第一幕全闭环联调与中途刷新 SL 回归自测。
- [x] **D-2B**：同步《V4.5 核心规则与卡牌设计宪法》与 MyGO 立即计算版至 `GAME_SPEC.md` / `DECISION_LOG.md`，明确“先落盘 V4.5 规则、再统一打磨 UI/UX 与音游视听”的 Phase 2.5 推进序列。
- [x] **P2-2a**：**V4.5 核心战斗引擎升级** — 废除个人倍率计数改为角色能力值立即计算（先加再乘）、后台 6 格改为默认硬上限不挤出（仅特化动词支持溢出）、新增「锁位」机制与 `后台演出` 词条校验、清理废弃的 `hidden-mechanics.ts` 可试探隐藏逻辑，并更新单元测试至 `npm run check` 全绿（65/65）。
- [x] **D-2C**：完成《V4.5 第一幕卡池翻新（20 通用）、MyGO 30 张专属卡、第一幕 10 件遗物与目标分基线》定稿并落盘至 `GAME_SPEC.md` / `DECISION_LOG.md`，将 `P2-2b` 拆分为 3 个可控微任务。
- [x] **P2-2b-1**：**V4.5 通用卡池、新遗物、敌人基线与底层引擎钩子** — 拆分 `card-effects.ts`（→ `card-costs.ts`）与 `card-preview.ts`（→ `perform-preview.ts`），扩展 `CardRarity('token')` / `RelicRarity('uncommon')` 及 `onDiscarded` / `destroyOnLeaveBackstage` / 溢出开关 / 超频功放 / 紫牌解放等钩子；替换新版 9 张初始卡组 + 3 张衍生卡 + 20 张第一幕通用卡 + 10 件第一幕遗物 + 敌人目标分基线，并适配商店/宝箱/事件与多张弃牌交互，`npm run check` 全绿（60/60）。
- [x] **P2-2b-2**：**MyGO!!!!! 5 人终版换装与 30 张专属卡落盘** — 更新 `members.json` 终版被动（总费 15 / 基础分 43）、对接 `run-state.ts` / `rehearsal.ts` / `catalog.ts` LV1 加 ×2 初始卡；实装 MyGO 5 人新版初始卡 + 30 张 LV2/LV3 专属卡（共 64 张卡定义），拆出 `perform-members.ts` / `card-effects-extra.ts` / `battle-play.ts` 实现站位规则改写快照（双 C 位 / 爱音合体 / Anon Tokyo）、后台计数触发（红茶蓄力 / 粉红电吉他 / 一辈子的宝物）、消耗堆计数、免费打牌库顶与创可贴交互选牌，`npm run check` 全绿（66/66）。
- [x] **P2-2b-3**：**V4.5 全链路测试重整与浏览器自动化回归** — 清除全部测试中的 V4.0 旧 Mock/遗物 ID，补齐 64 张卡（20 通用 + 30 专属 + 9 初始 + 3 衍生 + 2 状态）/10 件遗物/5 人 LV1–LV3 成长与战后 2+1 严格隔离测试并升级第一幕闭环真打出牌联调，通过 Playwright 浏览器端沙盒战斗、交互选牌、1–10 层全房间闭环与刷新 SL 无报错回归，`npm run check` 全绿（68/68，73 文件均 ≤350 行）。
- [x] **U-0**：**UI/UX 新宪法定调与高保真融合原型验收** — 锁定“亮底潮酷杂志 × 绝区零控件 × 卡夹挂袋后台 × 拱形专辑角色卡”方案，完成 `prototypes/sample-c1.html` 交互原型试看与定稿。
- [x] **P2-3a**：**战斗 UI 信息架构重构与去文字化落地** — 杀戮尖塔式顶栏（含局内随时看地图弹窗）与设置弹窗（倍速/音效/沙盒切敌切牌组）、纯图标遗物栏、TCG 拱形专辑角色卡（拨片费用/星标/气泡技能弹窗/悬浮换位箭头）、极简 5 要素扇形手牌、黑塑卡夹挂袋后台（栈顶突出+侧耳标+悬停联动提示）、统一大数字/科学计数法模块与分步选牌横幅，亮底潮酷杂志风 100vh 无滚动适配，通过 `npm run check`（69/69）与 Playwright 双分辨率回归。
- [x] **P2-3a-fix**：**P2-3a 试玩反馈热修（P0 体验与交互补齐）** — ① 修复设置弹窗白底白字不可辨（CSS 变量作用域提升至 `:root`）；② 修复画面横向压缩（移除 `styles.css` 旧 `.battle-shell` `max-width`/双层内边距并优化侧栏 `clamp` 配比）；③ 补装原型目标选择二次贝塞尔瞄准曲线（支持拖拽与点击选人双模式）；④ 角色技能气泡仅展示当前等级生效文案。
- [x] **P2-3a-sts**：**类杀戮尖塔零遮挡出牌与原地选牌 UX 升级** — ① 指向牌拖拽取消 `drag-ghost` 跟随，改为卡牌原地上浮 + 仅二次贝塞尔曲线箭头瞄准；② 全面支持**右键取消**（取消选牌/拖拽瞄准/换位拖拽与选位/原地选牌/技能气泡）并放大醒目取消按钮；③ 抽离 `in-place-choice.ts`，取消前置弃牌与战斗内手牌/后台 `pendingChoice` 次级模态弹窗，改为直接在手牌区与后台挂袋内高亮/点选确认；④ 通过 `npm run check`（70/70，79 文件均 ≤350 行）与试玩沙盒/局内双模式 Playwright 交互回归。
- [x] **P2-3b**：**卡牌动效引擎与四维反馈层（Game Feel）** — 抽/弃/消耗牌飞行轨迹、炉石式居中打牌悬停、后台插入/抽出/离场动画、角色与算分板 rAF 数字滚动、目标进度条白条预增+渐进填充，以及手牌（多层扫光+星芒）/遗物（就绪/已耗/触发跳动）/角色（就绪流光+加减跳字）/敌人（特质激活光环+干扰震动）四维可触发流光与生效动效，通过 `npm run check`（71/71，83 文件均 ≤350 行）与双模式 Playwright 回归。
- [x] **P2-3c**：**音游化 Live 视听演出整合** — 新增纯逻辑层 `live-rhythm.ts`、6 轨同步 WebAudio 摇滚合奏合成器 `live-audio.ts`（底鼓伴奏 + 贝斯/鼓组/主唱/节奏吉他/主音吉他按 1→5 号位及三档能力值编曲密度实时切入 + 后台高潮和声轨 + 敌方干扰刮碟）与音游视觉层 `live-fx.ts`/`live-fx.css`（打牌音游判定光环与字标、演奏期 6 轨 Live EQ 波形条、角色聚光律动、终局判定印章 `GOOD`/`GREAT`/`PERFECT!`/`ALL PERFECT!!`），通过 `npm run check`（72/72，88 文件均 ≤350 行）与双模式 Playwright 回归。
- [x] **P2-3d**：**全局卡牌实例（`CardInstance`）与多场景通用卡面组件统一（P1）** — ① 抽离 `card-renderer.ts` / `card-renderer.css` 统一 5 要素卡面渲染与词条 Tooltip，覆盖手牌、卡组查看、抽/弃/消耗堆、检视牌堆顶、排练室/商店/事件删牌、乐器行货架、战后三选一与 LV2 专属三选一；② 新增 `run-migration.ts`，将 `RunState.deckCardIds` 升级为带确定性 `uid`、来源 `origin` 与跨战持久字段（`permRetain`/`permBonusScore`/`craft`）的 `RunCardInstance[]`（`schemaVersion: 2`），支持 v1 旧存档无损迁移并注入 `BattleSession`，通过 `npm run check`（74/74，91 文件均 ≤350 行）与 Playwright 浏览器回归。
- [x] **P2-4**：**详细战绩历程日志 & AI 批量模拟数值校准** — 新增 `run-history.ts` 逐层记录全部节点/事件抉择/战斗得分与回合/金币/排练点/遗物/卡组/升级全量明细（支持 SL 同步与旧存档无损迁移）；升级 `summary.ts` / `summary-view.ts` / `summary.css` 展示可筛选巡演历程时间线与一键复制纯文本战绩；抽离 `battle-scaling.ts` 并构建 V4.5 启发式 AI 代理（`ai-battle-bot.ts`）与全闭环千局模拟工具（`act1-sim.ts` / `act1-sim-policy.ts` / `npm run sim:act1`）；通过 1000 局（3 类玩家画像）模拟发现并修复第 4–5 层 LV0 期精英/困难战断崖，实现平滑爬坡校准（`balanced` 51.0% 通关率、F4–F10 四类死因均匀分布、遗物与专属卡梯度健康），通过 `npm run check`（78/78，97 文件均 ≤350 行）与 Playwright 结算页回归。
- [x] **P2-5a（V4.5 Live 视听 2.0・微任务 A）**：**演出状态机重排与齐奏/Solo 漏斗曲线** — 初版 5 阶段齐奏方案（已由 P2-5a-v2 按试玩反馈迭代升级）。
- [x] **P2-5a-v2（V4.5 Live 视听 2.1・微任务 1）**：**演出节奏重排、角色发炮受击与 4 级爽感视效** — 恢复「起拍聚光 → 依次有分角色(→base) → 倍率轰炸(→mult) → 巨型光柱落地斩杀(→进度条) → 并行恢复」顺序；抽离 `perform-juice-fx.ts` / `perform-juice.css`，实装三档新倍速（`1.60 / 0.85 / 0.25`）与末尾读数停顿、0 分 90ms 轻带过、大核占比 `≥50%` 聚光压暗 Solo（1100ms）、角色出列放大+声波环+频谱柱+分批弧线音符弹（连发后坐力与算分板靶心闪白/火花/分段跳分）、`×X` 45ms Hit-stop 顿帧与 4 级算分板热度变色、Tier 4 破表斩杀霓虹音浪边框+彩带+全队齐跳；通过 `npm run check`（81/81，100 文件均 ≤350 行）与浏览器 1x/2x 实机回归。
- [x] **P2-5b（V4.5 Live 视听 2.2・音频管线）**：**常驻底衬、Master 压限与老虎机音效咬合** — 抽离 `live-presets.ts`、`audio-bus.ts`、`live-voices.ts` 并重构 `audio.ts` / `live-audio.ts` / `live-rhythm.ts`：实现 5 套分幕风格预设（`JRock / CityPop / EDM / WafuRock / GothicMetal`，舒展 BPM 114–144）与 3 种新音色（FM 电钢 / SuperSaw / 和风拨弦）、同轨去重分流器、2x 锁 BPM（1.04x 防鬼畜）、进战 35% 常驻底衬 → LIVE 逐人推亮至 100% → 收尾 600ms 淡回 35% 永不掐断（离战淡停）、共享 Master 压限总线 + 瞬时 30% 侧链退让（Ducking）、单焦点老虎机滚字脆响（15ms 机械拨轮、`35→120ms` 减速曲线 + 五声爬升 + 落定“叮”）与 Sub-bass 拳击低音，预留 Phase 4 `.ogg` Stems 接口；通过 `npm run check`（85/85，103 文件均 ≤350 行）与 Playwright 实机验证。
- [x] **P2-5c（V4.5 Live 视听 2.2・老虎机吐分动效重构）**：**原地更新不腰斩 + 单焦点老虎机滚字 + 舒展 1x 节奏** — 新增 `perform-dom.ts`、`perform-finale-fx.ts`、`perform-playback.ts` 并重构 `battle-hud.ts`、`battle-view.ts`、`battle-fx.ts`、`number-tween.ts`、`perform-timeline.ts`、`perform-runner.ts`、`perform-juice-fx.ts`、`live-fx.ts`、`perform-juice.css`、`live-fx.css`：LIVE 全程禁用算分板/角色卡 `innerHTML` 重建改为原地增量更新（并屏蔽悬停/拖拽误刷）；取消角色卡归零变灰与回滚（演完常亮律动，回合末恢复）；实装三段单焦点 Promise 老虎机滚动（角色段 `base` → 倍率段 `total` → 终结段 `PTS` 动态 `500–900ms` 减速长滚 + 30% Ducking）、舒展 1x 节奏（起拍 `400ms` / 音符飞行 `300ms` / 单人 `800ms` / 印章 `950–1100ms`）、起拍夜场压暗 40% 与演完回亮、一次性 `后台演出` 牌触发瞬间弹射飞向弃牌/消耗堆、`慢热` 前置挂锁弹开（绝不先涨后清零）、判定印章移至算分板与舞台之间，以及空格键/单击空白快进；通过 `npm run check`（86/86，106 文件均 ≤350 行）与 Playwright 实机回归。
- [x] **P2-5d（战斗 UI 空间与浮层修整）**：**后台独立左列 + 扇形手牌 + Tooltip 避让 + 高对比 Toast** — 保留黑塑卡夹挂袋、原极简算分板与纯心算（待机不剧透预估分）；将左列后台改造为带右侧留白与虚线分界轨的独立左列（收紧挂袋耳标与槽高、角色区改流式列宽，1024–1440px 后台与 1 号位间距 `41–124px` 零重叠）；新增纯几何模块 `layout-math.ts` 实现扇形手牌动态间距（少牌正间距展开、多牌自动收紧+悬停邻牌让位+窗口缩放自适应）与 Tooltip 候选位评分避让（锚定元素矩形并自动避开取消/确认横幅、开放技能气泡与 Toast，移除光标抖动并在出牌/取消时即时隐藏）；升级 Toast 至顶部居中高对比度弹条（`pointer-events: none` + 倒计时条 + 平滑自动淡出）；通过 `npm run check`（91/91，107 文件均 ≤350 行）与 Playwright 三分辨率回归。
- [x] **MVP-Audit（第一幕全量审查与 `IDEAS.md` 核销）**：结合代码实检与创意总监 10 项实机点评，锁定核心痛点并确立 Phase 2.6 整改序列（详查审查报告）。
- [x] **P2-6a**：**技术债清理与 P0 实锤 Bug 热修** — 清理 `styles.css` 252 行 Phase 1 死代码（329→77 行）、全 UI 统一复用 `escapeHtml`、商店统一复用 `pickWeightedUniqueCard`；拆分 `battle-fx.ts`（→ `battle-fx-flights.ts`，186 行）、`battle.ts`（→ `battle-play.ts`，273 行）、`battle-view.ts`（→ `battle-view-render.ts`，274 行）均降至 ≤280 行释放红线空间；修复 `shell-notice` 永驻遮挡战斗顶栏（战斗入场通知转走自动消隐 `#toast-banner`、局内非战提示 3s 自动淡出）、新增 `user-prefs.ts` 持久化倍速与静音状态、修正出发页“14块”与沙盒卡组张数（32/19/32）过期文案、新增 `RunController.syncMemberOrder` 实现战后站位同步并写入房间存档；通过 `npm run check`（95/95，110 文件均 ≤350 行）与 Playwright 5 项全绿实机回归。
- [x] **D-2.6A（网页端策划派单）**：**战斗结算视效回炉（向《小丑牌》取经）+ 卡牌/角色卡去冗杂视觉规范** — 已完成定案并落盘至 `DECISION_LOG.md`（`D-023`），拆解为 `P2-6b-1` ~ `P2-6b-5` 五个微任务。
- [x] **P2-6b-1（Task 1）**：**计分板红蓝反转与双盒视觉重构（UI + CSS）** — 新建 `score-board-dom.ts`（118 行）将 `battle-hud.ts` 瘦身至 260 行，反转电光蓝 `#1890ff`（基础分）× 朱红 `#ff335c`（倍率）双盒主角样式，彻底移除 `.mult-tip`，新增 `≥1.5 / ≥3.0 / ≥5.0` 三档热度态与 `.is-colliding` 合算碰撞总分印章，降权待机/演出期 `.fc-total-chip`，清理 `perform-juice.css`/`battle-fx.css`/`live-fx.css` 旧样式冲突并补齐单测与浏览器实机核验，`npm run check` 全绿（97/97，111 文件均 ≤350 行）。
- [x] **P2-6b-2（Task 2）**：**结算时间轴加速曲线与音效分层升级** — 废除 `perform-timeline.ts` 的 `multMaxSteps` 尾部合并改为全因果 100% 保留，实装 `getStepAccelFactor(idx)` 阶梯加速曲线（前 5 步 `1.0`、第 6 步起每步 `-0.08`、保底 `0.42`）并同步缩放 `durationMs`/`breathMs`/`hitStopMs`；新建 `live-score-sfx.ts`（132 行）实现 `+分`（蓝域高透拨弦）/ `+倍`（红域温暖双音）/ `×倍`（红域 Sub-bass 侧链重击 + FM 强力和弦）/ `蓝×红合算碰撞和弦` 四层合成音效并抽离 `live-audio.ts` SFX 原语瘦身至 312 行，接入 `perform-runner.ts` 并补齐单测，`npm run check` 全绿（99/99，112 文件均 ≤350 行）。
- [x] **P2-6b-3（Task 3）**：**中心舞台聚光灯特写与贴脸气泡模块** — 新建 `perform-spotlight-fx.ts`（339 行）与 `perform-spotlight.css`（271 行）并在 `main.ts` 引入，实现后台 176px 完整卡面与遗物 136×148px 方卡弹性飞入舞台中央聚光位、蓝/红双域 5 态贴脸气泡（`chips_add` / `chips_mul` / `mult_add` / `mult_mul` / `enemy_lock`）、演完后按 `return_slot / discard / exhaust / destroy` 退场分流与 `clearAllSpotlightFx` 兜底清场，补齐 `perform-spotlight.test.ts` 单测，`npm run check` 全绿（103/103，114 文件均 ≤350 行）。
- [x] **P2-6b-4（Task 4）**：**结算主循环重构（单盒受击 + 聚光串联 + 终局碰撞 + 蓝域乘算）** — 重构 `perform-runner.ts`（323 行）/ `perform-playback.ts`（305 行）/ `perform-dom.ts`（302 行）/ `perform-timeline.ts`（302 行）/ `perform-juice-fx.ts`（264 行）/ `perform-juice.css`（339 行），实装角色能力值快照跃升蓝域前奏（`chips_mul` 气泡 + `.ac-score` 原地跳变）、阶段 3 `SpotlightStepTracker` 串联后台牌/遗物中心舞台聚光特写（废除一次性后台牌开局秒丢，支持同源复用与演完分流退场）、蓝/红双域单盒受击滚字（严禁阶段 3 降权总分抢焦点）及阶段 4 蓝×红双盒碰撞合算爆发（`.is-colliding` 酸橙黄总分印章 + 第 4 层合算碰撞和弦 + 三色火花），通过 `npm run check`（104/104，114 文件均 ≤350 行）与浏览器沙盒全流程/空格快进零报错回归。
- [x] **P2-6b-5（Task 5）**：**手牌与角色卡极致减法重构** — 精简 `card-renderer.ts` / `stage-members.ts` / `battle-art.ts` / `battle-cards.css` / `battle-fx.css`，手牌移除 `.pc-art` 改居中大号正文；角色卡移除 `💬` 按钮/顶角星级/拨片费并改整卡点击呼出详情弹窗（头部收纳星级与拨片费）、悬停 60ms 极速浮现换位栏、主区改极简乐器几何图标、底部能力分加成态电光蓝高亮，通过 `npm run check`（104/104，114 文件均 ≤350 行）与 Playwright 实机回归。
- [x] **P2-6b-6（D-2.6A 修订・布局）**：**「左敌右后台」三栏重量平衡布局重构** — 重构 `battle-hud.ts` / `battle-theme.css` / `battle-panels.css` / `backstage.css` / `backstage-panel.ts` / `perform-finale-fx.ts` / `perform-spotlight-fx.ts` / `battle-fx.css`，落地左列（~58% 高重型敌人卡 + 左下卡背叠层抽牌堆）| 中列（宽进度条与蓝×红双盒 + 5 人舞台 + 手牌）| 右列（后台挂袋 + `LIVE!` 与弃牌/消耗堆）三栏平衡架构；适配敌方右弹提示、后台左弹提示与原地选牌层级聚焦，补齐终局光柱向左轰击左列敌方重卡受击抖动，通过 `npm run check`（104/104，114 文件均 ≤350 行）与浏览器 `1280×720` / `1440×900` 实机零重叠零报错验证。
- [x] **P2-6b-7（D-2.6A 修订・卡面与角色卡）**：**卡牌 6 件套（含网点卡图框与卡背）& 角色卡全画幅 5 件套重构** — 按 `D-023R`（§3.1 / §3.2）重构 `card-renderer.ts` / `card-renderer.css`（恢复 ~38% 高饱和斜纹网点几何 `.pc-art` 卡图框、新增 `renderCardBackHtml()` / `.card-back` 接入 `battle-hud.ts` 抽牌堆底叠）、`stage-members.ts` / `battle-cards.css` / `battle-view.ts`（全画幅 `.ac-art` 100% 铺满、砍掉 `.ac-role`/`.ac-footer`/C 位绿垫废卡与点击弹窗交由悬停 Tooltip、左下斜置 `-5deg` 海报名、右下毛玻璃透底细边框 `.ac-score`、C 位自然上抬 `10px` + 地板极淡聚光影），通过 `npm run check`（104/104，114 文件均 ≤350 行）与无头浏览器实机验证。
- [x] **D-2.6B（网页端策划定案）**：**第一幕内容与肉鸽大循环重塑** — 定稿 `D-024`（12 张初始卡组防无限、个人乘算收敛、6 通用卡调优、21 遗物 4 池分流）、`D-025`（第一幕 8 敌人 + 11 个非模板交互/连续剧情事件）、`D-026`（3 档 TCG 分档卡包与逐卡入库/回收、4 卡工艺 + 2 角色工艺与闪膜流光解耦、HUD 随时排练、排练室重定位、单页战利品 MVP + MyGO 战斗台词气泡）并落盘至 `DECISION_LOG.md`。
- [x] **P2-6c**：**防线增厚、个人乘算收敛与 21 件遗物 4 池分流** — 初始卡组增至 12 张（无洗牌硬上限）；实装抹茶芭菲 `+7` 线性化 + 乐奈 LV3 每回合限 2 次、`诗超绊` 线性 `+0.4/张`、`全力一击 ×1.5`、`王炸破音 ×2.5`、`甩头燃起来` 补充消耗、`超频功放` 首乘 `+0.4` 及 6 张弱势通用卡调优；遗物扩至 21 件严格分流至 `common(8)/elite(5)/boss(4)/event(4)` 四池，补齐 `p2-6c-balance-relics.test.ts`，`npm run check` 全绿（107/107）。
- [x] **P2-6d**：**第一幕 8 敌人扩充与 11 个非模板事件生态** — 第一幕敌人扩至 8 个（`4 普通 + 2 精英 + 2 随机 F10 Boss`）并接入分楼层特质引擎；新增 `RunState.eventFlags` 与 4 张事件/诅咒牌（含不可打出与留手扣分）；重塑 11 个事件（2 可交互小游戏：翻牌寻宝/3 拍音游校准、1 推拉旋钮、2 组 4 节点跨层剧情链、1 便利店、1 MyGO 动态 Ring 分支、2 改造老事件），补齐 `p2-6d-enemies-events.test.ts`，`npm run check` 全绿（109/109）。
- [x] **P2-6e**：**3 档 TCG 卡包、逐卡回收防套利、6 种工艺与 HUD 随时排练** — 新增 `crafts.ts` / `card-pack.ts` / `card-pack-view.ts` / `rehearsal-modal.ts`，落地普通(55金)/精选(95金)/黑金典藏(双保底) 3 档卡包、Rare Pity 与逐卡收入/回收+全回收（商店 200 次抽样零套利）、4 种卡牌工艺 + 2 种角色轻工艺（宝箱专属产出）、顶栏 HUD 随时排练弹窗（开局 1 点+引导胶囊）及排练室纯成员 3 选 1（移除删牌与工艺），并校准第一幕目标分曲线，补齐 `p2-6e-packs-crafts-hud.test.ts`，`npm run check` 全绿（112/112）。
- [x] **P2-6f**：**全站 U-0 亮底潮酷杂志视觉统一与工艺流光解耦** — 新增 `crafts-and-packs.css` 与 `u0-magazine-theme.css` 覆盖全部 8 个非战斗界面/HUD/弹窗，完成 4 卡工艺/2 角色工艺/3 档卡包/交互小游戏纯 CSS 视效，彻底移除触发/条件亮边的对角流光（交由 `craft-foil` 独占）改为霓虹脉冲扩圈 `.is-trigger-pop`，并通过浏览器验收修复亮底浅字与按钮折行问题，`npm run check` 全绿（112/112）。
- [x] **P2-6g**：**战后单页多级战利品、MVP 统计与 MyGO 战斗台词气泡** — 在 `perform-members.ts` / `scoring.ts` 累计各成员演出贡献与单回合峰值并产出 `BattleMvpSummary`；取消局内战斗胜利转场弹窗直入双栏单页战利品（左：战绩 + MVP 头像高光卡；右：金币/排练点/遗物 + TCG 撕包逐卡分配）；新增 `mygo-bubbles.ts` 实现 5 成员单次暴涨 `≥+12` 或乘算弹漫画气泡（每回合队限 2 条/人限 1 条），补齐 `p2-6g-reward-mvp-bubbles.test.ts`；通过 `npm run check`（**116/116**，**126 文件均 ≤350 行**）、千局 AI 模拟回归（`balanced` **47.6%**、`greedy_elite` **48.4%**、`casual` **10.8%**，F1_easy 100%）与 1280×720 浏览器全流程零报错验收。
- [x] **D-4（V5.0 策划定案落盘）**：**《V5.0 经济、角色卡包与流派体系》（派单 D-4 v3）** — 完成五档稀有度（`N/R/SR/SSR/UR`）+ `1★→2★→3★` 升星经济、角色卡包双保底与通用卡包再校准、五大流派矩阵、MyGO 5 人 `1 被动 + 1 进化招牌卡` 重制、8 张旧专属并入第一幕通用卡池（共 28 张）、6 名 N 卡路人及 11 个去模板化事件（含痛包 4×4 小游戏）定案落盘至 `GAME_SPEC.md` / `DECISION_LOG.md`（`D-027`~`D-029`），拆解为 `P3-1` ~ `P3-7` 七个独立微任务。
- [x] **P3-1**：**V5.0 数据 Schema、MyGO 5 人重制、6 名 N 卡路人 & 通用卡池 28 张落盘** — 拆分 `effect-types.ts` 扩展 `types.ts`/`validate.ts`/`catalog.ts` 支持 `MemberRarity`、`1★–3★` 基础分/被动/绑定招牌卡映射、`signature`/`npc_tool` 稀有度与 `ALL_MEMBERS`/`NPC_MEMBERS`/`MYGO_MEMBERS`；重写 `members.json`（MyGO 5 人 + 6 名 N 卡路人共 11 人）与 `cards.json`（63 张：4 初始定义/12 初始卡组 + 3 衍生 + 28 通用含 8 张原 MyGO 专属并入 + 6 N 工具牌 + 15 档 MyGO 进化招牌卡 + 2 状态 + 5 事件/诅咒/杂音含新诅咒【催债传单】）；对齐 `relics.json`（`relic_fan_basket` `2★/3★` & `2★+` 文案）与过渡期测试，`npm run check` 全绿（**113/113**，**127 文件均 ≤350 行**）。
- [x] **P3-2**：**V5.0 战斗核心适配（1★–3★ 被动、进化招牌卡、N 卡被动与特殊战词缀）** — 新建 `battle-affixes.ts` 并扩展 `battle-types.ts`/`battle-play.ts`/`battle.ts`/`member-passives.ts`/`perform-members.ts`/`card-effects*.ts`/`card-costs.ts`/`backstage.ts`/`battle-interactive.ts`/`scoring.ts`/`perform-preview.ts`/`card-preview.ts`/`relics.ts`：落地 `memberStars` 与 MyGO 5 人 `1★–3★` 三档被动（爱音 1★不低于自身/2★120%/3★双邻之和、立希 2★+3/3★左侧再结算、素世 `+0.25/+0.35&随机+2/×1.2`、灯 1★限3石/2★+1永久/3★双倍+3永久、乐奈 2★打芭菲+0.1/3★50%再生限2次）、15 张进化招牌卡全效果（`perform_rule_anon_tokyo_half` / `retrieve_backstage_up_to` 满格与交互选牌 / `add_turn_indep_mult` / `team_and_owner_temp_score` / `owner_linear_mult_and_team_score` / `sig_taki_3` 双倍计数修正 / `sig_rana_3` 每回合限 3 次）、6 名 N 卡路人被动与 `定格抓拍` 交互补抽、【催债传单】留手本回合 `-15` 基本分，以及 3 个特殊战斗词缀（`record_shop_duel` / `black_fest_encore` / `street_speedrun` 超时 `retreat` 脱战不败）；补齐 `p3-2-v5-battle-core.test.ts`，`npm run check` 全绿（**118/118**，**128 文件均 ≤350 行**）。
- [x] **P3-3**：**角色卡包引擎、双保底、升星换人同步与 V5.0 经济重构（纯逻辑层）** — 新建 `char-pack.ts` 与 `member-roster.ts`（新手/普通/高阶三档角色包、SR+/SSR+ 共享双保底与缺档回退、同名 `1★→2★(1点)→3★(2点)` 同步进化招牌卡与 3★ 自动炫彩工艺、满星折现、满编替换自动移出旧绑定牌并按五档回收换钱、200 次抽样零套利）；升级 `card-pack.ts`（50/85 金、6/12/25 回收、5 包稀有大保底、28 张纯通用卡池）、`run-types.ts`/`run-room-types.ts`/`run-migration.ts`/`run-state.ts`（`schemaVersion: 3` 支持 v1/v2 无损迁移、开局 4 N 路人 + 16 张初始牌 + 新手招募包、退场排练点、商店涨价系数）及 `reward.ts`/`rehearsal.ts`/`shop.ts`（F1/精英/Boss/排练室/商店角色包全闭环与特殊战附加战利品），补齐 `p3-3-char-pack-economy.test.ts`，`npm run check` 全绿（124/124）。
- [x] **P3-4**：**开局新手拆包、角色卡包 UI、新版排练室/商店/战利品、角色星级 HUD 与 `public/assets` 正式立绘接入** — 新建 `char-pack-view.ts` / `char-pack.css`（三档封包、3 选 1 候选立绘、同名升星/折现与满编 5 格替换选择器）；升级 `battle-art.ts` 接入 `public/assets/member_*.jpg` 5 张 MyGO 正式立绘（N 卡路人优雅回退乐器矢量图）并贯穿舞台角色卡、出发页、角色卡包、排练室与 MVP 高光卡；重构 `depart-view.ts`（开局新手拆包入 C 位 + 换位）、`rehearsal-view.ts`（免费普通角色包 vs 付费定向升星二选一 + 星级进度点）、`shop-view.ts`（限购 1 包普通角色包 + 高利贷涨价提示）、`reward-view.ts`、`run-hud.ts` / `battle-hud.ts` / `title-screen.ts`（退场排练点按钮，新增核心星级总览），清理废弃的 `rehearsal-modal.ts`，`npm run check` 全绿（124/124）。
- [x] **P3-5**：**V5.0 第一幕 11 个事件引擎与《痛包 4×4 网格》纯逻辑层** — 重写 `events.json` 为 11 个 V5.0 去模板化事件（3 特殊战 + 3 高风险 + 5 奖励与小游戏）；新建 `event-itabag.ts`（4×4 网格占格/旋转/2×2 废纸盒清理/爆包溢出挤掉最高价值物/拉链撤离结算）、`event-special.ts`（3 特殊战接受直入词缀战斗与拒绝离开）与 `event-effects.ts`（商店涨价/全队永久加分/随机降星或塞诅咒/事件内卡包与角色包结算），升级 `event-interactive.ts`（翻牌寻宝含 +40 金/普通角色包/工艺），补齐 `p3-5-v5-events-itabag.test.ts`，`npm run check` 全绿（129/129）。
- [x] **P3-6**：**《痛包 4×4 网格》交互 UI 与 V5.0 事件弹窗全量适配** — 新建 `event-itabag-view.ts` / `event-itabag.css`（4×4 透明痛包点选/按钮与 R 键/右键旋转、实时绿/红落点预览、废纸盒清理、冲突强塞触发爆包溢出与拉链撤离动效）；升级 `event-view.ts` 与 `event-minigame-view.ts` 支持事件内卡包/角色包拆封、特殊战直入与高风险代价高亮，`npm run check` 全绿（129/129）。
- [x] **P3-7**：**V5.0 全链路单测重整、千局 AI 模拟经济校准与浏览器全闭环验收** — 拆分 `act1-sim-scoring.ts` 并升级 `act1-sim*.ts` / `ai-battle-bot.ts` 支持 V5.0 新手拆包、角色包换人/同名升星、排练室金币升星、痛包与特殊战；经千局 `npm run sim:act1` 校准 `battle-scaling.ts`（F1=280 / F2-3=350-400 / 困难=540-720 / 精英=540-650 / 头牌=600-720 / Boss=1120），达成 `balanced` **45.6%**（均金 **634**、均牌 **22.6**、均核心总星 **6.5★**、F1 **100%**）、`greedy_elite` **46.0%**、`casual` **1.2%** 的健康曲线；通过 `npm run check`（**129/129**，**137 文件均 ≤350 行**）与 Playwright 实机回归（5 张 MyGO 正式立绘 848×1264 正常加载、开局新手拆包、F1 战斗/角色包/通用包与刷新 SL 全程零报错）。
- [x] **P3-8a**：**暗箱评审团代价 Bug 热修 + 关键词词典/卡面加粗引用 + 工艺悬浮窗释义 + 敌人池防重机制** — 修复 `liberate_backstage_color` 校验/支付/预览与简写文案卡面漏加 Boss 代价 `+1`（抽离 `card-preview-text.ts`）；补全 `KEYWORD_GLOSSARY` 100% 覆盖全部卡牌词条并落地正文 `<strong class="kw-ref">` 自动加粗高亮与全量扫描悬浮释义；在卡牌与角色 Tooltip 补充工艺效果说明；为 `RunState` 新增 `seenEnemyIds` 优先避开同幕重复遇敌（兼容旧存档迁移），补齐 `p3-8a-fixes-glossary-dedup.test.ts`，`npm run check` 全绿（132/132）。
- [x] **P3-8b**：**免费潮酷字体接入 + 全站字色/背景对比度统一校订 + 实体价格贴纸基建** — 在 `index.html` 与新建 `design-tokens.css` 接入 `Chakra Petch` + `Noto Sans SC` 免费潮酷字体栈与 `D-031` 三色语义/实体价格贴纸（`.price-sticker` / `.sold-stamp` / `.loot-tape` / `.d031-tag`）；全面清理 `styles.css`、`overlays.css`、`run-hud.css`、`chest.css`、`rehearsal.css`、`summary.css`、`shell.css` 与 `u0-magazine-theme.css` 中的旧暗黑浅字残留，移除 HUD `自动存档` 常驻废话标签，`npm run check` 全绿（132/132）。
- [x] **P3-8c**：**杀戮尖塔式战内奖励子菜单 + 立绘主导 MVP 结算重构** — 新建 `reward-stage-backdrop.ts` 并重构 `reward-view.ts` / `reward.css` / `app-shell.ts`：战后胜利保留真实战后舞台作为暗化底图（刷新 SL 优雅回退 5 人立绘舞台），上方居中弹出战利品子菜单并支持 `👁 查看舞台 / ← 返回战利品菜单` 自由切换；左列改大幅竖版 MVP 立绘海报（≤2 项精简高光数据），右列改 52px 紧凑战利品胶带条（遗物/限定卡详情下沉 Tooltip），`npm run check` 全绿（132/132）。
- [x] **P3-8d**：**全局统一模态开包舞台（TCG 拆包动效 + WebAudio 撕包音效）+ 两步式开幕整备减负重构** — 新建 `pack-audio.ts`（撕封铝箔滤波噪、聚能爆光、逐张翻卡与稀有闪音）与 `pack-stage-modal.ts` / `pack-stage-modal.css`（实体悬浮封包、撕封爆光动效、逐张 3D 翻卡与稀有度光柱），覆盖开幕/奖励/排练室/商店/事件全场景；重构 `depart-view.ts` / `depart.css` 为两步聚焦（Step 1 居中拆新手包 → Step 2 全画幅 5 人舞台换位与悬停 Tooltip + `▶ 出发巡演`），`npm run check` 全绿（132/132）。
- [x] **P3-8e**：**巡演手账地图 + 双栏杂志事件 + 100vh 单屏商店收口** — 重构 `map.css` / `map-view.ts` 为奶油点阵巡演手账视觉（贴纸印章节点与压轴 Boss 贴条）；重构 `event-view.ts` / `event.css` 为双栏杂志跨页（左栏封面+叙事 / 右栏三色得失标签选项与小游戏盘面，开包走全局模态舞台）；重构 `shop-view.ts` / `shop.css` 为 100vh 单屏双层乐器行（上排 5 单卡+价格贴纸/SOLD 印章，下排卡包立架 | 遗物托盘+Tooltip | 删牌票根）；经 `npm run check`（**132/132**，**143 文件均 ≤350 行**）与 Playwright 1280×720 全链路真机回归（开幕两步/手账地图/战斗加粗词条/战内暗化奖励+查看舞台/模态拆包/SL/双栏事件/单屏商店全通、0 报错）验收。
- [x] **P3-8e-fix（试玩反馈热修）**：**悬浮通知不推挤 + 固定 HUD 内置滚动 + 手账地图层级聚光 + 战内奖励/开包性能与晃动根治 + 红茶招待+真两步自选 + 工艺强视觉特效** — 静默进离场景废话弹窗并将残余通知改 `position: fixed` 悬浮；全站锁定 100vh 固定 HUD 框架且地图改 `.map-canvas-scroll` 内置滚动并自动居中当前可选层，新增当前层聚光带、可达路径分级与远层/死分支降权；冻结战后舞台底层动画、战内奖励操作改原地局部重绘消除卡顿与背景晃动、去重型 `backdrop-filter` 并修复开包 3D 翻卡与稀有光柱裁剪；修复「红茶招待+」（`sig_soyo_2`）先投入再自动取回的顺序与不可选 Bug，实现先后台自选 0–2 张取回再手牌选 1 张投入后台；抽离 `crafts-vfx.css` 强化 4 卡工艺（修复全息白底 `screen` 隐形、真全画幅出框、3D 烫金浮雕与高速虹彩闪膜）及 2 角色工艺视效，通过 `npm run check`（**133/133**，**144 文件均 ≤350 行**）与 Playwright 实机回归。
- [x] **P3-8e-fix2（开包减负与独立换人覆盖层热修）**：**通用卡包默认入组单按钮极简回收 + 满编替换独立顶层弹窗与完整队友能力对照** — `card-pack.ts` 与 `card-pack-view.ts` 改为拆包后卡牌默认全部加入卡组（去除「收入卡组」按钮与冗余「通用卡池」顶标），下方仅留单枚「♻ 回收 +X金」按钮，点击后卡面即时灰化加盖「已回收」印章且按钮消失，支持零额外点击直接确认；新建 `char-replace-modal.ts` / `char-replace-modal.css` 将角色包满编 5 选 1 替换彻底拆离为挂载在 `document.body`（`z-index: 8800`）的独立顶层弹窗，顶部对照即将入队新成员、下方 5 列完整展示每位当前队友的站位/星级/能力值/工艺/完整被动说明与可悬停查看的绑定招牌/工具卡，彻底消除原内联挤占变形 Bug，通过 `npm run check`（**133/133**，**146 文件均 ≤350 行**）与 Playwright 1280×720 全交互验收。
- [ ] **D-4.5（下一步・建议网页端策划派单）**：**第一幕互联网热梗敌人池优先扩充（彻底防撞怪）+ 热梗卡牌与遗物** — 优先将第一幕普通怪扩充至 8 名、精英至 4 名、Boss 至 3 名，并产出新一批热梗通用卡与遗物定稿。*推荐：网页端高推理模型*。
- [ ] **P3-9**：**落盘 `D-4.5` 热梗敌人池/卡牌/遗物与千局数值校准** — 接入 `D-4.5` 全部新敌人特质、新卡牌与新遗物，跑 `npm run sim:act1` 校准通关率与防重覆盖率。*推荐：主力推理模型（高强度）*。
- [ ] **D-5（后续网页端策划派单）**：**多乐队角色池（含 UR 王牌）与第 2–3 幕 / 隐藏第 4 幕扩充** — 孤独摇滚 / 刺刺 / HTT / 跨 IP 外援 / UR 角色池（1 被动 + 1 进化招牌卡）及第 2–4 幕内容规划。*推荐：网页端高推理模型*。

> **双端协作约定**：IDE 主程负责向用户派发网页端策划单；每轮 IDE 会话只做 1 个微任务（预计工具请求 ≤ 20 次），改完必跑 `npm run check` 并 `git commit`，结束时汇报工具请求消耗与推荐的下一会话模型及强度。

---

## 已规划路线图（Roadmap）

> 说明：以下为**已确认方向**的阶段排队，按顺序推进；未拍板的新点子放入 `IDEAS.md`。

### Phase 0：清理与立规
- 归档旧资产，建立单文件 350 行红线与极简文档体系。
- 对齐《游戏规则总纲 `GAME_SPEC.md`》。
- 搭建纯净工程骨架（多流随机种子、操作回放日志、基础测试）。

### Phase 1：爽感核心切片（1 乐队 + 精致战斗手感）
- **核心范围**：1 支乐队（5 人）+ ~20 张精选通用卡 + 3 个敌人（普通/精英/Boss）。
- **核心机制**：角色区（站位交互/成长/独立倍率）+ 后台区（6 格堆栈/费用/装备/仓库）。
- **手感和视听**：拖拽/点击出牌、拖拽时屏蔽悬浮遮挡、统一词条字典悬停、动态卡面数值与条件亮边、**小丑牌式跳字计分动画 + WebAudio 合成音效 + 倍速开关（1x/2x/极速）**。
- **暗面工具**：内置**开发者调试模式**（`?dev=1`：发牌/跳敌/加钱/加气势/一键复制“种子+操作回放”排错包）。
- **阶段验收**：用户亲自试玩 5 分钟，确认出牌顺手、计分带感、无明显交互 Bug。

### Phase 2：第一幕完整肉鸽闭环
- **三幕底层地图框架**（先开放第一幕）：随机分支路径、普通/精英/Boss/商店/休整/事件。
- **SL 与存档**：房间级自动存档 + 防坏档备份（刷新可续玩/SL）。
- **局内经济与成长**：遗物系统、商店买/删牌、事件、战后奖励与经验分配。
- **对局战绩与平衡**：局末**战绩结算展示页** + 后台数据统计 + AI 批量模拟调平。

### Phase 3：内容全面扩充（5 大核心乐队 + 外援池 + 三幕与隐藏终幕）
- 扩充至 25–30+ 名可玩角色（5 大核心乐队 24 人 + 跨 IP/热梗外援 6+ 人），实装「5 轮三选一」15 块选秀与 LV1/LV2/LV3 成长。
- 开放第二、三幕敌人、热梗/跨 IP Boss、假面试炼与隐藏第 4 幕（Ave Mujica 真结局解锁）。
- 扩充至 60+ 通用卡池与 200+ 全卡池（覆盖 M1–M9 富矿），并用 AI 跑千局校准全卡强度。

### Phase 4：外围体验与发布打磨
- 本地历史战绩墙、卡牌/遗物图鉴、设置项完善、可选正式美术/音频替换、打包发布。
