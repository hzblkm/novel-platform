"""Zero-LLM deterministic continuity hard checks for chapter prose.

Checks three strict continuity rules against chapter-local timeline and the
previous chapter's FactSnapshot:
- timeline_regression: intra-chapter time moving backwards
- counter_regression: X/Y progress/panel counters regressing or countdown mismatch
- state_conflict: locked snapshot facts (e.g. released character detained, age, item count)

Outputs reuse ``paragraph_index`` + ``match_text`` so the frontend can plug
straight into the W6-M1 dashed highlight / locate / zero-jitter replace UI.
"""

from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Any

from app.modules.ledger.models import FactSnapshot
from app.modules.pipeline.deslop import DeslopHit

CONTINUITY_RULES = frozenset(
    {"timeline_regression", "counter_regression", "state_conflict"}
)
PATCH_ALLOWED_RULES = CONTINUITY_RULES | frozenset({"knowledge_leak"})


@dataclass(frozen=True)
class ContinuityHit:
    rule: str
    severity: str
    message: str
    paragraph_index: int
    match_text: str
    snippet: str
    truth: str = ""

    def to_violation(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "rule": self.rule,
            "message": self.message,
            "severity": self.severity,
            "scope": "paragraph",
            "paragraph_index": self.paragraph_index,
            "match_text": self.match_text,
            "snippet": self.snippet,
        }
        if self.truth:
            payload["truth"] = self.truth
        return payload

    def to_deslop_hit(self) -> DeslopHit:
        return DeslopHit(
            rule=self.rule,
            severity=self.severity,
            message=self.message,
            line=self.paragraph_index + 1,
            column=1,
            snippet=self.snippet,
            paragraph_index=self.paragraph_index,
            match_text=self.match_text,
        )


def _split_paragraphs(text: str) -> list[str]:
    """Return non-empty paragraphs aligned with TipTap paragraph_index."""
    return [p.strip() for p in re.split(r"\n+", text or "") if p.strip()]


_CN_DIGIT_MAP: dict[str, int] = {
    "零": 0,
    "〇": 0,
    "一": 1,
    "二": 2,
    "两": 2,
    "三": 3,
    "四": 4,
    "五": 5,
    "六": 6,
    "七": 7,
    "八": 8,
    "九": 9,
}


def _parse_cn_number(token: str) -> int | None:
    s = token.strip()
    if not s:
        return None
    if s.isdigit():
        return int(s)
    if s == "十":
        return 10
    if "十" in s:
        left, _, right = s.partition("十")
        tens = 1 if left == "" else _CN_DIGIT_MAP.get(left)
        ones = 0 if right == "" else _CN_DIGIT_MAP.get(right)
        if tens is None or ones is None:
            return None
        return tens * 10 + ones
    if len(s) == 1:
        return _CN_DIGIT_MAP.get(s)
    # Positional Chinese digits e.g. "零七" -> 7
    if len(s) == 2 and s[0] in ("零", "〇") and s[1] in _CN_DIGIT_MAP:
        return _CN_DIGIT_MAP[s[1]]
    return None


def _parse_minute_part(raw: str) -> int | None:
    s = (raw or "").strip()
    if not s or s == "整":
        return 0
    if s == "半":
        return 30
    if s == "一刻":
        return 15
    if s == "三刻":
        return 45
    s = s.rstrip("分")
    return _parse_cn_number(s)


