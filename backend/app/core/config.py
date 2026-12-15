from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=("../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    database_url: str = "postgresql+asyncpg://novel:novel_dev_pass@localhost:5432/novel_db"
    redis_url: str = "redis://localhost:6379/0"

    s3_endpoint: str = "http://localhost:9000"
    s3_access_key: str = "minioadmin"
    s3_secret_key: str = "minioadmin123"
    s3_bucket: str = "novel-assets"

    encryption_secret_key: str = "replace_with_32_byte_base64_key"
    mcp_dev_token: str = "dev_mcp_token_replace_me"

    embedding_provider: str = "openai_compatible"
    embedding_base_url: str = "https://api.siliconflow.cn/v1"
    embedding_api_key: str = ""
    embedding_model: str = "BAAI/bge-m3"
    embedding_mock: bool = False

    default_llm_model: str = "deepseek/deepseek-chat"
    default_llm_base_url: str = ""
    default_llm_api_key: str = ""
    llm_mock_mode: bool = False

    # Sidecar semantic review: independent model + bounded cost/latency budget.
    # Leave sidecar_llm_model empty to fall back to default_llm_model.
    sidecar_llm_model: str = ""
    sidecar_timeout_seconds: float = 60.0
    sidecar_max_tokens: int = 600
    sidecar_reasoning_effort: str = "low"
    sidecar_max_retries: int = 1

    langfuse_public_key: str = ""
    langfuse_secret_key: str = ""
    langfuse_host: str = "https://cloud.langfuse.com"

    workspace_header: str = "X-Workspace-ID"
    user_header: str = "X-User-ID"

    # Only these eight SSE event names are permitted by the contract.
    sse_events: tuple[str, ...] = (
        "step_change",
        "outline_delta",
        "wait_confirm",
        "draft_delta",
        "gate_warning",
        "deslop_diff",
        "completed",
        "error",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()
