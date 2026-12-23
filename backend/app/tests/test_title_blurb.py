"""Tests for the lightweight commercial title + blurb generator."""

import json

from app.core.deps import get_store
from app.tests.conftest import USER_ID, WORKSPACE_ID


async def test_title_blurb_generator_book_context_and_custom(client, headers, seeded_book):
    store = get_store()

    await store.execute(
        "UPDATE books SET title = '因果账簿', genre = '东方玄幻 · 权谋', "
        "description = '落魄账房觉醒因果账簿，专收天下恶果。' WHERE id = :id",
        {"id": seeded_book},
    )
    await store.execute(
        "UPDATE workspaces SET settings = CAST(:settings AS jsonb) WHERE id = :ws",
        {
            "ws": WORKSPACE_ID,
            "settings": json.dumps(
                {
                    "world_bibles": {
                        seeded_book: {
                            "title": "因果账簿",
                            "genre": "东方玄幻 · 权谋",
                            "synopsis": "落魄账房重生回灭门前三日，以因果账簿清算满朝权贵。",
                            "hardConstraints": [
                                {
                                    "id": "hc_1",
                                    "category": "禁忌铁律",
                                    "title": "清算代价",
                                    "rule": "每次动用因果账簿必先折损自身阳寿。",
                                    "strictness": "hard",
                                }
                            ],
                        }
                    }
                },
                ensure_ascii=False,
            ),
        },
    )
    for num, title, content in [
        (1, "血账重开", "主角沈砚在雨夜破庙醒来，发现灭门前夕的旧账册泛起血光。"),
        (2, "第一笔债", "恶奴登门逼债，沈砚当众翻出三年前克扣人命的铁证完成反杀。"),
        (3, "城守入局", "县衙捕头察觉异样，沈砚顺势将计就计把线索指向城守府。"),
    ]:
        await store.execute(
            "INSERT INTO chapters (workspace_id, book_id, num, title, content, is_published, created_by) "
            "VALUES (:ws, :book, :num, :title, :content, false, :uid)",
            {
                "ws": WORKSPACE_ID,
                "book": seeded_book,
                "num": num,
                "title": title,
                "content": content,
                "uid": USER_ID,
            },
        )

    # 1) Auto-read world bible + first 3 chapters
    resp = await client.post(
        f"/api/v1/books/{seeded_book}/title-blurb",
        headers=headers,
        json={"premise": "", "use_book_context": True},
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["source_mode"] == "book_context"
    assert data["context_used"]["chapters_count"] == 3
    assert data["context_used"]["constraints_count"] == 1

    titles = data["titles"]
    assert len(titles) == 10
    styles = {item["style"] for item in titles}
    assert {"短钩子", "反差", "爽点"}.issubset(styles)
    assert all(item["title"].strip() for item in titles)

    blurbs = data["blurbs"]
    assert len(blurbs) == 3
    assert [(b["key"], b["label"]) for b in blurbs] == [
        ("fanqie", "番茄强情绪快节奏版"),
        ("qidian", "起点稳重格局版"),
        ("general", "通用钩子版"),
    ]
    assert all(len(b["content"].strip()) > 30 for b in blurbs)
    assert "血账重开" in blurbs[0]["content"]

    # 2) Custom premise without book context
    resp_custom = await client.post(
        f"/api/v1/books/{seeded_book}/title-blurb",
        headers=headers,
        json={
            "premise": "星际拾荒者捡到失落的帝国中枢AI，反向收购财阀舰队。",
            "use_book_context": False,
            "genre": "科幻 · 星际商战",
        },
    )
    assert resp_custom.status_code == 200, resp_custom.text
    custom_data = resp_custom.json()
    assert custom_data["source_mode"] == "custom"
    assert custom_data["context_used"]["chapters_count"] == 0
    assert len(custom_data["titles"]) == 10
    assert len(custom_data["blurbs"]) == 3
    assert "星际拾荒者" in custom_data["blurbs"][0]["content"]
