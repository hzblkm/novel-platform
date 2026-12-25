"""Safe stdlib-only parser for writing_skill packages (.md / .txt / .zip).

Security guardrails:
- Upload size limit (default 2 MB)
- Total uncompressed zip size limit (default 5 MB, anti-zip-bomb)
- Zip entry count limit (default 64 files)
- Strict Zip Slip protection (rejects absolute paths, drive prefixes, '..' segments, symlinks)
- Pure UTF-8 text extraction only; binary files are stripped and recorded in metadata
"""

from __future__ import annotations

from dataclasses import dataclass, field
import io
import math
from pathlib import PurePosixPath
import re
from typing import Any
import zipfile

from app.core.errors import ApiError

VALID_SLOTS: tuple[str, ...] = (
    "outline_rhythm",
    "prose_dialogue",
    "deslop_polish",
)
SLOT_LABELS: dict[str, str] = {
    "outline_rhythm": "章纲节奏",
    "prose_dialogue": "文风与对话",
    "deslop_polish": "去 AI 味精修",
}

MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_UNCOMPRESSED_BYTES = 5 * 1024 * 1024
MAX_ZIP_FILES = 64
MAX_STORED_CHARS = 24000
MAX_REFERENCE_CHARS = 8000
MAX_SLOT_CHARS = 3200
_ALLOWED_TEXT_EXTS = frozenset({".md", ".markdown", ".txt"})
_FRONTMATTER_RE = re.compile(r"^\s*---\r?\n([\s\S]*?)\r?\n---\r?\n?")
_CJK_RE = re.compile(r"[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]")
_ASCII_WORD_RE = re.compile(r"[A-Za-z0-9_]+")
_SYMLINK_MODE = 0o120000
_WIN_DRIVE_RE = re.compile(r"^[A-Za-z]:")


@dataclass(frozen=True)
class ParsedSkill:
    name: str
    slot: str
    description: str
    source_filename: str
    source_format: str
    content: str
    references_text: str
    token_estimate: int
    is_truncated: bool
    metadata: dict[str, Any] = field(default_factory=dict)


def estimate_tokens(text: str) -> int:
    """Deterministic CJK + Latin hybrid token estimator (no heavy deps)."""
    if not text:
        return 0
    cjk_count = len(_CJK_RE.findall(text))
    ascii_words = len(_ASCII_WORD_RE.findall(text))
    return max(1, int(math.ceil(cjk_count * 1.0 + ascii_words * 1.3)))


def truncate_for_slot(text: str, max_chars: int = MAX_SLOT_CHARS) -> tuple[str, bool]:
    """Truncate skill text on a line boundary to enforce per-slot token budget."""
    clean = (text or "").strip()
    if len(clean) <= max_chars:
        return clean, False
    head = clean[:max_chars]
    last_nl = head.rfind("\n")
    if last_nl > int(max_chars * 0.65):
        head = head[:last_nl]
    return head.rstrip() + "\n[...已按槽位 token 预算截断]", True


def _parse_frontmatter(text: str) -> tuple[dict[str, str], str]:
    match = _FRONTMATTER_RE.match(text or "")
    if not match:
        return {}, (text or "").strip()
    meta: dict[str, str] = {}
    for raw_line in match.group(1).splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or ":" not in line:
            continue
        k, v = line.split(":", 1)
        key = k.strip().lower()
        val = v.strip().strip("\"'")
        if key:
            meta[key] = val
    body = text[match.end() :].strip()
    return meta, body


def _infer_slot(filename: str, frontmatter: dict[str, str], body: str) -> str:
    fm_slot = (frontmatter.get("slot") or "").strip().lower()
    if fm_slot in VALID_SLOTS:
        return fm_slot
    blob = f"{filename} {frontmatter.get('name', '')} {frontmatter.get('description', '')} {body[:400]}".lower()
    if any(k in blob for k in ("deslop", "去ai", "去 ai", "润色", "套话", "精修", "polish")):
        return "deslop_polish"
    if any(k in blob for k in ("outline", "rhythm", "章纲", "细纲", "节拍", "节奏", "钩子")):
        return "outline_rhythm"
    return "prose_dialogue"


def _decode_utf8_text(data: bytes, entry_name: str) -> str:
    if b"\x00" in data:
        raise ApiError(
            f"检测到二进制内容，已拒绝解析：{entry_name}",
            status_code=400,
            code="SKILL_BINARY_REJECTED",
        )
    try:
        return data.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n").strip()
    except UnicodeDecodeError as exc:
        raise ApiError(
            f"文件必须为 UTF-8 纯文本编码：{entry_name}",
            status_code=400,
            code="SKILL_INVALID_ENCODING",
        ) from exc