_COLON_TIME_RE = re.compile(
    r"(?<!\d)(?P<prefix>凌晨|早上|清晨|上午|中午|下午|傍晚|晚上|深夜|夜里)?"
    r"\s*(?P<hour>[01]?\d|2[0-3])[:：](?P<minute>[0-5]\d)(?!\d)"
)
_CN_TIME_RE = re.compile(
    r"(?P<prefix>凌晨|早上|清晨|上午|中午|下午|傍晚|晚上|深夜|夜里)?"
    r"(?P<hour>(?:二十[一二三]?|十[一二三四五六七八九]?|[零〇一二两三四五六七八九]))点"
    r"(?P<minute>[二三四五]?十[一二三四五六七八九]?分?|一刻|三刻|整|半|[零〇][一二三四五六七八九]分?|[一二三四五六七八九]分?)?"
)
_FLASHBACK_HINT_RE = re.compile(
    r"(?:前世|回忆|想起|昨晚|昨天|前天|那天|曾经|当初|倒计时|定时|闹钟|排期|约定|截止|之前|此前|那时|原本)"
)
_QUOTED_SPAN_RE = re.compile(r"“([^”]*)”|「([^」]*)」")
_DEADLINE_QUOTE_RE = re.compile(
    r"(?:离.{0,8}(?:还差|还有|剩)|还差|还有|只剩|不到|截止|期限|约定|准时|按时|等到|赶在|"
    r"之前|以前|前(?![往进])|换锁|锁一换|一换|锁门|关门|动手|开锁|交出|见面|开门|算账|清算|"
    r"就.{0,4}(?:换|锁|关|走|杀|来|断|停|收))"
)


def _is_quoted_deadline(para: str, start: int, end: int) -> bool:
    """Return True if [start, end) lies inside Chinese quotes expressing a spoken deadline/threat."""
    for qm in _QUOTED_SPAN_RE.finditer(para):
        if qm.start() <= start and end <= qm.end():
            quote_text = qm.group(1) if qm.group(1) is not None else (qm.group(2) or "")
            if _DEADLINE_QUOTE_RE.search(quote_text):
                return True
    return False


def _normalize_hour(hour: int, prefix: str) -> int:
    if prefix in ("下午", "傍晚", "晚上") and 1 <= hour <= 11:
        return hour + 12
    if prefix in ("深夜", "夜里") and 7 <= hour <= 11:
        return hour + 12
    if prefix == "凌晨" and hour == 12:
        return 0
    return hour


def _extract_times_from_para(para: str) -> list[tuple[int, int, str]]:
    """Return list of (start_pos, total_minutes, raw_match) sorted by position."""
    found: list[tuple[int, int, str]] = []
    occupied: list[tuple[int, int]] = []

    for m in _COLON_TIME_RE.finditer(para):
        prefix = m.group("prefix") or ""
        hour = int(m.group("hour"))
        minute = int(m.group("minute"))
        hour = _normalize_hour(hour, prefix)
        found.append((m.start(), hour * 60 + minute, m.group(0).strip()))
        occupied.append((m.start(), m.end()))

    for m in _CN_TIME_RE.finditer(para):
        if any(not (m.end() <= s or m.start() >= e) for s, e in occupied):
            continue
        raw_hour = m.group("hour") or ""
        hour = _parse_cn_number(raw_hour)
        if hour is None or hour > 23:
            continue
        raw_min = m.group("minute")
        # Require explicit minute/整/半 or prefix to avoid false positives like "三点建议"
        prefix = m.group("prefix") or ""
        if not raw_min and not prefix:
            continue
        minute = _parse_minute_part(raw_min) if raw_min else 0
        if minute is None or minute > 59:
            continue
        hour = _normalize_hour(hour, prefix)
        found.append((m.start(), hour * 60 + minute, m.group(0).strip()))

    found.sort(key=lambda x: x[0])
    return found


def _snippet_around(para: str, match_text: str, radius: int = 18) -> str:
    idx = para.find(match_text)
    if idx == -1:
        return para[: radius * 2].strip()
    start = max(0, idx - radius)
    end = min(len(para), idx + len(match_text) + radius)
    return para[start:end].strip()


def _format_minutes(total: int) -> str:
    return f"{total // 60:02d}:{total % 60:02d}"


