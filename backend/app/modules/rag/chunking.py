"""Chinese-aware chunker: paragraph first, Chinese sentence terminators second."""

import re

_PARAGRAPH = re.compile(r"\n\s*\n")
_SENTENCE = re.compile(r"(?<=[。！？.!?])\s*")


def chunk_text(text: str, max_chars: int = 500, overlap: int = 50) -> list[str]:
    if not text.strip():
        return []
    paragraphs = [p.strip() for p in _PARAGRAPH.split(text) if p.strip()]
    chunks: list[str] = []
    current = ""

    for paragraph in paragraphs:
        if len(paragraph) > max_chars:
            if current:
                chunks.append(current.strip())
                current = ""
            buffer = ""
            for sentence in (s for s in _SENTENCE.split(paragraph) if s):
                if len(buffer) + len(sentence) > max_chars and buffer:
                    chunks.append(buffer.strip())
                    buffer = buffer[-overlap:] + sentence
                else:
                    buffer += sentence
            if buffer.strip():
                current = buffer.strip()
            continue

        if len(current) + len(paragraph) + 2 > max_chars and current:
            chunks.append(current.strip())
            current = current[-overlap:] + "\n\n" + paragraph
        else:
            current = current + ("\n\n" if current else "") + paragraph

    if current.strip():
        chunks.append(current.strip())
    return chunks
