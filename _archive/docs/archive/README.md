# 归档索引

> 归档不是删除：这里保留历史输入与过期输出，便于追溯，但**不再作为开发依据**。
> 活跃文档见 `docs/` 根目录与 `docs/TASK_BOOK_M2.md`。

| 归档文件 | 原位置 | 归档日期 | 原因 | 现行替代 |
|---|---|---|---|---|
| `2026-11-13_user-debug.md` | `docs/USER_DEBUG_2026-11-13.md` | 2026-11-14 | 13 项反馈已全部实现并验收；保留原始输入用于追溯 | `DECISION_LOG` D-032、`CURRENT_STATUS`、`TASK_BOOK_M2` |
| `CARD_REPORT_2026-11-13.md` | `docs/CARD_REPORT.md` | 2026-11-14 | 旧版卡牌统计，生成脚本已废弃 | `docs/CARD_BALANCE.md`、`tools/card-audit.mjs` |
| `tools/card-report.mjs` | `tools/card-report.mjs` | 2026-11-14 | 旧统计脚本，输出已被 card-audit 取代 | `tools/card-audit.mjs` |

## 仍在使用、不要归档的文档

- `GAME_DESIGN.md`：当前玩法与数值。
- `ACT1_CONTENT.md`：第一幕内容表（与 JSON 双份维护）。
- `MODULE_CONTRACTS.md`：模块接口。
- `UI_DESIGN.md` / `UI_TOURING_MAP.md`：界面规格。
- `CARD_BALANCE.md`：现行卡牌估值。
- `KEYWORDS.md`：词条架构占位。
- `DECISION_LOG.md` / `NIGHTLY_LOG.md`：历史决策与工作记录，作为审计材料保留。
- `BUDGET.md`：预算观测。

## 归档规则

1. 只有“已被替代且不再作为依据”的文档才归档。
2. 归档时更新本索引，并在原引用处改为归档路径。
3. 不删除归档内容；如需修正，追加说明而不是改写历史。