def check_timeline_regression(paragraphs: list[str]) -> list[ContinuityHit]:
    hits: list[ContinuityHit] = []
    max_minutes: int | None = None
    max_label = ""
    max_para_idx = -1

    for p_idx, para in enumerate(paragraphs):
        times = _extract_times_from_para(para)
        for pos, curr_min, raw_text in times:
            ctx_before = para[max(0, pos - 16) : pos]
            if _FLASHBACK_HINT_RE.search(ctx_before):
                continue
            if _is_quoted_deadline(para, pos, pos + len(raw_text)):
                continue

            if max_minutes is None:
                max_minutes = curr_min
                max_label = raw_text
                max_para_idx = p_idx
                continue

            if curr_min > max_minutes:
                max_minutes = curr_min
                max_label = raw_text
                max_para_idx = p_idx
                continue

            if curr_min < max_minutes:
                diff = max_minutes - curr_min
                # Normal midnight rollover: e.g. 23:50 -> 00:10
                if max_minutes >= 20 * 60 and curr_min <= 6 * 60:
                    max_minutes = curr_min
                    max_label = raw_text
                    max_para_idx = p_idx
                    continue
                # Flag intra-chapter backwards jumps up to 6 hours
                if 1 <= diff <= 6 * 60:
                    truth = f"前文（第 {max_para_idx + 1} 段）时刻已推进至「{max_label}」（{_format_minutes(max_minutes)}）"
                    hits.append(
                        ContinuityHit(
                            rule="timeline_regression",
                            severity="error",
                            message=(
                                f"章内时间倒流：前文已到「{max_label}」（{_format_minutes(max_minutes)}），"
                                f"此处出现「{raw_text}」（{_format_minutes(curr_min)}）"
                            ),
                            paragraph_index=p_idx,
                            match_text=raw_text,
                            snippet=_snippet_around(para, raw_text),
                            truth=truth,
                        )
                    )
    return hits


_RATIO_RE = re.compile(
    r"(?P<label>[\u4e00-\u9fa5A-Za-z0-9]{2,12})\s*(?:进度|条件|达成|完成|[:：])?\s*"
    r"(?P<cur>\d{1,3})\s*/\s*(?P<total>\d{1,3})"
)
_BARE_RATIO_RE = re.compile(r"(?<!\d)(?P<cur>\d{1,3})\s*/\s*(?P<total>\d{1,3})(?!\d)")
_GENERIC_STOP = frozenset({"进度", "条件", "完成", "达成", "解锁", "次数", "阶段", "当前", "已经", "依然"})


def _cjk_bigrams(text: str) -> set[str]:
    clean = re.sub(r"[^\u4e00-\u9fa5]", "", text)
    if len(clean) < 2:
        return {clean} if clean else set()
    return {clean[i : i + 2] for i in range(len(clean) - 1)}


def _extract_snapshot_counters(snapshot: FactSnapshot) -> list[tuple[str, int, int, str]]:
    """Return list of (label_context, cur, total, source_text)."""
    blobs: list[str] = []
    for name, cs in snapshot.character_states.items():
        if "{" in name or '"' in name:
            continue
        for field_val in (cs.realm, cs.key_event, cs.psychological):
            if field_val and "/" in field_val:
                blobs.append(f"{name} {field_val}")
    for dl_k, dl_v in snapshot.deadline_constraints.items():
        for field_val in (dl_v.trigger, dl_v.due_at):
            if field_val and "/" in field_val:
                blobs.append(f"{dl_k} {field_val}")
    for o_k, o_v in snapshot.oath_constraints.items():
        if o_v.conditions and "/" in o_v.conditions:
            blobs.append(f"{o_k} {o_v.conditions}")
    for pn_k, pn_v in snapshot.plot_nodes.items():
        if pn_v.summary and "/" in pn_v.summary:
            blobs.append(f"{pn_k} {pn_v.summary}")

    counters: list[tuple[str, int, int, str]] = []
    seen: set[tuple[str, int, int]] = set()
    for blob in blobs:
        for m in _RATIO_RE.finditer(blob):
            label = m.group("label").strip()
            cur = int(m.group("cur"))
            total = int(m.group("total"))
            if total <= 0 or cur > total:
                continue
            key = (label, cur, total)
            if key not in seen:
                seen.add(key)
                counters.append((label, cur, total, m.group(0).strip()))
    return counters


