"""Pre-Writing Hub plugin manifest schema and built-in plugin catalog."""

from typing import Any, Literal

from pydantic import BaseModel, Field

PluginCategory = Literal["ingest", "deconstruct", "ideation", "outline"]
ExecutionType = Literal["builtin_skill", "webhook", "mcp_tool"]
ModelCapability = Literal["text", "vision", "embedding"]


class PluginManifest(BaseModel):
    """Strict manifest contract for Pre-Writing Hub plugins and community skills."""

    plugin_id: str = Field(
        ...,
        min_length=2,
        max_length=100,
        pattern=r"^[a-zA-Z0-9][a-zA-Z0-9._-]*$",
    )
    name: str = Field(..., min_length=1, max_length=100)
    version: str = Field(..., min_length=1, max_length=30)
    category: PluginCategory
    execution_type: ExecutionType = "builtin_skill"
    description: str = ""
    input_schema: dict[str, Any] = Field(default_factory=dict)
    output_mapping: dict[str, Any] = Field(default_factory=dict)
    required_capabilities: list[ModelCapability] = Field(default_factory=lambda: ["text"])
    allowed_tables: list[str] = Field(default_factory=list)
    requested_scopes: list[str] = Field(default_factory=list)
    endpoint_config: dict[str, Any] = Field(default_factory=dict)


BUILTIN_PLUGIN_MANIFESTS: tuple[PluginManifest, ...] = (
    PluginManifest(
        plugin_id="market_radar",
        name="扫榜与赛道分析引擎",
        version="1.5.0",
        category="ingest",
        execution_type="builtin_skill",
        description="基于标准化榜单数据提炼高热标签、书名/简介公式、读者痛点并孵化 3 组候选脑洞与蓝图。",
        input_schema={
            "type": "object",
            "properties": {
                "source_platform": {"type": "string"},
                "board_name": {"type": "string"},
                "items": {"type": "array"},
                "candidate_index": {"type": "integer", "minimum": 0, "maximum": 2},
            },
        },
        output_mapping={
            "market_insights": "planning_kits.market_insights",
            "blueprint": "planning_kits.blueprint_data",
        },
        required_capabilities=["text"],
        allowed_tables=["planning_kits"],
        requested_scopes=["prewriting:read", "prewriting:write"],
    ),
    PluginManifest(
        plugin_id="single_deconstruct",
        name="爆款单本拆书 Skill",
        version="1.5.0",
        category="deconstruct",
        execution_type="builtin_skill",
        description="拆解对标书前 3-10 章样章，双轨产出赛道开篇节奏规范 Markdown 与句长/动词/对话风格指纹。",
        input_schema={
            "type": "object",
            "required": ["sample_text"],
            "properties": {
                "benchmark_title": {"type": "string"},
                "sample_text": {"type": "string"},
                "genre": {"type": "string"},
            },
        },
        output_mapping={
            "norm_markdown": "planning_kits.deconstruction_notes",
            "style_profile": "planning_kits.extracted_style",
            "blueprint": "planning_kits.blueprint_data",
        },
        required_capabilities=["text", "embedding"],
        allowed_tables=["planning_kits"],
        requested_scopes=["prewriting:read", "prewriting:write"],
    ),
    PluginManifest(
        plugin_id="forge_remix",
        name="熔炉多书仿写 Skill",
        version="1.5.0",
        category="ideation",
        execution_type="builtin_skill",
        description="选定 2-3 本拆书档案并按权重比例融合人设/金手指/情绪节奏，输出防撞车微创新立项蓝图。",
        input_schema={
            "type": "object",
            "properties": {
                "source_kit_ids": {"type": "array", "items": {"type": "string"}},
                "sources": {"type": "array"},
                "weights": {"type": "array", "items": {"type": "number"}},
                "anti_collision_rules": {"type": "array", "items": {"type": "string"}},
            },
        },
        output_mapping={
            "remix_recipe": "planning_kits.deconstruction_notes",
            "style_profile": "planning_kits.extracted_style",
            "blueprint": "planning_kits.blueprint_data",
        },
        required_capabilities=["text"],
        allowed_tables=["planning_kits"],
        requested_scopes=["prewriting:read", "prewriting:write"],
    ),
    PluginManifest(
        plugin_id="spark_card",
        name="灵感火花九宫格抽卡 Skill",
        version="1.5.0",
        category="ideation",
        execution_type="builtin_skill",
        description="按频道/题材/标签生成世界观、主角人设、金手指三组九宫格卡片，并产出完整立项蓝图。",
        input_schema={
            "type": "object",
            "properties": {
                "channel": {"type": "string"},
                "genre": {"type": "string"},
                "tags": {"type": "array", "items": {"type": "string"}},
                "world_index": {"type": "integer", "minimum": 0, "maximum": 8},
                "protagonist_index": {"type": "integer", "minimum": 0, "maximum": 8},
                "golden_finger_index": {"type": "integer", "minimum": 0, "maximum": 8},
            },
        },
        output_mapping={
            "spark_grids": "planning_kits.deconstruction_notes",
            "blueprint": "planning_kits.blueprint_data",
        },
        required_capabilities=["text"],
        allowed_tables=["planning_kits"],
        requested_scopes=["prewriting:read", "prewriting:write"],
    ),
    PluginManifest(
        plugin_id="socratic_check",
        name="苏格拉底式脑洞拷问体检 Skill",
        version="1.5.0",
        category="outline",
        execution_type="builtin_skill",
        description="在建书与大纲前扮演挑剔商业主编，对核心设定抛出逻辑漏洞、战力通胀与留存风险拷问。",
        input_schema={
            "type": "object",
            "properties": {
                "title": {"type": "string"},
                "protagonist": {"type": "object"},
                "golden_finger": {"type": "object"},
                "opening_hook": {"type": "string"},
            },
        },
        output_mapping={"socratic_checks": "planning_kits.blueprint_data.socratic_checks"},
        required_capabilities=["text"],
        allowed_tables=["planning_kits"],
        requested_scopes=["prewriting:read"],
    ),
    PluginManifest(
        plugin_id="csv_ingest_adapter",
        name="文本 / CSV 榜单清洗适配器",
        version="1.5.0",
        category="ingest",
        execution_type="builtin_skill",
        description="将粘贴的榜单纯文本或 CSV 行清洗转换为标准化 BoardItem JSON 契约。",
        input_schema={
            "type": "object",
            "properties": {
                "raw_text": {"type": "string"},
                "csv_text": {"type": "string"},
            },
        },
        output_mapping={"normalized_items": "planning_kits.market_insights.raw_items"},
        required_capabilities=["text"],
        allowed_tables=["planning_kits"],
        requested_scopes=["prewriting:write"],
    ),
    PluginManifest(
        plugin_id="vision_board_adapter",
        name="榜单截图多模态识别适配器",
        version="1.5.0",
        category="ingest",
        execution_type="builtin_skill",
        description="识别榜单截图或截图备注，结构化提取排名、书名、标签与热度指标。",
        input_schema={
            "type": "object",
            "properties": {
                "image_base64": {"type": "string"},
                "screenshot_note": {"type": "string"},
            },
        },
        output_mapping={"normalized_items": "planning_kits.market_insights.raw_items"},
        required_capabilities=["vision", "text"],
        allowed_tables=["planning_kits"],
        requested_scopes=["prewriting:write"],
    ),
)

BUILTIN_MANIFEST_BY_ID: dict[str, PluginManifest] = {
    item.plugin_id: item for item in BUILTIN_PLUGIN_MANIFESTS
}