def _validate_safe_zip_path(raw_name: str) -> PurePosixPath:
    if not raw_name or "\x00" in raw_name:
        raise ApiError("ZIP 包含非法文件名", status_code=400, code="ZIP_SLIP_DETECTED")
    normalized = raw_name.replace("\\", "/")
    if normalized.startswith("/") or _WIN_DRIVE_RE.match(normalized):
        raise ApiError(
            f"ZIP 安全拦截：禁止绝对路径 ({raw_name})",
            status_code=400,
            code="ZIP_SLIP_DETECTED",
        )
    parts = normalized.split("/")
    if any(part == ".." for part in parts):
        raise ApiError(
            f"ZIP 安全拦截：检测到路径穿越 ({raw_name})",
            status_code=400,
            code="ZIP_SLIP_DETECTED",
        )
    return PurePosixPath(*[p for p in parts if p and p != "."])


def _extract_from_zip(raw_bytes: bytes) -> tuple[str, str, str, dict[str, Any]]:
    """Extract primary SKILL.md (or first text doc) + references/ safely from zip bytes."""
    if not zipfile.is_zipfile(io.BytesIO(raw_bytes)):
        raise ApiError("无效的 ZIP 压缩包", status_code=400, code="SKILL_INVALID_ZIP")

    skill_candidates: list[tuple[int, str, str]] = []
    ref_candidates: list[tuple[str, str]] = []
    other_text_candidates: list[tuple[int, str, str]] = []
    skipped_binaries: list[str] = []
    total_uncompressed = 0
    file_count = 0

    with zipfile.ZipFile(io.BytesIO(raw_bytes), mode="r") as zf:
        for info in zf.infolist():
            safe_path = _validate_safe_zip_path(info.filename)
            if info.is_dir() or not safe_path.parts:
                continue

            mode = (info.external_attr >> 16) & 0o170000
            if mode == _SYMLINK_MODE:
                raise ApiError(
                    f"ZIP 安全拦截：禁止符号链接 ({info.filename})",
                    status_code=400,
                    code="ZIP_SLIP_DETECTED",
                )

            file_count += 1
            if file_count > MAX_ZIP_FILES:
                raise ApiError(
                    f"ZIP 文件数量超过上限（最多 {MAX_ZIP_FILES} 个）",
                    status_code=400,
                    code="ZIP_TOO_MANY_FILES",
                )

            if info.file_size > MAX_UNCOMPRESSED_BYTES:
                raise ApiError(
                    f"ZIP 解压体积超过上限（最大 {MAX_UNCOMPRESSED_BYTES // (1024 * 1024)} MB）",
                    status_code=400,
                    code="ZIP_BOMB_LIMIT",
                )

            ext = safe_path.suffix.lower()
            if ext not in _ALLOWED_TEXT_EXTS:
                skipped_binaries.append(str(safe_path))
                continue

            # Stream-read with a hard byte ceiling so spoofed zip headers cannot bypass limit.
            remaining = MAX_UNCOMPRESSED_BYTES - total_uncompressed
            if remaining < 0:
                raise ApiError(
                    f"ZIP 解压体积超过上限（最大 {MAX_UNCOMPRESSED_BYTES // (1024 * 1024)} MB）",
                    status_code=400,
                    code="ZIP_BOMB_LIMIT",
                )
            with zf.open(info, "r") as member:
                data = member.read(remaining + 1)
            total_uncompressed += len(data)
            if total_uncompressed > MAX_UNCOMPRESSED_BYTES:
                raise ApiError(
                    f"ZIP 解压体积超过上限（最大 {MAX_UNCOMPRESSED_BYTES // (1024 * 1024)} MB）",
                    status_code=400,
                    code="ZIP_BOMB_LIMIT",
                )

            text = _decode_utf8_text(data, str(safe_path))
            if not text:
                continue

            depth = len(safe_path.parts)
            lower_parts = [p.lower() for p in safe_path.parts]
            basename_lower = safe_path.name.lower()

            if basename_lower == "skill.md":
                skill_candidates.append((depth, str(safe_path), text))
            elif "references" in lower_parts[:-1]:
                ref_candidates.append((str(safe_path), text))
            else:
                other_text_candidates.append((depth, str(safe_path), text))

    if skill_candidates:
        skill_candidates.sort(key=lambda t: (t[0], t[1]))
        _, primary_path, primary_text = skill_candidates[0]
        # Any additional docs outside SKILL.md can complement references
        extra_refs = [(p, t) for _, p, t in sorted(other_text_candidates, key=lambda x: (x[0], x[1]))]
    elif other_text_candidates:
        other_text_candidates.sort(key=lambda t: (t[0], t[1]))
        _, primary_path, primary_text = other_text_candidates[0]
        extra_refs = [(p, t) for _, p, t in other_text_candidates[1:]]
    else:
        raise ApiError(
            "ZIP 内未找到可用的 UTF-8 文本文件（.md / .txt）",
            status_code=400,
            code="SKILL_EMPTY_ZIP",
        )

    all_refs = sorted(ref_candidates, key=lambda x: x[0]) + extra_refs
    ref_blocks: list[str] = []
    used = 0
    for rpath, rtext in all_refs:
        if used >= MAX_REFERENCE_CHARS:
            break
        block = f"### 参考：{rpath}\n{rtext}"
        chunk = block[: MAX_REFERENCE_CHARS - used]
        ref_blocks.append(chunk)
        used += len(chunk) + 2

    meta = {
        "primary_file": primary_path,
        "reference_files": [p for p, _ in all_refs],
        "skipped_binaries": skipped_binaries[:30],
        "uncompressed_bytes": total_uncompressed,
    }
    return primary_path, primary_text, "\n\n".join(ref_blocks).strip(), meta


