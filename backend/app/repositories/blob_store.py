"""BlobStore implementations: MinIO (production) and in-memory (tests)."""

from typing import Any

from minio import Minio
from minio.error import S3Error

from app.core.config import Settings
from app.repositories.base import BlobStore


class MinioBlobStore:
    def __init__(self, settings: Settings) -> None:
        endpoint = settings.s3_endpoint.replace("http://", "").replace("https://", "")
        self._bucket = settings.s3_bucket
        self._client = Minio(
            endpoint,
            access_key=settings.s3_access_key,
            secret_key=settings.s3_secret_key,
            secure=settings.s3_endpoint.startswith("https://"),
        )

    async def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        from io import BytesIO

        self._client.put_object(
            self._bucket,
            key,
            BytesIO(data),
            length=len(data),
            content_type=content_type,
        )
        return f"{self._bucket}/{key}"

    async def get(self, key: str) -> bytes:
        response = self._client.get_object(self._bucket, key)
        try:
            return response.read()
        finally:
            response.close()
            response.release_conn()


class InMemoryBlobStore:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    async def put(self, key: str, data: bytes, content_type: str = "application/octet-stream") -> str:
        self.objects[key] = data
        return key

    async def get(self, key: str) -> bytes:
        return self.objects[key]


def build_blob_store(settings: Settings, in_memory: bool = False) -> BlobStore:
    return InMemoryBlobStore() if in_memory else MinioBlobStore(settings)
