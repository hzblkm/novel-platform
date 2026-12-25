"""Books, World Bible, Chapters, Snapshots, Open Loops & Lore Documents REST endpoints."""

from datetime import datetime, timezone
import json
from typing import Any
from uuid import UUID, uuid4

from fastapi import APIRouter

from app.core.config import get_settings
from app.core.deps import StoreDep, TenantDep, VersionDep
from app.core.errors import ConflictError, NotFoundError
from app.modules.book.service import delete_book as delete_book_service
from app.modules.book.title_blurb import generate_title_and_blurb
from app.modules.rag.embedding import build_embedding
from app.modules.rag.service import index_document
from app.schemas.api import (
    BookCreate,
    BookDeleteResponse,
    BookSummary,
    ChapterCreate,
    ChapterSummary,
    LoreDocumentCreate,
    LoreDocumentSummary,
    OpenLoopSummary,
    SnapshotSummary,
    TitleBlurbGenerateRequest,
    TitleBlurbGenerateResponse,
    WorldBibleSchema,
    WorldBibleUpdate,
)

router = APIRouter(prefix="/api/v1", tags=["books"])


def _iso(val: Any) -> str:
    if isinstance(val, datetime):
        return val.astimezone(timezone.utc).isoformat()
    return str(val or "")


def _count_words(text: str) -> int:
    return len("".join(text.split()))


async def _load_workspace_settings(store: Any, workspace_id: str) -> dict[str, Any]:
    row = await store.fetch_one(
        "SELECT settings FROM workspaces WHERE id = :ws",
        {"ws": workspace_id},
    )
    if row is None:
        return {}
    raw = row["settings"]
    if isinstance(raw, str):
        return json.loads(raw)
    return dict(raw or {})


async def _save_workspace_settings(store: Any, workspace_id: str, settings: dict[str, Any]) -> None:
    await store.execute(
        "UPDATE workspaces SET settings = CAST(:settings AS jsonb), version = version + 1 "
        "WHERE id = :ws",
        {"ws": workspace_id, "settings": json.dumps(settings, ensure_ascii=False)},
    )


def _book_to_summary(row: dict[str, Any], bible_map: dict[str, Any]) -> BookSummary:
    book_id = str(row["id"])
    stored = bible_map.get(book_id) if isinstance(bible_map.get(book_id), dict) else {}
    bible = WorldBibleSchema(
        title=str(stored.get("title") or row["title"]),
        genre=str(stored.get("genre") or row["genre"] or "玄幻 · 长篇连载"),
        defaultStylePreset=str(stored.get("defaultStylePreset") or "fierce_action"),
        targetWords=int(stored.get("targetWords") or row["target_words"] or 1000000),
        synopsis=str(stored.get("synopsis") or row["description"] or ""),
        hardConstraints=stored.get("hardConstraints") or [],
        updatedAt=str(stored.get("updatedAt") or _iso(row["updated_at"])),
    )
    return BookSummary(
        id=row["id"],
        workspace_id=row["workspace_id"],
        created_by=row["created_by"],
        title=row["title"],
        description=row["description"],
        author=row["author"],
        genre=row["genre"],
        target_words=int(row["target_words"] or 0),
        status=row["status"],
        version=int(row["version"]),
        world_bible=bible,
        updated_at=_iso(row["updated_at"]),
        trend_profile_id=row.get("trend_profile_id"),
        trend_profile_version=(
            int(row["trend_profile_version"])
            if row.get("trend_profile_version") is not None
            else None
        ),
        locked_entities=(
            json.loads(row["locked_entities"])
            if isinstance(row.get("locked_entities"), str)
            else dict(row.get("locked_entities") or {})
        ),
    )


@router.get("/books", response_model=list[BookSummary])
async def list_books(store: StoreDep, tenant: TenantDep) -> list[BookSummary]:
    rows = await store.fetch_all(
        "SELECT * FROM books WHERE workspace_id = :ws ORDER BY updated_at DESC, created_at DESC",
        {"ws": tenant.workspace_id},
    )
    ws_settings = await _load_workspace_settings(store, tenant.workspace_id)
    bible_map = ws_settings.get("world_bibles") or {}
    return [_book_to_summary(r, bible_map) for r in rows]