_DATE_TIME_RE = re.compile(
    r"(?P<month>\d{1,2})月(?P<day>\d{1,2})日\s*(?:凌晨|早上|清晨|上午|中午|下午|傍晚|晚上|深夜)?"
    r"\s*(?P<hour>\d{1,2})[:：](?P<minute>\d{2})"
)
_COUNTDOWN_RE = re.compile(
    r"倒计时\s*(?:约\s*)?(?P<h>\d{1,4})(?:[:：](?P<m>\d{2})(?:[:：]\d{2})?|\s*小时)"
)


def _extract_countdown_anchor(snapshot: FactSnapshot) -> tuple[int, int, int, int, float, str] | None:
    """Return (month, day, hour, minute, remaining_hours, raw_source) if available."""
    texts: list[str] = []
    for o_v in snapshot.oath_constraints.values():
        if o_v.conditions:
            texts.append(o_v.conditions)
    for dl_v in snapshot.deadline_constraints.values():
        texts.append(f"{dl_v.trigger} {dl_v.due_at}")
    for tl in snapshot.timeline:
        texts.append(f"{tl.period} {tl.event}")

    for txt in texts:
        m_dt = _DATE_TIME_RE.search(txt)
        m_cd = _COUNTDOWN_RE.search(txt)
        if m_dt and m_cd:
            rem_h = float(m_cd.group("h")) + (float(m_cd.group("m") or 0) / 60.0)
            return (
                int(m_dt.group("month")),
                int(m_dt.group("day")),
                int(m_dt.group("hour")),
                int(m_dt.group("minute")),
                rem_h,
                f"{m_dt.group(0)} 倒计时 {m_cd.group('h')}小时",
            )
    return None


def _approx_hours_between(
    m1: int, d1: int, h1: int, min1: int, m2: int, d2: int, h2: int, min2: int
) -> float | None:
    if m1 != m2:
        return None
    t1 = d1 * 24.0 + h1 + min1 / 60.0
    t2 = d2 * 24.0 + h2 + min2 / 60.0
    return t2 - t1


def check_counter_regression(
    paragraphs: list[str], snapshot: FactSnapshot | None
) -> list[ContinuityHit]:
    if snapshot is None:
        return []
    hits: list[ContinuityHit] = []
    snap_counters = _extract_snapshot_counters(snapshot)

    for p_idx, para in enumerate(paragraphs):
        # 1) X/Y counter regression
        if snap_counters and "/" in para:
            for m in _RATIO_RE.finditer(para):
                raw_match = m.group(0).strip()
                label = m.group("label").strip()
                cur = int(m.group("cur"))
                total = int(m.group("total"))
                if total <= 0 or cur > total:
                    continue
                label_bg = _cjk_bigrams(label) - _GENERIC_STOP
                # Match against snapshot counters with same total and lower cur
                for s_label, s_cur, s_total, s_raw in snap_counters:
                    if s_total != total or cur >= s_cur:
                        continue
                    s_bg = _cjk_bigrams(s_label) - _GENERIC_STOP
                    # Also check surrounding 24 chars for broader context match
                    win_bg = _cjk_bigrams(para[max(0, m.start() - 20) : m.end() + 10])
                    if (
                        label in s_label
                        or s_label in label
                        or (label_bg and s_bg and (label_bg & s_bg))
                        or (s_bg and (s_bg & win_bg))
                        or (total == s_total and s_cur == s_total and cur < s_cur and any(k in para for k in ("压制", "解锁", "面板", "进度", "条件")))
                    ):
                        truth = f"上一章快照记录：{s_raw}（当前章节为 {cur}/{total}，计数回退）"
                        hits.append(
                            ContinuityHit(
                                rule="counter_regression",
                                severity="error",
                                message=(
                                    f"进度/面板计数回退：上一章已达「{s_raw}」，"
                                    f"本章出现「{raw_match}」（{s_cur}/{s_total} → {cur}/{total}）"
                                ),
                                paragraph_index=p_idx,
                                match_text=raw_match,
                                snippet=_snippet_around(para, raw_match),
                                truth=truth,
                            )
                        )
                        break

        # 2) Countdown vs date delta consistency
        anchor = _extract_countdown_anchor(snapshot)
        if anchor is not None and "倒计时" in para:
            a_m, a_d, a_h, a_min, a_rem, a_raw = anchor
            m_dt = _DATE_TIME_RE.search(para)
            m_cd = _COUNTDOWN_RE.search(para)
            if m_dt and m_cd:
                delta_h = _approx_hours_between(
                    a_m, a_d, a_h, a_min,
                    int(m_dt.group("month")),
                    int(m_dt.group("day")),
                    int(m_dt.group("hour")),
                    int(m_dt.group("minute")),
                )
                if delta_h is not None:
                    expected_rem = a_rem - delta_h
                    actual_rem = float(m_cd.group("h")) + (float(m_cd.group("m") or 0) / 60.0)
                    if abs(actual_rem - expected_rem) > 4.0:
                        raw_match = m_cd.group(0).strip()
                        truth = (
                            f"上一章锚点「{a_raw}」，按日期推算至 {m_dt.group(0)} "
                            f"剩余约 {expected_rem:.1f} 小时"
                        )
                        hits.append(
                            ContinuityHit(
                                rule="counter_regression",
                                severity="warning",
                                message=(
                                    f"倒计时差值与日期不符：按上一章推算应剩约 {expected_rem:.1f} 小时，"
                                    f"本章写为「{raw_match}」"
                                ),
                                paragraph_index=p_idx,
                                match_text=raw_match,
                                snippet=_snippet_around(para, raw_match),
                                truth=truth,
                            )
                        )
    return hits


