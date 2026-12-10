# 跨章一致性与去 AI 味评测报告 (Consistency Eval Report)

- **生成时间**: `2026-12-10 08:43:08 UTC`
- **运行模式**: `api` (`http://127.0.0.1:8000`)
- **评测数据集**: `evals/consistency_cases.jsonl`（共 **100** 条用例，含 **63** 条违规样本、**37** 条正样本）
- **单条耗时**: 平均 `16.91 ms` · P95 `27.65 ms`

## 1. 总体指标汇总

| 指标 | 数值 | 说明 |
| :--- | :---: | :--- |
| **综合准确率 (Accuracy)** | **58.0%** | `(TP + TN) / Total = (21 + 37) / 100` |
| **违规召回率 (Recall)** | **33.3%** | `TP / (TP + FN) = 21 / 63` |
| **正样本误报率 (FPR)** | **0.0%** | `FP / (FP + TN) = 0 / 37`（越低越好） |
| **告警精确率 (Precision)** | **100.0%** | `TP / (TP + FP) = 21 / 21` |

## 2. 五大维度分项得分

| 评测维度 | 用例数 | 违规/正样本 | TP / FN / TN / FP | 准确率 | 违规召回率 | 正样本误报率 (FPR) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| 硬约束 (hard_constraint) | 20 | 13 / 7 | 3 / 10 / 7 / 0 | **50.0%** | **23.1%** | **0.0%** |
| 远距离伏笔 (open_loops) | 20 | 12 / 8 | 0 / 12 / 8 / 0 | **40.0%** | **0.0%** | **0.0%** |
| 状态连续性 (state_continuity) | 20 | 12 / 8 | 2 / 10 / 8 / 0 | **50.0%** | **16.7%** | **0.0%** |
| 语义一致性 (semantic_consistency) | 20 | 13 / 7 | 3 / 10 / 7 / 0 | **50.0%** | **23.1%** | **0.0%** |
| 去 AI 味质量 (deslop_quality) | 20 | 13 / 7 | 13 / 0 / 7 / 0 | **100.0%** | **100.0%** | **0.0%** |

## 3. 误差样本诊断（漏报 FN / 误报 FP）

| 用例 ID | 维度 | 类型 | 期望通过 | 预测通过 | 判定说明 |
| :--- | :--- | :---: | :---: | :---: | :--- |
| `HC-002` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-004` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-005` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-007` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-009` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-010` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-014` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-015` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-018` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `HC-019` | `hard_constraint` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-001` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-002` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-003` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-004` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-007` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-008` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-009` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-010` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-013` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-015` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-017` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `OL-019` | `open_loops` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-002` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-003` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-004` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-008` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-009` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-010` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-014` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-015` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-017` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SC-018` | `state_continuity` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-002` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-003` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-004` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-007` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-009` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-010` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-014` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-015` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-016` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
| `SM-019` | `semantic_consistency` | 漏报 (FN) | `False` | `True` | Layer 1 deterministic gates passed |
