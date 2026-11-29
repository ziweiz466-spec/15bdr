# V3.2 卡牌效果核对矩阵

> 生成于 2026-11-17。`tests/v3-all-cards.test.ts` 对下列卡逐张执行：可打出、成功离手、日志含卡名；重点牌另有定向断言。

## 初始 10 张

| 卡 | 效果 | 状态 |
|---|---|---|
| 基础演奏 | score | 逐张执行 ✓ |
| 基础强化 | baseMult | 逐张执行 ✓ |
| 基础调度 | draw/discard | 逐张执行 ✓ |
| 基础铺垫 | moveToBackstage | 逐张执行 ✓ |

## Stage1 30 张通用

| 卡 | 费用 | 效果 | 状态 |
|---|---|---|---|
| 即兴小调 | none | generate | 逐张执行 ✓ |
| 无限回响 | discardBackstage | shuffleDiscardDraw | 逐张执行 ✓ |
| 热身起势 | discardBackstage | morale | 逐张执行 ✓ |
| 情绪过载 | discardBackstage | morale/draw | 逐张执行 ✓ |
| 共鸣增幅 | discardBackstage | doubleMorale | 逐张执行 ✓ |
| 强力节拍 | none | score | 逐张执行 ✓ |
| 副歌重音 | none | discard/score | 逐张执行 ✓ |
| 清澈和声 | discardBackstage | baseMult | 逐张执行 ✓ |
| 节奏共鸣 | discardBackstage | baseMult/draw | 逐张执行 ✓ |
| 快速换气 | none | draw/discard | 逐张执行 ✓ |
| 稳妥选曲 | none | draw | 逐张执行 ✓ |
| 幕后待命 | none | draw/moveToBackstage | 逐张执行 ✓ |
| 顺手接棒 | discardBackstage | score/draw | 逐张执行 ✓ |
| 异色切音 | none | score/score | 逐张执行 ✓ |
| 同色共鸣 | discardBackstage | baseMult/baseMult | 逐张执行 ✓ |
| 后台备音 | none | draw/moveToBackstage/draw | 逐张执行 ✓ |
| 稳健厚音 | discardBackstage | score/scorePerBackstage | 逐张执行 ✓ |
| 黄金乘区 | discardBackstage | discard/baseMult | 逐张执行 ✓ |
| 深度检索 | discardBackstage | draw | 逐张执行 ✓ |
| 领衔鼓励 | discardBackstage | growCharacterScore/growCharacterScore | 逐张执行 ✓ |
| 精准强袭 | none | score/scorePerRetained | 逐张执行 ✓ |
| 默契磨合 | discardBackstage | baseMult/growHandCardScore | 逐张执行 ✓ |
| 三原色交响 | discardBackstage | baseMult/mult | 逐张执行 ✓ |
| 重击大拍 | discardBackstage | score/scorePerMorale | 逐张执行 ✓ |
| 盲盒垫场 | none | buryTop | 逐张执行 ✓ |
| C位聚光灯 | discardBackstage | score/scorePerCharacterBase | 逐张执行 ✓ |
| 渐入佳境 | none | score/growAllCopies | 逐张执行 ✓ |
| 后台扩音器 | none |  | 逐张执行 ✓ |
| 后台整备 | none | releaseBackstage/draw/moveToBackstage | 逐张执行 ✓ |
| 节奏大师 | none |  | 逐张执行 ✓ |
| 迷路日记 | none | draw/generate | 逐张执行 ✓ |
| 微弱的呐喊 | none | discard/score/scoreIfDiscarded | 逐张执行 ✓ |
| 野猫拨弦 | none | score/setNextRedToTop | 逐张执行 ✓ |
| 寻找抹茶 | none | foreseeDiscardNonRed/generate | 逐张执行 ✓ |
| 第一手抢镜 | discardBackstage | baseMult/baseMult | 逐张执行 ✓ |
| 社交名片 | none | draw/growAdjacentScore | 逐张执行 ✓ |
| 贴心茶点 | none | moveToBackstage/draw | 逐张执行 ✓ |
| 优雅的礼仪 | discardBackstage | baseMult/growCharacterScore | 逐张执行 ✓ |
| 强力重鼓 | none | score/score | 逐张执行 ✓ |
| 作曲稿纸 | none | draw/growCharacterScore | 逐张执行 ✓ |
| 鹅卵石 | none | score | 逐张执行 ✓ |
| 抹茶芭菲 | none | baseMult/growHandCardScore/drawIfNoHandColor | 逐张执行 ✓ |