_RELEASED_RE = re.compile(r"(?:获释|已释放|被释放|放了|已放|放回|重获自由)")
_DETAINED_RE = re.compile(r"(?:关在|锁在|囚禁|押在|绑在|关押|扣押|锁进|关进)")
_DEAD_RE = re.compile(r"(?:已死|身亡|阵亡|毙命|被杀|死亡)")
_AGE_RE = re.compile(r"(\d{1,3})\s*岁")
_ITEM_COUNT_RE = re.compile(
    r"(?:仅剩|只剩|共|总共|一共|剩下|剩余)\s*(\d{1,2})\s*(?:块|枚|张|件|把|个)\s*([\u4e00-\u9fa5]{2,8})"
)


def _split_sentences(para: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[。！？!?；;])", para) if s.strip()]


def check_state_conflict(
    paragraphs: list[str], snapshot: FactSnapshot | None
) -> list[ContinuityHit]:
    if snapshot is None:
        return []
    hits: list[ContinuityHit] = []

    released_chars: dict[str, str] = {}
    dead_chars: dict[str, str] = {}
    char_ages: dict[str, tuple[int, str]] = {}

    for name, cs in snapshot.character_states.items():
        clean_name = name.strip()
        if not clean_name or "{" in clean_name or '"' in clean_name or len(clean_name) > 8:
            continue
        blob = " ".join([cs.realm or "", cs.psychological or "", cs.key_event or ""])
        if _RELEASED_RE.search(blob):
            released_chars[clean_name] = (cs.key_event or cs.psychological or "已获释")[:80]
        if _DEAD_RE.search(blob):
            dead_chars[clean_name] = (cs.key_event or cs.psychological or "已死亡")[:80]
        m_age = _AGE_RE.search(blob)
        if m_age:
            char_ages[clean_name] = (int(m_age.group(1)), m_age.group(0))

    # Extract locked item counts if stated in snapshot
    locked_items: dict[str, tuple[int, str]] = {}
    for item_name, item_state in snapshot.item_states.items():
        m_cnt = _ITEM_COUNT_RE.search(item_state.status or "")
        if m_cnt:
            locked_items[m_cnt.group(2)] = (int(m_cnt.group(1)), m_cnt.group(0))

    for p_idx, para in enumerate(paragraphs):
        sentences = _split_sentences(para) or [para]
        for sent in sentences:
            # 1) Released character shown detained/locked
            for name, truth_note in released_chars.items():
                if name in sent:
                    m_det = _DETAINED_RE.search(sent)
                    if m_det and not re.search(r"(?:曾|之前|上次|以为|假装|重新抓|再次抓|又被)", sent):
                        # Include short target phrase after detention verb if present
                        m_ext = re.search(
                            rf"{re.escape(m_det.group(0))}[\u4e00-\u9fa5A-Za-z0-9]{{0,6}}", sent
                        )
                        match_text = m_ext.group(0) if m_ext else m_det.group(0)
                        hits.append(
                            ContinuityHit(
                                rule="state_conflict",
                                severity="error",
                                message=(
                                    f"角色状态冲突：上一章快照显示「{name}」已获释/释放，"
                                    f"本章却写其「{match_text}」"
                                ),
                                paragraph_index=p_idx,
                                match_text=match_text,
                                snippet=_snippet_around(para, match_text),
                                truth=f"{name} 上一章状态：{truth_note}",
                            )
                        )

            # 2) Dead character appearing outside flashback
            for name, truth_note in dead_chars.items():
                if name in sent and not _FLASHBACK_HINT_RE.search(sent):
                    hits.append(
                        ContinuityHit(
                            rule="state_conflict",
                            severity="error",
                            message=f"已死角色冲突：上一章快照显示「{name}」已死亡，本章非回忆语境出现",
                            paragraph_index=p_idx,
                            match_text=name,
                            snippet=_snippet_around(para, name),
                            truth=f"{name} 上一章状态：{truth_note}",
                        )
                    )

            # 3) Character age conflict
            for name, (prev_age, prev_raw) in char_ages.items():
                if name in sent:
                    for m_age in _AGE_RE.finditer(sent):
                        curr_age = int(m_age.group(1))
                        if curr_age != prev_age and abs(curr_age - prev_age) >= 1:
                            hits.append(
                                ContinuityHit(
                                    rule="state_conflict",
                                    severity="error",
                                    message=(
                                        f"角色年龄冲突：「{name}」上一章为「{prev_raw}」，"
                                        f"本章出现「{m_age.group(0)}」"
                                    ),
                                    paragraph_index=p_idx,
                                    match_text=m_age.group(0),
                                    snippet=_snippet_around(para, m_age.group(0)),
                                    truth=f"{name} 上一章记录年龄：{prev_raw}",
                                )
                            )

            # 4) Locked item total count exceeded
            for item_kw, (max_cnt, raw_truth) in locked_items.items():
                if item_kw in sent:
                    for m_cnt in _ITEM_COUNT_RE.finditer(sent):
                        if m_cnt.group(2) == item_kw and int(m_cnt.group(1)) > max_cnt:
                            hits.append(
                                ContinuityHit(
                                    rule="state_conflict",
                                    severity="warning",
                                    message=(
                                        f"核心道具总数冲突：上一章记录「{raw_truth}」，"
                                        f"本章出现「{m_cnt.group(0)}」"
                                    ),
                                    paragraph_index=p_idx,
                                    match_text=m_cnt.group(0),
                                    snippet=_snippet_around(para, m_cnt.group(0)),
                                    truth=f"上一章道具记录：{raw_truth}",
                                )
                            )
    return hits