@router.post("/books", response_model=BookSummary, status_code=201)
async def create_book(
    payload: BookCreate, store: StoreDep, tenant: TenantDep
) -> BookSummary:
    row = await store.fetch_one(
        "INSERT INTO books (workspace_id, title, description, author, genre, target_words, status, created_by) "
        "VALUES (:ws, :title, :desc, :author, :genre, :target, 'writing', :uid) RETURNING *",
        {
            "ws": tenant.workspace_id,
            "title": payload.title.strip() or "未命名新书",
            "desc": payload.description.strip(),
            "author": payload.author.strip(),
            "genre": payload.genre.strip() or "玄幻 · 长篇连载",
            "target": max(10000, int(payload.target_words)),
            "uid": tenant.user_id,
        },
    )
    assert row is not None
    book_id = str(row["id"])

    now_iso = datetime.now(timezone.utc).isoformat()
    bible_dict = {
        "title": row["title"],
        "genre": row["genre"],
        "defaultStylePreset": payload.default_style_preset,
        "targetWords": int(row["target_words"]),
        "synopsis": row["description"],
        "hardConstraints": [c.model_dump() for c in payload.hard_constraints],
        "updatedAt": now_iso,
    }
    ws_settings = await _load_workspace_settings(store, tenant.workspace_id)
    bibles = dict(ws_settings.get("world_bibles") or {})
    bibles[book_id] = bible_dict
    ws_settings["world_bibles"] = bibles
    await _save_workspace_settings(store, tenant.workspace_id, ws_settings)

    # Seed chapter 1 so the new book can be written immediately.
    await store.execute(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, 1, '初章', '', 'writing', false, 0, :uid) "
        "ON CONFLICT (book_id, num) DO NOTHING",
        {"ws": tenant.workspace_id, "book": book_id, "uid": tenant.user_id},
    )

    rules_summary = (
        "；".join(f"{c.title}：{c.rule}" for c in payload.hard_constraints)
        or "遵循世界观圣经核心硬约束"
    )
    initial_facts = [
        {"key": "timeline_anchor", "label": "01 时间锚点", "value": "故事开篇 · 第1日", "group": "scene"},
        {"key": "current_location", "label": "02 当前地点", "value": "起始场景（待细纲确认）", "group": "scene"},
        {"key": "scene_atmosphere", "label": "03 气候与氛围", "value": "开篇悬念铺垫", "group": "scene"},
        {"key": "present_characters", "label": "04 在场角色", "value": "主角（待补充）", "group": "scene"},
        {"key": "previous_chapter_cliffhanger", "label": "05 上章章末状态", "value": "首章开篇，无前序遗留", "group": "scene"},
        {"key": "protagonist_power_tier", "label": "06 主角境界实力", "value": "初始阶段", "group": "character"},
        {"key": "protagonist_health_status", "label": "07 伤势与体能", "value": "状态完好", "group": "character"},
        {"key": "inventory_items", "label": "08 核心持有物", "value": "随身初始装备", "group": "character"},
        {"key": "resources_assets", "label": "09 经济与消耗品", "value": "基础盘缠", "group": "character"},
        {"key": "character_relationships", "label": "10 关键人际关系", "value": "待建立关系网", "group": "character"},
        {"key": "faction_standing", "label": "11 阵营与声望", "value": "初入局中", "group": "world"},
        {"key": "character_mortality", "label": "12 角色生死红线", "value": "暂无已亡核心角色", "group": "world"},
        {"key": "active_oaths", "label": "13 已生效誓言/禁忌", "value": "待立下核心目标", "group": "world"},
        {"key": "world_rules_active", "label": "14 世界观硬规则", "value": rules_summary, "group": "world"},
        {"key": "information_asymmetry", "label": "15 信息差与秘密", "value": "开篇隐藏秘密待埋设", "group": "world"},
    ]
    await store.execute(
        "INSERT INTO fact_snapshots (workspace_id, book_id, chapter_num, facts, is_dirty, created_by) "
        "VALUES (:ws, :book, 1, CAST(:facts AS jsonb), false, :uid) "
        "ON CONFLICT (book_id, chapter_num) DO NOTHING",
        {
            "ws": tenant.workspace_id,
            "book": book_id,
            "facts": json.dumps(initial_facts, ensure_ascii=False),
            "uid": tenant.user_id,
        },
    )
    return _book_to_summary(dict(row), bibles)


