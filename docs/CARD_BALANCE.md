# 卡牌强度审计（启发式）

估值池按 50 点，仅用于同色/同稀有度内的相对比较；条件牌按“条件未满足”的下界估算。

## blue/common（8 张，均值 6.6）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 循环换位 | none | 11 | releaseBackstage1、draw1、draw1 |
| 后台调度 | none | 10 | moveToBackstage1、draw2 |
| 预备拍 | none | 8 | draw1、score4 |
| 后台轮转 | none | 7 | releaseBackstage1、draw1 |
| 基础调度 | none | 6 | draw2、discard1 |
| 预备节奏 | none | 6 | draw1、moveToBackstage1 |
| 基础解放 | none | 3 | releaseBackstage1 |
| 基础投入 | none | 2 | moveToBackstage1 |

- 偏高：循环换位(11)

## blue/rare（1 张，均值 10.0）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 快速检索 | none | 10 | draw3、discard1 |


## blue/uncommon（10 张，均值 14.0）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 完整合奏 | none | 27 | score12、mult1.3 |
| 指挥调度 | none | 24 | draw3、moveToBackstage1、baseMult0.2 |
| 蓄势准备 | none | 20 | draw2、moveToBackstage1、baseMult0.2 |
| 交错节拍 | none | 16 | draw2、score8 |
| 节奏加速 | none | 14 | draw3、moveToBackstage2 |
| 换谱 | none | 12 | draw2、score4 |
| 后台回收 | none | 11 | releaseBackstage2、draw2 |
| 连续鼓点 | none | 10 | draw2、moveToBackstage1 |
| 后台准备 | none | 6 | moveToBackstage2、draw1 |
| 重新编排 | none | 0 | discardThenDrawSame |

- 偏高：完整合奏(27)

## colorless/common（2 张，均值 0.0）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 错拍 | none | 0 |  |
| 设备障碍 | none | 0 |  |


## red/common（5 张，均值 9.0）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 舞台热身 | none | 12 | score8、score4 |
| 强力重音 | none | 10 | score10 |
| 反复练习 | none | 10 | score6、score4 |
| 基础重拍 | none | 8 | score8 |
| 基础演奏 | none | 5 | score5 |


## red/uncommon（9 张，均值 19.8）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 谢幕重音 | none | 30 | score14、score8、score8 |
| 压轴重击 | none | 26 | score18、score8 |
| 强力重拍 | none | 24 | score16、score8 |
| 连续重音 | none | 20 | score12、score8 |
| 全场聚焦 | none | 18 | score18 |
| 循环节奏 | none | 18 | score10、score8 |
| 呼应旋律 | none | 18 | score10、score8 |
| 全力演奏 | none | 12 | score12 |
| 稳定节拍 | none | 12 | score8、score4 |

- 偏高：谢幕重音(30)

## yellow/common（3 张，均值 11.0）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 简单和弦 | none | 15 | baseMult0.2、baseMult0.1 |
| 渐强旋律 | none | 10 | baseMult0.2 |
| 基础强化 | discardBackstage1 | 8 | baseMult0.2 |


## yellow/rare（2 张，均值 70.0）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 最终高潮 | none | 75 | mult1.9、mult1.6 |
| 和弦共鸣 | none | 65 | mult1.8、mult1.5 |


## yellow/uncommon（8 张，均值 27.6）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 齐奏爆发 | none | 50 | mult1.6、mult1.4 |
| 终曲和鸣 | none | 35 | mult1.4、mult1.3 |
| 完美和弦 | none | 25 | mult1.5 |
| 节奏接续 | none | 25 | baseMult0.3、mult1.2 |
| 即兴独奏 | moveHandToBackstage1 | 23 | mult1.5 |
| 后台解放 | none | 23 | releaseBackstage2、mult1.4 |
| 和声伴奏 | none | 20 | baseMult0.3、score5 |
| 高潮渐进 | none | 20 | baseMult0.4 |

- 偏高：齐奏爆发(50)