def scan_continuity(
    text: str,
    previous_snapshot: FactSnapshot | None = None,
) -> list[ContinuityHit]:
    """Run all zero-LLM continuity hard checks on clean chapter prose."""
    paragraphs = _split_paragraphs(text)
    if not paragraphs:
        return []
    hits: list[ContinuityHit] = []
    hits.extend(check_timeline_regression(paragraphs))
    hits.extend(check_counter_regression(paragraphs, previous_snapshot))
    hits.extend(check_state_conflict(paragraphs, previous_snapshot))
    return hits


def extract_bounded_window(
    text: str,
    paragraph_index: int,
    match_text: str = "",
    *,
    sentences_each_side: int = 2,
) -> str:
    """Return ONLY the conflict sentence plus up to 2 sentences before and after.

    Never returns the full chapter so local patch LLM calls stay fast and bounded.
    """
    paragraphs = _split_paragraphs(text)
    if not paragraphs:
        return ""
    p_idx = max(0, min(paragraph_index, len(paragraphs) - 1))

    # Build sentence list anchored to paragraph indices
    all_sents: list[tuple[int, str]] = []
    for i, para in enumerate(paragraphs):
        sents = _split_sentences(para) or [para]
        for s in sents:
            all_sents.append((i, s))

    target_idx = -1
    if match_text:
        for idx, (i, s) in enumerate(all_sents):
            if i == p_idx and match_text in s:
                target_idx = idx
                break
        if target_idx == -1:
            for idx, (_, s) in enumerate(all_sents):
                if match_text in s:
                    target_idx = idx
                    break
    if target_idx == -1:
        for idx, (i, _) in enumerate(all_sents):
            if i == p_idx:
                target_idx = idx
                break
    if target_idx == -1:
        return ""

    start = max(0, target_idx - sentences_each_side)
    end = min(len(all_sents), target_idx + sentences_each_side + 1)
    return "".join(s for _, s in all_sents[start:end]).strip()