def parse_uploaded_skill(
    filename: str,
    raw_bytes: bytes,
    *,
    explicit_slot: str | None = None,
    explicit_name: str | None = None,
    explicit_description: str | None = None,
) -> ParsedSkill:
    """Validate and parse an uploaded .md / .txt / .zip writing_skill package."""
    safe_name = (filename or "skill.md").replace("\\", "/").split("/")[-1].strip() or "skill.md"
    ext = PurePosixPath(safe_name).suffix.lower()

    if not raw_bytes:
        raise ApiError("上传文件为空", status_code=400, code="SKILL_EMPTY_FILE")
    if len(raw_bytes) > MAX_UPLOAD_BYTES:
        raise ApiError(
            f"上传文件超过大小上限（最大 {MAX_UPLOAD_BYTES // (1024 * 1024)} MB）",
            status_code=413,
            code="SKILL_FILE_TOO_LARGE",
        )

    if explicit_slot and explicit_slot.strip() not in VALID_SLOTS:
        raise ApiError(
            f"无效槽位：{explicit_slot}（仅允许 {', '.join(VALID_SLOTS)}）",
            status_code=400,
            code="INVALID_SKILL_SLOT",
        )

    if ext == ".zip":
        source_format = "zip"
        primary_path, primary_text, references_text, meta = _extract_from_zip(raw_bytes)
    elif ext in {".md", ".markdown"}:
        source_format = "md"
        primary_path = safe_name
        primary_text = _decode_utf8_text(raw_bytes, safe_name)
        references_text = ""
        meta = {"primary_file": safe_name, "reference_files": [], "skipped_binaries": []}
    elif ext == ".txt":
        source_format = "txt"
        primary_path = safe_name
        primary_text = _decode_utf8_text(raw_bytes, safe_name)
        references_text = ""
        meta = {"primary_file": safe_name, "reference_files": [], "skipped_binaries": []}
    else:
        raise ApiError(
            f"不支持的文件格式：{ext or '(无扩展名)'}（仅支持 .md / .txt / .zip）",
            status_code=400,
            code="SKILL_UNSUPPORTED_FORMAT",
        )

    if not primary_text.strip():
        raise ApiError("Skill 正文内容为空", status_code=400, code="SKILL_EMPTY_CONTENT")

    frontmatter, body = _parse_frontmatter(primary_text)
    if not body:
        body = primary_text

    # Bound stored content cleanly
    stored_truncated = len(body) > MAX_STORED_CHARS
    if stored_truncated:
        body = body[:MAX_STORED_CHARS].rstrip() + "\n[...已按存储上限截断]"

    slot = (
        explicit_slot.strip()
        if explicit_slot and explicit_slot.strip() in VALID_SLOTS
        else _infer_slot(safe_name, frontmatter, body)
    )
    fallback_stem = PurePosixPath(safe_name).stem or "未命名 Skill"
    name = (
        (explicit_name or "").strip()
        or frontmatter.get("name", "").strip()
        or fallback_stem
    )[:120]
    description = (
        (explicit_description or "").strip()
        or frontmatter.get("description", "").strip()
        or " ".join(body.split())[:140]
    )[:300]

    token_est = estimate_tokens(body)
    _, slot_truncated = truncate_for_slot(body, MAX_SLOT_CHARS)
    meta["primary_file"] = primary_path
    meta["stored_truncated"] = stored_truncated
    meta["slot_truncated"] = slot_truncated
    meta["frontmatter"] = frontmatter
    from app.modules.skills.style_metrics import parse_style_metrics_from_frontmatter

    style_metrics = parse_style_metrics_from_frontmatter(frontmatter)
    if style_metrics is not None:
        meta["style_metrics"] = style_metrics.model_dump()

    return ParsedSkill(
        name=name,
        slot=slot,
        description=description,
        source_filename=safe_name,
        source_format=source_format,
        content=body,
        references_text=references_text,
        token_estimate=token_est,
        is_truncated=stored_truncated or slot_truncated,
        metadata=meta,
    )
