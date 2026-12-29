"""Platform adapter registry and text cleaning rules for publisher draft plugin."""

from __future__ import annotations

from dataclasses import dataclass, field
import re
from typing import Any

_HEADING_RE = re.compile(r"^\s{0,3}#{1,6}\s*")
_BLOCKQUOTE_RE = re.compile(r"^\s*>\s?")
_HR_RE = re.compile(r"^\s*([-*_])\1{2,}\s*$")
_BOLD_ITALIC_RE = re.compile(r"(\*\*\*|___)(.*?)\1")
_BOLD_RE = re.compile(r"(\*\*|__)(.*?)\1")
_ITALIC_RE = re.compile(r"(?<!\*)\*([^*\n]+)\*(?!\*)")
_INLINE_CODE_RE = re.compile(r"`([^`\n]+)`")
_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_LEADING_SPACES_RE = re.compile(r"^[\u3000\s]+")
_MULTI_BLANK_RE = re.compile(r"\n{2,}")
_ZH_WORD_RE = re.compile(r"[\u4e00-\u9fff]|[A-Za-z0-9]+")


def count_effective_words(text: str) -> int:
    """Count Chinese characters plus ASCII word tokens (approximating platform word count)."""
    if not text:
        return 0
    return len(_ZH_WORD_RE.findall(text))


def clean_fanqie_title(raw_title: str, chapter_number: int) -> str:
    title = (raw_title or "").strip()
    title = _HEADING_RE.sub("", title)
    title = _BOLD_RE.sub(r"\2", title)
    title = title.replace("【", "").replace("】", "") if title.startswith("【") and title.endswith("】") else title
    title = re.sub(r"\s+", " ", title).strip()
    if not title:
        return ""
    if re.match(r"^第\s*\d+\s*章", title):
        return title
    if chapter_number > 0:
        return f"第{chapter_number}章 {title}"
    return title


def clean_fanqie_body(raw_content: str) -> str:
    """Clean Markdown artifacts, leading full-width spaces, and normalize single newlines for Fanqie."""
    if not raw_content:
        return ""
    text = raw_content.replace("\r\n", "\n").replace("\r", "\n")
    text = _LINK_RE.sub(r"\1", text)
    text = _BOLD_ITALIC_RE.sub(r"\2", text)
    text = _BOLD_RE.sub(r"\2", text)
    text = _ITALIC_RE.sub(r"\1", text)
    text = _INLINE_CODE_RE.sub(r"\1", text)

    cleaned_lines: list[str] = []
    for raw_line in text.split("\n"):
        line = raw_line.strip()
        if not line or _HR_RE.match(line):
            continue
        line = _HEADING_RE.sub("", line)
        line = _BLOCKQUOTE_RE.sub("", line)
        line = _LEADING_SPACES_RE.sub("", line).rstrip()
        if line:
            cleaned_lines.append(line)

    result = "\n".join(cleaned_lines)
    result = _MULTI_BLANK_RE.sub("\n", result)
    return result.strip()


@dataclass(frozen=True)
class PlatformAdapter:
    id: str
    name: str
    target_url: str
    enabled: bool
    status: str  # active | planned
    min_recommended_words: int = 1000
    max_title_len: int = 40
    format_rules: list[str] = field(default_factory=list)

    def format_chapter(self, chapter_number: int, title: str, content: str, author_note: str = "") -> dict[str, Any]:
        clean_title = clean_fanqie_title(title, chapter_number)
        clean_body = clean_fanqie_body(content)
        clean_note = clean_fanqie_body(author_note) if author_note else ""
        word_count = count_effective_words(clean_body)
        return {
            "chapter_number": int(chapter_number),
            "title": clean_title,
            "content": clean_body,
            "author_note": clean_note,
            "word_count": word_count,
        }

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "target_url": self.target_url,
            "enabled": self.enabled,
            "status": self.status,
            "min_recommended_words": self.min_recommended_words,
            "max_title_len": self.max_title_len,
            "format_rules": list(self.format_rules),
        }


PLATFORM_ADAPTERS: dict[str, PlatformAdapter] = {
    "fanqie": PlatformAdapter(
        id="fanqie",
        name="番茄作家专区",
        target_url="https://fanqienovel.com/main/writer/",
        enabled=True,
        status="active",
        min_recommended_words=1000,
        max_title_len=40,
        format_rules=[
            "自动移除 Markdown 标题（#）、加粗/斜体（**/*）、引用符（>）与分隔线",
            "统一段落间为单换行，清理段首多余全角空格与空行",
            "单章推荐字数 ≥ 1000 字，仅填充草稿箱，绝不自动点击发布",
        ],
    ),
    "qidian": PlatformAdapter(
        id="qidian",
        name="起点作家专区",
        target_url="https://write.qq.com/",
        enabled=False,
        status="planned",
        min_recommended_words=2000,
        max_title_len=40,
        format_rules=[
            "规划中：单章推荐 ≥ 2000 字，保留自然分段",
        ],
    ),
    "qimao": PlatformAdapter(
        id="qimao",
        name="七猫作家专区",
        target_url="https://zuozhe.qimao.com/",
        enabled=False,
        status="planned",
        min_recommended_words=2000,
        max_title_len=40,
        format_rules=[
            "规划中：单章推荐 ≥ 2000 字，去除 Markdown 标记",
        ],
    ),
}
