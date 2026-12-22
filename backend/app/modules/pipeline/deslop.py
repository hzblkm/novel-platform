"""Layer 1 deterministic de-AI-flavor scanner.

Signal taxonomy and comparison corpus follow oh-story-claudecode (MIT),
re-implemented in Python. See THIRD_PARTY_NOTICES.md. No JS source is copied.
"""

from dataclasses import dataclass, field
import re
from typing import Any, Callable, Sequence

REVIEW_REQUIRED = "review_required"
ADVISORY = "advisory"


@dataclass(frozen=True)
class DeslopHit:
    rule: str
    severity: str
    message: str
    line: int
    column: int
    snippet: str
    paragraph_index: int = 0
    match_text: str = ""


@dataclass(frozen=True)
class Signal:
    rule: str
    severity: str
    message: str
    pattern: str | None = None
    threshold: int = 1
    checker: str = "regex"


# 29 categories from the documented oh-story-claudecode signal index.
SIGNALS: tuple[Signal, ...] = (
    Signal("not-is-comparison", ADVISORY, "高频 AI 对比句式；删掉否定铺垫，直接写后项", r"不是[^。！？\n]{1,20}，而是[^。！？\n]{1,30}"),
    Signal("reverse-not-is", REVIEW_REQUIRED, "反向否定铺垫；直接写结论", r"并非[^。！？\n]{1,20}，而是|与其说[^。！？\n]{1,20}，不如说"),
    Signal(
        "negation-parade",
        ADVISORY,
        "三连否定排比；删掉否定清单，直接写现场",
        r"没有[^。！？\n]{1,15}[，、]没有[^。！？\n]{1,15}[，、](?:也没有|更没有|没有)|不是[^。！？\n]{1,15}[，、]不是[^。！？\n]{1,15}[，、]甚至不是",
    ),
    Signal("negation-pair-tic", REVIEW_REQUIRED, "没有 X，只有 Z 模板；直接写现场", r"没有[^。！？\n]{1,15}，只有"),
    Signal("voice-contrast", ADVISORY, "音量反差腔；删铺垫写台词分量", r"声音(?:不大|不高)[^。！？\n]{0,10}(?:却|但)"),
    Signal("em-dash", ADVISORY, "破折号过密；改标点", r"——", threshold=3),
    Signal("ellipsis-density-tic", ADVISORY, "省略号刷屏", r"……", threshold=3),
    Signal("exclamation-density-tic", ADVISORY, "感叹号过密，只留情绪高潮", r"！", threshold=3),
    Signal("trailer-ending", REVIEW_REQUIRED, "预告式总结收尾；结尾停在具体动作或台词", r"才刚刚开始|没人知道|正朝着[^。！？\n]{0,20}压了过去"),
    Signal("trailer-summary", REVIEW_REQUIRED, "命运/注定式升华；删空洞总结", r"注定|终将|即将掀起|命运的安排"),
    Signal("formulaic-parallelism", ADVISORY, "工整栏目式排比；改自然口语", r"首先[^。！？\n]{0,30}其次|一方面[^。！？\n]{0,40}另一方面"),
    Signal("quote-emphasis-tic", ADVISORY, "滥加引号强调", r"[\"“][^\"”]{1,8}[\"”]", threshold=3),
    Signal(
        "cliche-density-tic",
        ADVISORY,
        "高危 AI 套词扎堆",
        r"空气仿佛凝固|嘴角[^。！？\n]{0,8}勾起[^。！？\n]{0,8}弧度|蓄势待发的猎豹|这一切的一切|命运齿轮|前所未有的风暴|深吸了?一口气|声音低沉而富有磁性|从某种意义上来说|不仅仅[^。！？\n]{0,20}更是|精准、冷酷、毫不留情|在这个弱肉强食|近乎残忍|无声[^。！？\n]{0,8}默契|沉默像一张无形的网|几分戏谑|如潮水般涌遍|打破了某种无形的枷锁|心跳不由自主地漏了一拍|惊天阴谋|千言万语都显得苍白无力|镌刻在灵魂深处|首先，必须明确的是|值得一提|如果你仔细观察|仿佛|一丝|缓缓|微微",
        threshold=2,
    ),
    Signal("metaphor-density-tic", ADVISORY, "比喻扎堆", r"仿佛|宛如|像是|犹如", threshold=3),
    Signal("dramatic-cliche-tic", ADVISORY, "戏剧化套式反应", r"瞳孔一缩|心头一震|眼底闪过|如遭雷击"),
    Signal("romance-cliche-tic", ADVISORY, "女频油腻套路", r"壁咚|喉结滚动|眸色一暗|空气发烫|小女人还想跑"),
    Signal("stock-reaction-tic", ADVISORY, "模板化反应", r"倒吸一口凉气|脸色一白|瞳孔猛地一缩|整个人愣在原地"),
    Signal("micro-action-tic", ADVISORY, "无功能微动作", r"微微皱眉|轻轻点头|嘴角勾起|手指轻敲"),
    Signal("action-list-tic", ADVISORY, "动作流水账", r"先[^。！？\n]{0,10}接着[^。！？\n]{0,10}然后"),
    Signal("short-plastic-reaction-tic", ADVISORY, "塑料式短反应", r"(?:他|她)愣住了|两人对视一眼"),
    Signal("idle-prop-decoration-tic", ADVISORY, "无功能环境摆设", r"骨瓷杯|玻璃幕墙|阳光透过|材质穿搭"),
    Signal("period-stutter", ADVISORY, "短句连刷造成碎句", r"[^。！？\n]{1,4}。\s*[^。！？\n]{1,4}。", threshold=2),
    Signal("overcompressed-prose-tic", ADVISORY, "过度压缩的纯动作碎句", r"[^。！？\n]{1,4}。", threshold=4),
    Signal("low-connective-density-tic", ADVISORY, "缺口语因果连接", r"因为|所以|但是|于是|不过", threshold=1, checker="low_connective"),
    Signal("staccato-paragraph-tic", ADVISORY, "一行一句的均匀碎段", r"", threshold=3, checker="staccato"),
    Signal("long-paragraph", ADVISORY, "段落过长，按镜头断段", r"", threshold=500, checker="long_paragraph"),
    Signal("abstract-summary-tic", ADVISORY, "空泛总结句", r"总之|总而言之|可以说|归根结底|在这个[^。！？\n]{1,12}世界里"),
    Signal("reasoning-chain-tic", ADVISORY, "公文推导腔", r"因为[^。！？\n]{1,30}所以[^。！？\n]{1,30}"),
    Signal("system-notice-formality-tic", ADVISORY, "系统提示语气过硬", r"【系统提示】|检测到[^。！？\n]{0,20}|任务完成"),
)


