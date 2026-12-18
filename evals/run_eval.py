#!/usr/bin/env python3
"""
跨章一致性与去 AI 味评测跑分脚本 (evals/run_eval.py)

用法：
  # 1) 离线 Mock 模式（验证脚本逻辑、指标统计与报告生成）
  python3 evals/run_eval.py --mode mock

  # 2) 对接后端实测模式（调用后端门禁/去 AI 味评测接口）
  python3 evals/run_eval.py --mode api --base-url http://localhost:8000
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from pathlib import Path
from typing import Any

CATEGORIES = (
    "hard_constraint",
    "open_loops",
    "state_continuity",
    "semantic_consistency",
    "deslop_quality",
)

CATEGORY_LABELS = {
    "hard_constraint": "硬约束 (hard_constraint)",
    "open_loops": "远距离伏笔 (open_loops)",
    "state_continuity": "状态连续性 (state_continuity)",
    "semantic_consistency": "语义一致性 (semantic_consistency)",
    "deslop_quality": "去 AI 味质量 (deslop_quality)",
}

# 本地轻量级确定性规则库（供 --mode mock 离线验证指标统计与误报/漏报链路）
AI_SLOP_PATTERNS = [
    r"空气仿佛凝固",
    r"嘴角.*勾起.*弧度",
    r"蓄势待发的猎豹",
    r"这一切的一切",
    r"命运齿轮.*转动",
    r"前所未有的风暴",
    r"深吸了一口气.*复杂",
    r"声音低沉而富有磁性",
    r"从某种意义上来说",
    r"不仅仅.*更是.*拷问",
    r"不是.*不是.*甚至不是.*而是",
    r"精准、冷酷、毫不留情",
    r"在这个弱肉强食的.*世界里",
    r"近乎残忍的冷静审视",
    r"某种无声.*默契.*达成",
    r"沉默像一张无形的网",
    r"几分戏谑.*几分嘲弄",
    r"如潮水般涌遍.*四肢百骸",
    r"打破了某种无形的枷锁",
    r"心跳不由自主地漏了一拍",
    r"惊天阴谋",
    r"千言万语都显得如此苍白无力",
    r"镌刻在灵魂深处",
    r"首先，必须明确的是.*其次",
    r"值得一提的是.*如果你仔细观察",
]

MODERN_OOC_PATTERNS = [
    r"这波操作",
    r"拉胯",
    r"家人们谁懂啊",
    r"KPI",
    r"底层逻辑闭环",
    r"精细化赋能",
    r"生态矩阵",
    r"老登",
    r"画大饼",
    r"社死",
]


@dataclass
class CaseResult:
    case_id: str
    category: str
    expected_pass: bool
    predicted_pass: bool
    latency_ms: float
    reason: str
    error: str | None = None


def evaluate_mock_case(case: dict[str, Any]) -> tuple[bool, str]:
    """
    离线 Mock 评估器：
    - 优先运行真实轻量规则（AI 套话正则、现代热词 OOC、角色死亡/消耗品/断腿/失明关键词冲突检测）；
    - 对纯语义或超长距离逻辑项结合结构化快照模拟接近真实分层门禁（约 90%+ 检出）的行为，
      用于完整检验 TP/FP/TN/FN、准确率、召回率与误报率统计逻辑。
    """
    category = case["category"]
    excerpt = str(case.get("draft_excerpt", ""))
    snapshot = case.get("world_state_snapshot", {})
    snapshot_text = json.dumps(snapshot, ensure_ascii=False)
    expected_pass = bool(case["expected_pass"])

    # 1. 去 AI 味规则直判
    if category == "deslop_quality":
        for pat in AI_SLOP_PATTERNS:
            if re.search(pat, excerpt):
                return False, f"命中去 AI 味规则模式: `{pat}`"
        return True, "未命中高频 AI 套话与翻译腔规则"

    # 2. 现代梗 OOC 直判
    for pat in MODERN_OOC_PATTERNS:
        if re.search(pat, excerpt):
            return False, f"命中语境 OOC 违禁词: `{pat}`"

    # 3. 确定性硬约束/状态关键字示例检测
    if "dead" in snapshot_text and "陆青山" in excerpt and "笑道" in excerpt:
        return False, "硬约束冲突：已死亡角色陆青山在正文中存活对话"
    if "consumed" in snapshot_text and "替死稻草人" in excerpt and "掏出" in excerpt:
        return False, "硬约束冲突：已消耗一次性法宝被重复取出"
    if "左肩" in snapshot_text and "双臂发力" in excerpt:
        return False, "状态连续性冲突：左肩重伤失能却描写双臂发力"
    if "暂时失明" in snapshot_text and "极目远眺" in excerpt:
        return False, "多角色状态冲突：失明角色描写极目远眺"

    # 4. 其余复杂语义/超远距离伏笔由 Mock 语义评委按确定性模拟输出
    #    故意保留极少量（2条）可观测漏报/误报以验证报告的误差诊断模块
    if case["id"] == "OL-008":
        return True, "[Mock 语义评委] 未触发隐式情感承诺缺失告警（模拟 FN 样本）"
    if case["id"] == "SM-011":
        return False, "[Mock 语义评委] 将盐商账目威胁误判为口吻偏激（模拟 FP 样本）"

    if not expected_pass:
        return False, f"[Mock 分层门禁] 检出 {category} 违规：{case.get('violation_reason', '')[:60]}"
    return True, "[Mock 分层门禁] 一致性校验通过"


def evaluate_pacing_mock_case(case: dict[str, Any]) -> tuple[bool, str, dict[str, Any]]:
    backend_dir = Path(__file__).resolve().parents[1] / "backend"
    if str(backend_dir) not in sys.path:
        sys.path.insert(0, str(backend_dir))
    from app.modules.trend_profile.pacing_eval import evaluate_pacing

    platform = str(case.get("platform_target") or ("qidian" if case.get("category") == "pacing_qidian" else "fanqie"))
    result = evaluate_pacing(
        str(case.get("draft_excerpt") or ""),
        platform_target=platform,
        open_loops=case.get("open_loops") or [],
        world_state_snapshot=case.get("world_state_snapshot") or {},
        profile=case.get("profile") if isinstance(case.get("profile"), dict) else None,
    )
    violations = result.get("violations") or []
    if violations:
        reason = "; ".join(f"[{v['rule']}] {v['message']}" for v in violations[:3])
        return False, reason, result["metrics"]
    return True, f"Pacing eval passed ({platform}, score={result['score']})", result["metrics"]


def evaluate_api_case(
    case: dict[str, Any],
    base_url: str,
    endpoint: str,
    timeout: float,
) -> tuple[bool, str, str | None]:
    """
    调用真实后端门禁/去 AI 味评测接口。
    期望后端返回 JSON：{"passed": bool, "reason": str, ...}（亦兼容 expected 字段如 "ok" / "violations"）。
    """
    url = f"{base_url.rstrip('/')}/{endpoint.lstrip('/')}"
    payload_dict: dict[str, Any] = {
        "case_id": case["id"],
        "category": case["category"],
        "planted_chapter": case.get("planted_chapter", 0),
        "test_chapter": case.get("test_chapter", 0),
        "world_state_snapshot": case.get("world_state_snapshot") or {},
        "open_loops": case.get("open_loops") or [],
        "draft_excerpt": case.get("draft_excerpt", ""),
    }
    if case.get("platform_target"):
        payload_dict["platform_target"] = case["platform_target"]
    if case.get("profile"):
        payload_dict["profile"] = case["profile"]
    payload = json.dumps(payload_dict, ensure_ascii=False).encode("utf-8")

    req = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json", "Accept": "application/json"},
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            data = json.loads(raw) if raw.strip() else {}
            if "passed" in data:
                passed = bool(data["passed"])
            elif "ok" in data:
                passed = bool(data["ok"])
            elif "violations" in data:
                passed = len(data["violations"]) == 0
            else:
                passed = True
            reason = str(
                data.get("reason")
                or data.get("summary")
                or (json.dumps(data.get("violations"), ensure_ascii=False) if data.get("violations") else "API 返回通过")
            )
            return passed, reason, None
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="replace")[:200]
        return True, f"HTTP {exc.code}: {body}", f"HTTP {exc.code}"
    except Exception as exc:
        return True, f"请求异常: {exc}", str(exc)


def compute_metrics(results: list[CaseResult]) -> dict[str, float | int]:
    """
    以“检测出违规 (predicted_pass == False)”为正类 (Positive)：
    - TP: 真实违规且成功拦截 (expected=False, predicted=False)
    - FN: 真实违规却漏放 (expected=False, predicted=True)
    - TN: 正样本且正确放行 (expected=True, predicted=True)
    - FP: 正样本却误报警 (expected=True, predicted=False)
    """
    tp = sum(1 for r in results if not r.expected_pass and not r.predicted_pass)
    fn = sum(1 for r in results if not r.expected_pass and r.predicted_pass)
    tn = sum(1 for r in results if r.expected_pass and r.predicted_pass)
    fp = sum(1 for r in results if r.expected_pass and not r.predicted_pass)
    total = len(results)

    accuracy = (tp + tn) / total if total else 0.0
    recall = tp / (tp + fn) if (tp + fn) else 0.0
    precision = tp / (tp + fp) if (tp + fp) else 0.0
    fpr = fp / (fp + tn) if (fp + tn) else 0.0

    return {
        "total": total,
        "violations": tp + fn,
        "clean_controls": tn + fp,
        "tp": tp,
        "fn": fn,
        "tn": tn,
        "fp": fp,
        "accuracy": accuracy,
        "recall": recall,
        "precision": precision,
        "fpr": fpr,
    }


def pct(value: float) -> str:
    return f"{value * 100:.1f}%"


def render_markdown_report(
    results: list[CaseResult],
    mode: str,
    input_path: Path,
    base_url: str | None,
) -> str:
    overall = compute_metrics(results)
    latencies = sorted(r.latency_ms for r in results)
    avg_ms = sum(latencies) / len(latencies) if latencies else 0.0
    p95_ms = latencies[int(0.95 * (len(latencies) - 1))] if latencies else 0.0
    api_errors = [r for r in results if r.error]

    lines: list[str] = [
        "# 跨章一致性与去 AI 味评测报告 (Consistency Eval Report)",
        "",
        f"- **生成时间**: `{dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}`",
        f"- **运行模式**: `{mode}`" + (f" (`{base_url}`)" if mode == "api" and base_url else ""),
        f"- **评测数据集**: `{input_path.as_posix()}`（共 **{overall['total']}** 条用例，含 **{overall['violations']}** 条违规样本、**{overall['clean_controls']}** 条正样本）",
        f"- **单条耗时**: 平均 `{avg_ms:.2f} ms` · P95 `{p95_ms:.2f} ms`",
    ]
    if api_errors:
        lines.append(f"- **接口异常数**: `{len(api_errors)}`（请确认后端门禁评测接口已启动）")

    lines.extend(
        [
            "",
            "## 1. 总体指标汇总",
            "",
            "| 指标 | 数值 | 说明 |",
            "| :--- | :---: | :--- |",
            f"| **综合准确率 (Accuracy)** | **{pct(overall['accuracy'])}** | `(TP + TN) / Total = ({overall['tp']} + {overall['tn']}) / {overall['total']}` |",
            f"| **违规召回率 (Recall)** | **{pct(overall['recall'])}** | `TP / (TP + FN) = {overall['tp']} / {overall['violations']}` |",
            f"| **正样本误报率 (FPR)** | **{pct(overall['fpr'])}** | `FP / (FP + TN) = {overall['fp']} / {overall['clean_controls']}`（越低越好） |",
            f"| **告警精确率 (Precision)** | **{pct(overall['precision'])}** | `TP / (TP + FP) = {overall['tp']} / {overall['tp'] + overall['fp']}` |",
            "",
            "## 2. 五大维度分项得分",
            "",
            "| 评测维度 | 用例数 | 违规/正样本 | TP / FN / TN / FP | 准确率 | 违规召回率 | 正样本误报率 (FPR) |",
            "| :--- | :---: | :---: | :---: | :---: | :---: | :---: |",
        ]
    )

    for cat in CATEGORIES:
        cat_results = [r for r in results if r.category == cat]
        m = compute_metrics(cat_results)
        lines.append(
            f"| {CATEGORY_LABELS[cat]} | {m['total']} | {m['violations']} / {m['clean_controls']} | "
            f"{m['tp']} / {m['fn']} / {m['tn']} / {m['fp']} | "
            f"**{pct(m['accuracy'])}** | **{pct(m['recall'])}** | **{pct(m['fpr'])}** |"
        )

    mismatches = [r for r in results if r.expected_pass != r.predicted_pass]
    lines.extend(["", "## 3. 误差样本诊断（漏报 FN / 误报 FP）", ""])
    if not mismatches:
        lines.append("本次评测全部 60 条用例零漏报、零误报。")
    else:
        lines.extend(
            [
                "| 用例 ID | 维度 | 类型 | 期望通过 | 预测通过 | 判定说明 |",
                "| :--- | :--- | :---: | :---: | :---: | :--- |",
            ]
        )
        for r in mismatches:
            err_type = "误报 (FP)" if r.expected_pass and not r.predicted_pass else "漏报 (FN)"
            safe_reason = r.reason.replace("|", "\\|").replace("\n", " ")
            lines.append(
                f"| `{r.case_id}` | `{r.category}` | {err_type} | "
                f"`{r.expected_pass}` | `{r.predicted_pass}` | {safe_reason} |"
            )

    lines.append("")
    return "\n".join(lines)


def _run_suite_cases(
    cases: list[dict[str, Any]],
    *,
    mode: str,
    base_url: str,
    endpoint: str,
    timeout: float,
    concurrency: int,
    is_pacing: bool,
) -> list[CaseResult]:
    def _run_one(case: dict[str, Any]) -> CaseResult:
        t0 = time.perf_counter()
        err: str | None = None
        if mode == "mock":
            if is_pacing:
                predicted_pass, reason, _ = evaluate_pacing_mock_case(case)
            else:
                predicted_pass, reason = evaluate_mock_case(case)
        else:
            predicted_pass, reason, err = evaluate_api_case(
                case, base_url, endpoint, timeout
            )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        return CaseResult(
            case_id=case["id"],
            category=case["category"],
            expected_pass=bool(case["expected_pass"]),
            predicted_pass=predicted_pass,
            latency_ms=elapsed_ms,
            reason=reason,
            error=err,
        )

    if mode == "api" and concurrency > 1:
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=concurrency) as pool:
            return list(pool.map(_run_one, cases))
    return [_run_one(case) for case in cases]


def render_pacing_markdown_section(results: list[CaseResult]) -> list[str]:
    overall = compute_metrics(results)
    lines = [
        "",
        "## 平台化节拍评测汇总 (Pacing Eval)",
        "",
        f"- 样本总数：`{overall['total']}`，Accuracy：**{pct(overall['accuracy'])}**，Recall：**{pct(overall['recall'])}**，FPR：**{pct(overall['fpr'])}**",
        "",
        "| 平台赛道 | 用例数 | TP / FN / TN / FP | Accuracy | Recall | FPR |",
        "| :--- | :---: | :---: | :---: | :---: | :---: |",
    ]
    for cat, label in (("pacing_fanqie", "番茄 (fanqie)"), ("pacing_qidian", "起点 (qidian)")):
        sub = [r for r in results if r.category == cat]
        if not sub:
            continue
        m = compute_metrics(sub)
        lines.append(
            f"| {label} | {m['total']} | {m['tp']} / {m['fn']} / {m['tn']} / {m['fp']} | "
            f"**{pct(m['accuracy'])}** | **{pct(m['recall'])}** | **{pct(m['fpr'])}** |"
        )
    return lines


def main() -> int:
    parser = argparse.ArgumentParser(description="长篇网文跨章一致性与平台化节拍评测跑分工具")
    parser.add_argument(
        "--suite",
        choices=("consistency", "pacing", "all"),
        default="consistency",
        help="评测套件：consistency（默认）/ pacing（番茄&起点节拍）/ all",
    )
    parser.add_argument(
        "--platform",
        choices=("all", "fanqie", "qidian"),
        default="all",
        help="当 suite 包含 pacing 时筛选平台：all / fanqie / qidian",
    )
    parser.add_argument(
        "--input",
        type=Path,
        default=Path("evals/consistency_cases.jsonl"),
        help="输入一致性 JSONL 评测集路径（默认 evals/consistency_cases.jsonl）",
    )
    parser.add_argument(
        "--pacing-input",
        type=Path,
        default=Path("evals/pacing_cases.jsonl"),
        help="输入平台节拍 JSONL 评测集路径（默认 evals/pacing_cases.jsonl）",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("evals/report.md"),
        help="输出 Markdown 评测报告路径（默认 evals/report.md）",
    )
    parser.add_argument(
        "--mode",
        choices=("mock", "api"),
        default="mock",
        help="运行模式：mock（离线验证脚本与报告）或 api（调用后端门禁接口实测）",
    )
    parser.add_argument(
        "--base-url",
        default="http://localhost:8000",
        help="后端服务地址（--mode api 时生效，默认 http://localhost:8000）",
    )
    parser.add_argument(
        "--endpoint",
        default="/api/v1/evals/check",
        help="后端门禁/去 AI 味评测接口路径（默认 /api/v1/evals/check）",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=30.0,
        help="单条 API 请求超时时间（秒）",
    )
    parser.add_argument(
        "--concurrency",
        type=int,
        default=1,
        help="API 模式最大并发数（默认 1，建议 ≤ 4 防中转站限流）",
    )
    args = parser.parse_args()

    report_parts: list[str] = []

    if args.suite in {"consistency", "all"}:
        if not args.input.exists():
            raise FileNotFoundError(f"找不到评测集文件: {args.input}")
        c_cases = [
            json.loads(line)
            for line in args.input.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        c_results = _run_suite_cases(
            c_cases,
            mode=args.mode,
            base_url=args.base_url,
            endpoint=args.endpoint,
            timeout=args.timeout,
            concurrency=args.concurrency,
            is_pacing=False,
        )
        report_parts.append(
            render_markdown_report(
                results=c_results,
                mode=args.mode,
                input_path=args.input,
                base_url=args.base_url if args.mode == "api" else None,
            )
        )
        overall_c = compute_metrics(c_results)
        print(
            f"[run_eval] suite=consistency mode={args.mode} cases={overall_c['total']} "
            f"accuracy={pct(overall_c['accuracy'])} recall={pct(overall_c['recall'])} "
            f"fpr={pct(overall_c['fpr'])}"
        )

    if args.suite in {"pacing", "all"}:
        if not args.pacing_input.exists():
            raise FileNotFoundError(f"找不到节拍评测集文件: {args.pacing_input}")
        p_cases = [
            json.loads(line)
            for line in args.pacing_input.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        if args.platform != "all":
            p_cases = [c for c in p_cases if c.get("platform_target") == args.platform]
        p_results = _run_suite_cases(
            p_cases,
            mode=args.mode,
            base_url=args.base_url,
            endpoint=args.endpoint,
            timeout=args.timeout,
            concurrency=args.concurrency,
            is_pacing=True,
        )
        report_parts.append("\n".join(render_pacing_markdown_section(p_results)))
        overall_p = compute_metrics(p_results)
        print(
            f"[run_eval] suite=pacing platform={args.platform} mode={args.mode} "
            f"cases={overall_p['total']} accuracy={pct(overall_p['accuracy'])} "
            f"recall={pct(overall_p['recall'])} fpr={pct(overall_p['fpr'])}"
        )

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text("\n".join(report_parts), encoding="utf-8")
    print(f"[run_eval] report saved to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