def split_bounded_excerpt(
    text: str,
    paragraph_index: int,
    match_text: str,
    *,
    radius: int = 60,
) -> tuple[str, str, str]:
    """Split a bounded window around ``match_text`` into (before, hit, after)."""
    paragraphs = _split_paragraphs(text)
    if not paragraphs:
        return "", (match_text or "").strip()[:160], ""
    p_idx = max(0, min(paragraph_index, len(paragraphs) - 1))
    para = paragraphs[p_idx]
    needle = (match_text or "").strip()
    if needle:
        pos = para.find(needle)
        if pos != -1:
            before = para[max(0, pos - radius) : pos].strip()
            after = para[pos + len(needle) : pos + len(needle) + radius].strip()
            return before, needle[:160], after
    # Fallback to bounded window centered in paragraph
    if not needle:
        return "", para[:160].strip(), para[160 : 160 + radius].strip()
    return "", needle[:160], ""


def infer_ledger_path(hit: ContinuityHit) -> str:
    """Map a ContinuityHit to a canonical ledger_path string."""
    if hit.rule == "timeline_regression":
        return "dim:01"
    if hit.rule == "counter_regression":
        return "dim:06"
    if hit.rule == "state_conflict":
        m = re.search(r"「([^」]{1,16})」", hit.message or "")
        if m:
            return f"entity:{m.group(1)}"
        return "dim:04"
    return hit.rule


async def persist_continuity_hits(
    store: Any,
    *,
    workspace_id: str,
    user_id: str,
    book_id: str,
    chapter_num: int,
    text: str,
    hits: list[ContinuityHit],
    source: str = "continuity",
    workflow_id: str | None = None,
) -> list[dict[str, Any]]:
    """Persist detected continuity hits into pending_confirmations without mutating ledger."""
    if not hits:
        return []
    from app.modules.ledger.pending import create_pending_confirmation

    saved: list[dict[str, Any]] = []
    for hit in hits:
        before, hit_txt, after = split_bounded_excerpt(
            text, hit.paragraph_index, hit.match_text
        )
        ledger_path = infer_ledger_path(hit)
        row = await create_pending_confirmation(
            store,
            workspace_id=workspace_id,
            user_id=user_id,
            book_id=book_id,
            chapter_num=chapter_num,
            source=source,
            conflict_type=hit.rule,
            ledger_path=ledger_path,
            ledger_truth={
                "summary": hit.truth or hit.message,
                "rule": hit.rule,
                "paragraph_index": hit.paragraph_index,
                "match_text": hit.match_text,
            },
            paragraph_index=hit.paragraph_index,
            excerpt_before=before,
            excerpt_hit=hit_txt or hit.snippet,
            excerpt_after=after,
            message=hit.message,
            severity=hit.severity,
            workflow_id=workflow_id,
            locked_entity=None,
        )
        saved.append(row)
    return saved