def _position(text: str, index: int) -> tuple[int, int]:
    before = text[:index]
    line = before.count("\n") + 1
    column = index - before.rfind("\n")
    return line, column


def _paragraph_bounds_and_index(text: str, index: int) -> tuple[int, int, int]:
    """Return (paragraph_index, para_start, para_end) aligned with TipTap non-empty paragraphs."""
    para_idx = 0
    for match in re.finditer(r"[^\n]+", text):
        raw_seg = match.group(0)
        if not raw_seg.strip():
            continue
        start, end = match.span()
        if start <= index <= end:
            return para_idx, start, end
        if index < start:
            return para_idx, start, end
        para_idx += 1
    return max(0, para_idx - 1), 0, len(text)


def _hit(signal: Signal, text: str, index: int, match_text: str) -> DeslopHit:
    line, column = _position(text, index)
    para_idx, para_start, para_end = _paragraph_bounds_and_index(text, index)
    # Keep snippet strictly inside the same paragraph so TipTap inline Decoration matches 100%
    win_start = max(para_start, index - 12)
    win_end = min(para_end, index + len(match_text) + 12)
    same_para_snippet = text[win_start:win_end].strip()
    exact_match = match_text.split("\n", 1)[0].strip()
    if len(exact_match) < 4 and same_para_snippet:
        exact_match = same_para_snippet
    return DeslopHit(
        rule=signal.rule,
        severity=signal.severity,
        message=signal.message,
        line=line,
        column=column,
        snippet=same_para_snippet or exact_match,
        paragraph_index=para_idx,
        match_text=exact_match or same_para_snippet,
    )


