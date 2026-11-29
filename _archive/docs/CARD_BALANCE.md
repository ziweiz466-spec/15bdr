# 卡牌强度审计（启发式）

估值池按 50 点，仅用于同色/同稀有度内的相对比较；条件牌按“条件未满足”的下界估算。

## blue/common（6 张，均值 6.7）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 循环换位 | none | 11 | releaseBackstage1、draw1、draw1 |
| 后台调度 | none | 10 | moveToBackstage1、draw2 |
| 预备拍 | none | 8 | draw1、score4 |
| 基础调度 | none | 6 | draw2、discard1 |
| 基础解放 | none | 3 | releaseBackstage1 |
| 基础投入 | none | 2 | moveToBackstage1 |


## blue/uncommon（3 张，均值 15.7）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 指挥调度 | none | 24 | draw3、moveToBackstage1、baseMult0.2 |
| 换谱 | none | 12 | draw2、score4 |
| 后台回收 | none | 11 | releaseBackstage2、draw2 |


## colorless/common（2 张，均值 0.0）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 错拍 | none | 0 |  |
| 设备障碍 | none | 0 |  |


## red/common（4 张，均值 9.3）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 舞台热身 | none | 12 | score8、score4 |
| 强力重音 | none | 10 | score10 |
| 反复练习 | none | 10 | score6、score4 |
| 基础演奏 | none | 5 | score5 |


## red/uncommon（4 张，均值 23.5）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 谢幕重音 | none | 30 | score14、score8、score8 |
| 压轴重击 | none | 26 | score18、score8 |
| 连续重音 | none | 20 | score12、score8 |
| 全场聚焦 | none | 18 | score18 |


## yellow/common（2 张，均值 9.0）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 渐强旋律 | none | 10 | baseMult0.2 |
| 基础强化 | discardBackstage1 | 8 | baseMult0.2 |


## yellow/uncommon（3 张，均值 26.7）

| 卡牌 | 费用 | 估值 | 效果 |
|---|---|---|---|
| 终曲和鸣 | none | 35 | mult1.4、mult1.3 |
| 完美和弦 | none | 25 | mult1.5 |
| 高潮渐进 | none | 20 | baseMult0.4 |

