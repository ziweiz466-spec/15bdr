# 条件卡探针（2026-11-14）

同一张牌分别在“条件不满足”和“条件满足”下打出，估算触发前后价值。
价值 ≈ 固定分变化 + 基础倍率 ×40 + 独立倍率 ×32；不含费用与铺垫成本。

| 卡牌 | 池 | 不触发 | 触发 | 差值 | 倍率 | 条件 |
|---|---|---:|---:|---:|---:|---|
| 收尾 | common | 0.0 | 18.0 | 18.0 | — | handAtMost |
| 三色后台 | rare | 0.0 | 18.0 | 18.0 | — | backstageHasAllColors |
| 后台爆发 | rare | 0.0 | 18.0 | 18.0 | — | backstageAtLeast |
| 终曲齐鸣 | legendary | 0.0 | 16.0 | 16.0 | — | all |
| 后台共鸣 | rare | 0.0 | 15.0 | 15.0 | — | backstageAtLeast |
| 最后的余音 | rare | 0.0 | 15.0 | 15.0 | — | handAtMost |
| 终曲和鸣 | rare | 12.8 | 26.2 | 13.4 | 2.05× | all |
| 层层推进 | rare | 0.0 | 12.0 | 12.0 | — | cardsPlayedAtLeast |
| 顶部优势 | rare | 0.0 | 12.0 | 12.0 | — | backstageTopColor |
| 圆滑低音 | 专属 | 0.0 | 12.0 | 12.0 | — | backstageLeftAtLeast |
| 三色练习 | common | 0.0 | 12.0 | 12.0 | — | colorsPlayedAtLeast |
| 双色终章 | legendary | 15.0 | 27.0 | 12.0 | 1.80× | colorsPlayedAtLeast |
| 谢幕和弦 | legendary | 21.0 | 33.0 | 12.0 | 1.57× | all |
| 不服输 | 专属 | 5.0 | 16.0 | 11.0 | 3.20× | cardsPlayedAtLeast |
| 换色领奏 | 专属 | 6.0 | 16.0 | 10.0 | 2.67× | colorsPlayedAtLeast |
| 老练拨弦 | 专属 | 4.0 | 14.0 | 10.0 | 3.50× | cardsPlayedAtLeast |
| 红蓝交替 | common | 0.0 | 9.0 | 9.0 | — | colorPlayed |
| 严格拍点 | 专属 | 9.0 | 18.0 | 9.0 | 2.00× | cardsPlayedAtLeast |
| 阳光主唱 | 专属 | 5.0 | 14.0 | 9.0 | 2.80× | colorPlayed |
| 循环终曲 | legendary | 9.6 | 17.9 | 8.3 | 1.87× | backstageAtLeast |
| 连续重音 | rare | 12.0 | 20.0 | 8.0 | 1.67× | cardsPlayedAtLeast |
| 压轴重击 | rare | 18.0 | 26.0 | 8.0 | 1.44× | cardsPlayedAtLeast |
| 压轴重音 | legendary | 12.0 | 20.0 | 8.0 | 1.67× | cardsPlayedAtLeast |
| 省钱贝斯 | 专属 | 4.0 | 12.0 | 8.0 | 3.00× | cardsPlayedAtLeast |
| 复调 | common | 0.0 | 8.0 | 8.0 | — | colorsPlayedAtLeast |
| 定音 | 专属 | 0.0 | 8.0 | 8.0 | — | cardsPlayedAtLeast |
| 聚光 | 专属 | 0.0 | 8.0 | 8.0 | — | backstageAtLeast |
| 谢幕重音 | rare | 16.0 | 22.0 | 6.0 | 1.38× | colorPlayed + colorPlayed |
| 舞台热身 | common | 8.0 | 12.0 | 4.0 | 1.50× | colorPlayed |
| 反复练习 | common | 10.0 | 10.0 | 0.0 | 1.00× | colorPlayed |
| 后台调度 | common | 0.0 | 0.0 | 0.0 | — | movedToBackstageThisPlay |
| 后台回收 | rare | 0.0 | 0.0 | 0.0 | — | releasedThisPlay |
| 循环换位 | common | 0.0 | 0.0 | 0.0 | — | releasedThisPlay |
| 指挥调度 | rare | 0.0 | 0.0 | 0.0 | — | movedToBackstageThisPlay |
| 分段练习 | common | 0.0 | 0.0 | 0.0 | — | handAtMost |
| 备用琴弦 | common | 0.0 | 0.0 | 0.0 | — | backstageAtLeast |
| 同色连奏 | common | 8.0 | 8.0 | 0.0 | 1.00× | colorPlayed |
| 慢练 | common | 0.0 | 0.0 | 0.0 | — | handAtLeast |
| 稳场 | common | 0.0 | 0.0 | 0.0 | — | handAtLeast |
| 轮指 | common | 0.0 | 0.0 | 0.0 | — | colorPlayed |
| 换位循环 | rare | 6.0 | 6.0 | 0.0 | 1.00× | releasedThisPlay |
| 保留实力 | rare | 0.0 | 0.0 | 0.0 | — | handAtLeast |
| 满场呼应 | rare | 0.0 | 0.0 | 0.0 | — | handAtLeast |
| 全曲复现 | legendary | 0.0 | 0.0 | 0.0 | — | drewAtLeast |
| 指挥手势 | legendary | 0.0 | 0.0 | 0.0 | — | movedToBackstageThisPlay |
| 歌词独白 | 专属 | 6.0 | 6.0 | 0.0 | 1.00× | handAtLeast |
| 孤独独奏 | 专属 | 18.0 | 18.0 | 0.0 | 1.00× | handAtMost |
| 社恐爆发 | 专属 | 12.8 | 12.8 | 0.0 | 1.00× | handAtMost |
| 放声歌唱 | 专属 | 10.0 | 10.0 | 0.0 | 1.00× | colorPlayed |
| 精确计算 | 专属 | 14.0 | 14.0 | 0.0 | 1.00× | handAtMost |

说明：
- 差值大、倍率高：典型条件卡，不能按普通中位数砍。
- 触发后也只有 3–5 分：条件收益本身偏低，可考虑降条件或加基础值。
- 费用/铺垫成本未计入；后续与场景模拟合并。
