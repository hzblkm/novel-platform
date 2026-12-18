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
    Signal("negation-parade", ADVISORY, "否定排比；删掉否定清单，直接写现场", r"没有[^。！？\n]{1,15}，没有|不是[^。！？\n]{1,15}，不是[^。！？\n]{1,15}，甚至不是"),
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


def _hit(signal: Signal, text: str, index: int, match_text: str) -> DeslopHit:
    line, column = _position(text, index)
    return DeslopHit(
        rule=signal.rule,
        severity=signal.severity,
        message=signal.message,
        line=line,
        column=column,
        snippet=text[max(0, index - 12) : index + len(match_text) + 12].replace("\n", " "),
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