@router.delete("/books/{book_id}", response_model=BookDeleteResponse)
async def delete_book_endpoint(
    book_id: UUID,
    store: StoreDep,
    tenant: TenantDep,
) -> BookDeleteResponse:
    result = await delete_book_service(
        store,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
    )
    return BookDeleteResponse(**result)


@router.patch("/books/{book_id}/world-bible", response_model=BookSummary)
async def update_world_bible(
    book_id: UUID,
    payload: WorldBibleUpdate,
    store: StoreDep,
    tenant: TenantDep,
    version: VersionDep,
) -> BookSummary:
    existing = await store.fetch_one(
        "SELECT * FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if existing is None:
        raise NotFoundError("book not found")

    book_updates: dict[str, Any] = {}
    if payload.title is not None:
        book_updates["title"] = payload.title.strip() or existing["title"]
    if payload.genre is not None:
        book_updates["genre"] = payload.genre.strip()
    if payload.targetWords is not None:
        book_updates["target_words"] = max(10000, int(payload.targetWords))
    if payload.synopsis is not None:
        book_updates["description"] = payload.synopsis.strip()
    if not book_updates:
        book_updates["title"] = existing["title"]

    ok = await store.update_versioned(
        "books", str(book_id), tenant.workspace_id, version, book_updates
    )
    if not ok:
        raise ConflictError("book version conflict")

    ws_settings = await _load_workspace_settings(store, tenant.workspace_id)
    bibles = dict(ws_settings.get("world_bibles") or {})
    prev_bible = dict(bibles.get(str(book_id)) or {})
    merged_bible = {
        "title": book_updates.get("title", prev_bible.get("title") or existing["title"]),
        "genre": book_updates.get("genre", prev_bible.get("genre") or existing["genre"]),
        "defaultStylePreset": payload.defaultStylePreset or prev_bible.get("defaultStylePreset") or "fierce_action",
        "targetWords": book_updates.get("target_words", prev_bible.get("targetWords") or existing["target_words"]),
        "synopsis": book_updates.get("description", prev_bible.get("synopsis") or existing["description"]),
        "hardConstraints": (
            [c.model_dump() for c in payload.hardConstraints]
            if payload.hardConstraints is not None
            else prev_bible.get("hardConstraints") or []
        ),
        "updatedAt": datetime.now(timezone.utc).isoformat(),
    }
    bibles[str(book_id)] = merged_bible
    ws_settings["world_bibles"] = bibles
    await _save_workspace_settings(store, tenant.workspace_id, ws_settings)

    updated = await store.fetch_one(
        "SELECT * FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    assert updated is not None
    return _book_to_summary(dict(updated), bibles)


def _chapter_to_summary(row: dict[str, Any]) -> ChapterSummary:
    return ChapterSummary(
        id=row["id"],
        workspace_id=row["workspace_id"],
        created_by=row["created_by"],
        book_id=row["book_id"],
        num=int(row["num"]),
        title=row["title"],
        content=row["content"],
        status=row["status"],
        is_published=bool(row["is_published"]),
        word_count=int(row["word_count"] or _count_words(row["content"])),
        version=int(row["version"]),
        updated_at=_iso(row["updated_at"]),
        style_dirty=bool(row.get("style_dirty") or False),
        style_dirty_reason=str(row.get("style_dirty_reason") or ""),
        applied_profile_version=(
            int(row["applied_profile_version"])
            if row.get("applied_profile_version") is not None
            else None
        ),
    )


@router.get("/books/{book_id}/chapters", response_model=list[ChapterSummary])
async def list_chapters(
    book_id: UUID, store: StoreDep, tenant: TenantDep
) -> list[ChapterSummary]:
    rows = await store.fetch_all(
        "SELECT * FROM chapters WHERE workspace_id = :ws AND book_id = :book ORDER BY num ASC",
        {"ws": tenant.workspace_id, "book": str(book_id)},
    )
    return [_chapter_to_summary(r) for r in rows]


@router.post("/books/{book_id}/chapters", response_model=ChapterSummary, status_code=201)
async def create_chapter(
    book_id: UUID,
    payload: ChapterCreate,
    store: StoreDep,
    tenant: TenantDep,
) -> ChapterSummary:
    book = await store.fetch_one(
        "SELECT id FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")

    if payload.num is not None and payload.num > 0:
        next_num = payload.num
    else:
        max_row = await store.fetch_one(
            "SELECT COALESCE(MAX(num), 0) AS max_num FROM chapters WHERE book_id = :book AND workspace_id = :ws",
            {"book": str(book_id), "ws": tenant.workspace_id},
        )
        next_num = int((max_row or {}).get("max_num") or 0) + 1

    wc = _count_words(payload.content)
    row = await store.fetch_one(
        "INSERT INTO chapters (workspace_id, book_id, num, title, content, status, is_published, word_count, created_by) "
        "VALUES (:ws, :book, :num, :title, :content, :status, :pub, :wc, :uid) "
        "ON CONFLICT (book_id, num) DO UPDATE SET "
        "title = EXCLUDED.title, content = EXCLUDED.content, word_count = EXCLUDED.word_count, "
        "version = chapters.version + 1, updated_at = now() RETURNING *",
        {
            "ws": tenant.workspace_id,
            "book": str(book_id),
            "num": next_num,
            "title": payload.title.strip() or f"第{next_num}章",
            "content": payload.content,
            "status": payload.status,
            "pub": payload.is_published,
            "wc": wc,
            "uid": tenant.user_id,
        },
    )
    assert row is not None
    return _chapter_to_summary(dict(row))


@router.get("/books/{book_id}/chapters/{num}", response_model=ChapterSummary)
async def get_chapter(
    book_id: UUID, num: int, store: StoreDep, tenant: TenantDep
) -> ChapterSummary:
    row = await store.fetch_one(
        "SELECT * FROM chapters WHERE workspace_id = :ws AND book_id = :book AND num = :num",
        {"ws": tenant.workspace_id, "book": str(book_id), "num": num},
    )
    if row is None:
        raise NotFoundError("chapter not found")
    return _chapter_to_summary(dict(row))


@router.get("/books/{book_id}/snapshots", response_model=list[SnapshotSummary])
async def list_snapshots(
    book_id: UUID, store: StoreDep, tenant: TenantDep
) -> list[SnapshotSummary]:
    rows = await store.fetch_all(
        "SELECT * FROM fact_snapshots WHERE workspace_id = :ws AND book_id = :book "
        "ORDER BY chapter_num DESC",
        {"ws": tenant.workspace_id, "book": str(book_id)},
    )
    result: list[SnapshotSummary] = []
    for r in rows:
        facts = r["facts"]
        if isinstance(facts, str):
            facts = json.loads(facts)
        result.append(
            SnapshotSummary(
                id=r["id"],
                workspace_id=r["workspace_id"],
                created_by=r["created_by"],
                book_id=r["book_id"],
                chapter_num=int(r["chapter_num"]),
                facts=facts,
                is_dirty=bool(r["is_dirty"]),
                version=int(r["version"]),
                updated_at=_iso(r["updated_at"]),
            )
        )
    return result


@router.get("/books/{book_id}/open-loops", response_model=list[OpenLoopSummary])
async def list_open_loops(
    book_id: UUID, store: StoreDep, tenant: TenantDep
) -> list[OpenLoopSummary]:
    rows = await store.fetch_all(
        "SELECT * FROM open_loops WHERE workspace_id = :ws AND book_id = :book "
        "ORDER BY opened_chapter ASC NULLS LAST, created_at ASC",
        {"ws": tenant.workspace_id, "book": str(book_id)},
    )
    return [
        OpenLoopSummary(
            id=r["id"],
            workspace_id=r["workspace_id"],
            created_by=r["created_by"],
            book_id=r["book_id"],
            code=r["code"],
            title=r["title"],
            description=r["description"],
            status=r["status"],
            opened_chapter=r["opened_chapter"],
            closed_chapter=r["closed_chapter"],
            version=int(r["version"]),
        )
        for r in rows
    ]


@router.get("/books/{book_id}/lore", response_model=list[LoreDocumentSummary])
async def list_lore_documents(
    book_id: UUID, store: StoreDep, tenant: TenantDep
) -> list[LoreDocumentSummary]:
    rows = await store.fetch_all(
        "SELECT metadata->>'doc_id' AS doc_id, "
        "MAX(metadata->>'filename') AS filename, "
        "MAX(metadata->>'format') AS format, "
        "MAX((metadata->>'size_bytes')::int) AS size_bytes, "
        "MAX(metadata->>'preview') AS preview, "
        "COUNT(*) AS chunk_count, "
        "MAX(created_at) AS uploaded_at "
        "FROM lore_chunks "
        "WHERE workspace_id = :ws AND book_id = :book AND metadata->>'source' = 'lore_doc' "
        "GROUP BY metadata->>'doc_id' "
        "ORDER BY MAX(created_at) DESC",
        {"ws": tenant.workspace_id, "book": str(book_id)},
    )
    return [
        LoreDocumentSummary(
            id=str(r["doc_id"]),
            filename=str(r["filename"] or "未命名资料.md"),
            format=str(r["format"] or "md"),
            size_bytes=int(r["size_bytes"] or 0),
            chunk_count=int(r["chunk_count"] or 0),
            status="indexed",
            preview=str(r["preview"] or ""),
            uploaded_at=_iso(r["uploaded_at"]),
        )
        for r in rows
        if r.get("doc_id")
    ]


@router.post("/books/{book_id}/lore", response_model=LoreDocumentSummary, status_code=201)
async def upload_lore_document(
    book_id: UUID,
    payload: LoreDocumentCreate,
    store: StoreDep,
    tenant: TenantDep,
) -> LoreDocumentSummary:
    book = await store.fetch_one(
        "SELECT id FROM books WHERE id = :id AND workspace_id = :ws",
        {"id": str(book_id), "ws": tenant.workspace_id},
    )
    if book is None:
        raise NotFoundError("book not found")

    text = payload.content.strip()
    if not text:
        raise NotFoundError("lore document content is empty")

    doc_id = f"lore_{uuid4().hex[:12]}"
    fmt = "txt" if payload.filename.lower().endswith(".txt") else "md"
    size_bytes = len(text.encode("utf-8"))
    preview = " ".join(text.split())[:110] + ("…" if len(text) > 110 else "")
    embedder = build_embedding(force_mock=get_settings().llm_mock_mode)

    inserted = await index_document(
        store,
        embedder,
        workspace_id=tenant.workspace_id,
        book_id=str(book_id),
        user_id=tenant.user_id,
        text=text,
        chapter_num=0,
        max_chars=500,
        overlap=50,
        metadata={
            "source": "lore_doc",
            "doc_id": doc_id,
            "filename": payload.filename,
            "format": fmt,
            "size_bytes": size_bytes,
            "preview": preview,
        },
    )
    return LoreDocumentSummary(
        id=doc_id,
        filename=payload.filename,
        format=fmt,
        size_bytes=size_bytes,
        chunk_count=len(inserted),
        status="indexed",
        preview=preview,
        uploaded_at=datetime.now(timezone.utc).isoformat(),
    )


@router.delete("/books/{book_id}/lore/{doc_id}")
async def delete_lore_document(
    book_id: UUID, doc_id: str, store: StoreDep, tenant: TenantDep
) -> dict[str, Any]:
    deleted = await store.execute(
        "DELETE FROM lore_chunks "
        "WHERE workspace_id = :ws AND book_id = :book "
        "AND metadata->>'source' = 'lore_doc' AND metadata->>'doc_id' = :doc_id",
        {"ws": tenant.workspace_id, "book": str(book_id), "doc_id": doc_id},
    )
    return {"doc_id": doc_id, "deleted_chunks": deleted}


@router.post("/books/{book_id}/title-blurb", response_model=TitleBlurbGenerateResponse)
async def generate_book_title_blurb(
    book_id: UUID,
    payload: TitleBlurbGenerateRequest,
    store: StoreDep,
    tenant: TenantDep,
) -> TitleBlurbGenerateResponse:
    return await generate_title_and_blurb(
        store,
        workspace_id=tenant.workspace_id,
        user_id=tenant.user_id,
        book_id=str(book_id),
        payload=payload,
    )