def scan_deslop(text: str) -> list[DeslopHit]:
    hits: list[DeslopHit] = []
    for signal in SIGNALS:
        if signal.checker == "regex":
            matches = list(re.finditer(signal.pattern or "", text))
            if not matches:
                continue
            if len(matches) < signal.threshold:
                continue
            selected = matches[:3] if signal.threshold == 1 else matches[:1]
            for match in selected:
                hits.append(_hit(signal, text, match.start(), match.group(0)))
        elif signal.checker == "low_connective":
            if len(text) >= 200 and len(re.findall(signal.pattern or "", text)) == 0:
                hits.append(_hit(signal, text, 0, text[:20]))
        elif signal.checker == "staccato":
            short = [p for p in re.split(r"\n\s*\n", text) if 0 < len(p.strip()) < 12]
            if len(short) >= signal.threshold:
                hits.append(_hit(signal, text, 0, short[0]))
        elif signal.checker == "long_paragraph":
            for paragraph in re.split(r"\n\s*\n", text):
                if len(paragraph) >= signal.threshold:
                    index = text.find(paragraph)
                    hits.append(_hit(signal, text, index, paragraph[:20]))
                    break
    return hits


def by_severity(hits: list[DeslopHit], severity: str) -> list[DeslopHit]:
    return [hit for hit in hits if hit.severity == severity]


def signal_names() -> tuple[str, ...]:
    return tuple(signal.rule for signal in SIGNALS)


_PROFILE_DIALOGUE_RE = re.compile(r"(?:“[^”]*”|「[^」]*」|\"[^\"]*\")")
_PROFILE_NON_SPACE_RE = re.compile(r"\S")


@dataclass(frozen=True)
class ProfileStyleMetrics:
    char_count: int
    paragraph_count: int
    avg_paragraph_chars: float
    dialogue_ratio: float
    exposition_ratio: float
    banned_hits: tuple[str, ...]
    banned_hit_count: int
    should_mark_style_dirty: bool
    violations: tuple[str, ...] = field(default_factory=tuple)


def scan_profile_style_metrics(
    text: str,
    *,
    full_banned_phrases: Sequence[str],
    chapter_rhythm: dict[str, Any] | None = None,
) -> ProfileStyleMetrics:
    """Zero-LLM deterministic rule scanner against full banned lexicon & chapter rhythm metrics."""
    body = text.strip()
    total_chars = len(_PROFILE_NON_SPACE_RE.findall(body))
    paragraphs = [p.strip() for p in re.split(r"\n+", body) if p.strip()]
    para_count = max(1, len(paragraphs)) if body else 0
    avg_para_chars = round(total_chars / para_count, 2) if para_count else 0.0

    dialogue_chars = sum(
        len(_PROFILE_NON_SPACE_RE.findall(m)) for m in _PROFILE_DIALOGUE_RE.findall(body)
    )
    dialogue_ratio = round(min(1.0, dialogue_chars / max(1, total_chars)), 4) if total_chars else 0.0

    expo_chars = 0
    for para in paragraphs:
        has_dialogue = bool(_PROFILE_DIALOGUE_RE.search(para))
        para_len = len(_PROFILE_NON_SPACE_RE.findall(para))
        if not has_dialogue and para_len >= 100:
            expo_chars += para_len
    exposition_ratio = round(min(1.0, expo_chars / max(1, total_chars)), 4) if total_chars else 0.0

    matched: list[str] = []
    hit_count = 0
    for phrase in full_banned_phrases:
        cleaned = str(phrase or "").strip()
        if not cleaned:
            continue
        cnt = body.count(cleaned)
        if cnt > 0:
            hit_count += cnt
            matched.append(cleaned)

    rhythm = chapter_rhythm or {}
    max_para_limit = int(rhythm.get("max_avg_paragraph_chars") or 120)
    min_dialogue = float(rhythm.get("min_dialogue_ratio") or 0.25)
    max_expo = float(rhythm.get("max_exposition_ratio") or 0.25)

    violations: list[str] = []
    if hit_count >= 2:
        violations.append(
            f"命中完整禁用词库 {hit_count} 处（{', '.join(matched[:4])}），触发自动文风修复标记"
        )
    if total_chars >= 200 and avg_para_chars > max_para_limit * 1.25:
        violations.append(
            f"段均字数 {avg_para_chars:.0f} 字超过上限阈值 {round(max_para_limit * 1.25)} 字"
        )
    if total_chars >= 300 and dialogue_ratio < min_dialogue * 0.6:
        violations.append(
            f"对话占比 {round(dialogue_ratio * 100, 1)}% 低于策略要求（≥{round(min_dialogue * 100)}%）"
        )
    if total_chars >= 300 and exposition_ratio > max_expo * 1.35:
        violations.append(
            f"纯说明性长段占比 {round(exposition_ratio * 100, 1)}% 过高（阈值 {round(max_expo * 135, 1)}%）"
        )

    return ProfileStyleMetrics(
        char_count=total_chars,
        paragraph_count=para_count,
        avg_paragraph_chars=avg_para_chars,
        dialogue_ratio=dialogue_ratio,
        exposition_ratio=exposition_ratio,
        banned_hits=tuple(matched),
        banned_hit_count=hit_count,
        should_mark_style_dirty=bool(violations),
        violations=tuple(violations),
    )