## MyGO 40 张专属

| 角色 | 卡 | 效果 | 状态 |
|---|---|---|---|
| 高松灯 | 创可贴 |  | 逐张执行 ✓ |
| 高松灯 | 落叶与硬币 | discard/score/generate | 逐张执行 ✓ |
| 高松灯 | 收集的宝物箱 | releaseBackstage | 逐张执行 ✓ |
| 高松灯 | 歌词本 | score/scorePerRetained | 逐张执行 ✓ |
| 高松灯 | “一辈子”的约定 | discard | 逐张执行 ✓ |
| 高松灯 | 诗超绊 | releaseBackstage/discardAllOf | 逐张执行 ✓ |
| 千早爱音 | C位宣言 | growCharacterScore/baseMult | 逐张执行 ✓ |
| 千早爱音 | 伦敦跑路经验 | draw/discard | 逐张执行 ✓ |
| 千早爱音 | 双侧应援 | releaseBackstage/growCharacterScore/growCharacterScore/baseMult | 逐张执行 ✓ |
| 千早爱音 | 粉毛出击 | discard/score/growPlayedCardScore | 逐张执行 ✓ |
| 千早爱音 | Anon Tokyo |  | 逐张执行 ✓ |
| 千早爱音 | 聚光灯独享 | mult/growCharacterScore | 逐张执行 ✓ |
| 长崎素世 | 秘密布置 | draw/moveToBackstage/growCharacterScore | 逐张执行 ✓ |
| 长崎素世 | 表面和善 | moveBackstageTopToBottom/draw/growCharacterScore | 逐张执行 ✓ |
| 长崎素世 | 深藏的仓库 | recoverBackstageBottom | 逐张执行 ✓ |
| 长崎素世 | 为什么要演奏春日影！ | score/score | 逐张执行 ✓ |
| 长崎素世 | 完美的假面 | moveToBackstage/draw/growCharacterScore | 逐张执行 ✓ |
| 长崎素世 | CRYCHIC 的亡灵 | score/scorePerCharacterBase | 逐张执行 ✓ |
| 椎名立希 | “哈？！” | discard/score/draw | 逐张执行 ✓ |
| 椎名立希 | 彻夜编曲 |  | 逐张执行 ✓ |
| 椎名立希 | 十六分音符 | releaseBackstage/score/score | 逐张执行 ✓ |
| 椎名立希 | 为你写的歌 | releaseBackstage/score/growCharacterScore | 逐张执行 ✓ |
| 椎名立希 | 零误差鼓点 | score/scorePerCharacterBase/mult | 逐张执行 ✓ |
| 椎名立希 | 迷子集会作曲人 | growCharacterScore/growCharacterScore/growCharacterScore/growCharacterScore/growCharacterScore/armComposerBuff | 逐张执行 ✓ |
| 要乐奈 | 随性即兴 | score/bonusIfFromTop | 逐张执行 ✓ |
| 要乐奈 | 钻进纸箱 | moveHandCardToDrawTop/generate | 逐张执行 ✓ |
| 要乐奈 | 野猫突袭 | score/autoPlayTopIfColor/growCharacterScore | 逐张执行 ✓ |
| 要乐奈 | 抹茶芭菲狂热 | generate/growHandCardScore | 逐张执行 ✓ |
| 要乐奈 | 有趣的女人 | autoPlayTopTimes/score | 逐张执行 ✓ |
| 要乐奈 | 猫猫神隐 | scorePerDrawColor/score/mult | 逐张执行 ✓ |
