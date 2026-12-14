from typing import Any, Protocol, runtime_checkable


@runtime_checkable
class StateStore(Protocol):
    """Authoritative relational state (PostgreSQL)."""

    async def fetch_one(self, sql: str, params: dict[str, Any] | None = None) -> dict[str, Any] | None: ...

    async def fetch_all(self, sql: str, params: dict[str, Any] | None = None) -> list[dict[str, Any]]: ...

    async def execute(self, sql: str, params: dict[str, Any] | None = None) -> int: ...

    async def update_versioned(
        self,
        table: str,
        row_id: str,
        workspace_id: str,
        expected_version: int,
        values: dict[str, Any],
    ) -> bool: ...


@runtime_checkable
class JobQueue(Protocol):
    """Async side-effect queue (ARQ / Redis)."""

    async def enqueue(self, task: str, payload: dict[str, Any]) -> str: ...


@runtime_checkable
class BlobStore(Protocol):
    """Object storage (MinIO / S3-compatible)."""

    async def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str: ...

    async def get(self, key: str) -> bytes: ...