# --- W6-M3: Cross-chapter 12-char N-gram repetition & rewrite quantitative guards ---

_DEFAULT_TEMPLATE_IGNORE_TERMS: tuple[str, ...] = (
    "规则残响",
    "灵气潮汐倒计时",
    "灵气潮汐",
    "首次实体重构",
    "规则残响面板",
    "系统提示",
    "属性面板",
    "当前权限",
    "再生障碍性贫血",
    "青狼武道馆",
    "幸福里",
)
_SHORT_DIALOGUE_RE = re.compile(r"(?:“[^”]{1,16}”|「[^」]{1,16}」|\"[^\"]{1,16}\")")
_PUNCT_WS_RE = re.compile(r"[\s，。！？；：、…—\-·“”‘’\"'（）()【】\[\]《》<>.,!?;:~`*_#]+")


def _strip_for_repetition(text: str, ignore_terms: Sequence[str]) -> str:
    """Remove short common dialogues, panel/entity templates and punctuation before N-gram scan."""
    cleaned = _SHORT_DIALOGUE_RE.sub("", text)
    for term in ignore_terms:
        t = str(term or "").strip()
        if len(t) >= 2:
            cleaned = cleaned.replace(t, "")
    return _PUNCT_WS_RE.sub("", cleaned)


def scan_cross_chapter_repetition(
    current_text: str,
    prev_chapters: Sequence[str],
    *,
    ngram: int = 12,
    extra_ignore_terms: Sequence[str] | None = None,
    max_hits: int = 5,
) -> list[DeslopHit]:
    """Detect >= 12-char verbatim sentence repetition against previous 3 chapters.

    Skips pure punctuation, character/system panel template phrases and short dialogues
    (<= 16 chars inside quotes) to avoid false positives.
    """
    if not current_text.strip() or not prev_chapters or ngram < 6:
        return []
    ignore_terms = list(_DEFAULT_TEMPLATE_IGNORE_TERMS)
    if extra_ignore_terms:
        ignore_terms.extend(str(t).strip() for t in extra_ignore_terms if str(t or "").strip())

    prev_grams: set[str] = set()
    for prev in prev_chapters:
        compact_prev = _strip_for_repetition(str(prev or ""), ignore_terms)
        if len(compact_prev) < ngram:
            continue
        for i in range(len(compact_prev) - ngram + 1):
            prev_grams.add(compact_prev[i : i + ngram])

    if not prev_grams:
        return []

    hits: list[DeslopHit] = []
    seen_snippets: set[str] = set()
    para_idx = 0
    for match in re.finditer(r"[^\n]+", current_text):
        para = match.group(0)
        if not para.strip():
            continue
        para_start = match.start()
        # Split paragraph into clauses outside short quotes so matched text maps cleanly back
        clean_para = _SHORT_DIALOGUE_RE.sub(lambda m: " " * len(m.group(0)), para)
        for term in ignore_terms:
            t = str(term or "").strip()
            if len(t) >= 2 and t in clean_para:
                clean_para = clean_para.replace(t, " " * len(t))

        # Build compact char -> original offset map within this paragraph
        compact_chars: list[str] = []
        orig_offsets: list[int] = []
        for offset, ch in enumerate(clean_para):
            if not _PUNCT_WS_RE.fullmatch(ch):
                compact_chars.append(ch)
                orig_offsets.append(offset)
        compact_str = "".join(compact_chars)

        if len(compact_str) >= ngram:
            i = 0
            while i <= len(compact_str) - ngram:
                gram = compact_str[i : i + ngram]
                if gram in prev_grams:
                    end_i = i + ngram
                    while end_i < len(compact_str) and compact_str[end_i - ngram + 1 : end_i + 1] in prev_grams:
                        end_i += 1
                    orig_start = orig_offsets[i]
                    orig_end = orig_offsets[end_i - 1] + 1
                    snippet = para[orig_start:orig_end].strip()
                    if snippet and snippet not in seen_snippets and len(_PUNCT_WS_RE.sub("", snippet)) >= ngram:
                        seen_snippets.add(snippet)
                        line, col = _position(current_text, para_start + orig_start)
                        hits.append(
                            DeslopHit(
                                rule="cross-chapter-repetition",
                                severity=REVIEW_REQUIRED,
                                message=f"疑似跨章原句复读（与前3章连续重合≥{ngram}字），请换写法避免 RAG 照抄",
                                line=line,
                                column=col,
                                snippet=snippet,
                                paragraph_index=para_idx,
                                match_text=snippet,
                            )
                        )
                        if len(hits) >= max_hits:
                            return hits
                    i = end_i
                else:
                    i += 1
        para_idx += 1

    return hits


def longest_consecutive_overlap(a: str, b: str) -> tuple[int, str]:
    """Longest common contiguous substring (ignoring whitespace & punctuation)."""
    ca = _PUNCT_WS_RE.sub("", a or "")
    cb = _PUNCT_WS_RE.sub("", b or "")
    if not ca or not cb:
        return 0, ""
    best_len = 0
    best_end = 0
    prev_row = [0] * (len(cb) + 1)
    for i, ch_a in enumerate(ca, start=1):
        curr_row = [0] * (len(cb) + 1)
        for j, ch_b in enumerate(cb, start=1):
            if ch_a == ch_b:
                val = prev_row[j - 1] + 1
                curr_row[j] = val
                if val > best_len:
                    best_len = val
                    best_end = i
        prev_row = curr_row
    return best_len, ca[best_end - best_len : best_end] if best_len > 0 else ""


def check_rewrite_overlap(
    original: str,
    rewritten: str,
    *,
    max_consecutive: int = 8,
) -> dict[str, Any]:
    """Check whether a rewritten sentence/passage exceeds max_consecutive verbatim overlap."""
    length, snippet = longest_consecutive_overlap(original, rewritten)
    return {
        "passed": length <= max_consecutive,
        "max_consecutive": max_consecutive,
        "actual_overlap": length,
        "overlap_snippet": snippet,
    }


def _sentence_structure_signature(sentence: str) -> str:
    s = re.sub(r"^[\s“”‘’\"'（(【\[]+", "", sentence.strip())
    if len(s) < 4:
        return ""
    for prefix in ("不是", "没有", "不要", "不能", "与其", "仿佛", "就像", "似乎", "只见", "忽然", "突然"):
        if s.startswith(prefix):
            return f"pfx:{prefix}"
    # Subject + leading verb/adverb pattern (first 2 non-punct chars)
    compact = _PUNCT_WS_RE.sub("", s)
    return f"head:{compact[:2]}" if len(compact) >= 2 else ""


def scan_parallel_sentence_paragraphs(
    text: str,
    *,
    ratio_threshold: float = 0.6,
    min_sentences: int = 3,
) -> list[DeslopHit]:
    """Flag paragraphs where >= 60% of sentences share the same parallel opener/structure."""
    hits: list[DeslopHit] = []
    para_idx = 0
    for match in re.finditer(r"[^\n]+", text):
        para = match.group(0)
        if not para.strip():
            continue
        sentences = [s.strip() for s in re.split(r"[。！？；]+", para) if len(_PUNCT_WS_RE.sub("", s)) >= 4]
        if len(sentences) >= min_sentences:
            counts: dict[str, int] = {}
            for sent in sentences:
                sig = _sentence_structure_signature(sent)
                if sig:
                    counts[sig] = counts.get(sig, 0) + 1
            if counts:
                top_sig, top_cnt = max(counts.items(), key=lambda kv: kv[1])
                ratio = top_cnt / len(sentences)
                if ratio >= ratio_threshold:
                    line, col = _position(text, match.start())
                    sample = sentences[0][:40]
                    hits.append(
                        DeslopHit(
                            rule="parallel-sentence-structure",
                            severity=ADVISORY,
                            message=(
                                f"本段 {round(ratio * 100)}% 句子结构平行（{top_cnt}/{len(sentences)} 句同构 {top_sig}），"
                                "建议打散句式避免机械排比"
                            ),
                            line=line,
                            column=col,
                            snippet=sample,
                            paragraph_index=para_idx,
                            match_text=sample,
                        )
                    )
        para_idx += 1
    return hits
