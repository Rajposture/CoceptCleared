from typing import Optional
from urllib.parse import quote
import httpx
from .config import Settings


class SupabaseStorageClient:
    def __init__(self, settings: Settings):
        self.settings = settings

    def _supabase_headers(self, content_type: Optional[str] = None) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {self.settings.supabase_service_role_key}",
            "apikey": self.settings.supabase_service_role_key,
        }
        if content_type:
            headers["Content-Type"] = content_type
        return headers

    def _object_url(self, bucket: str, object_key: str) -> str:
        encoded_key = quote(object_key.lstrip("/"), safe="/")
        return f"{self.settings.supabase_url.rstrip('/')}/storage/v1/object/{bucket}/{encoded_key}"

    def download_from_supabase_masters(self, object_key: str) -> bytes:
        url = self._object_url(self.settings.supabase_masters_bucket, object_key)
        with httpx.Client(timeout=60.0) as client:
            resp = client.get(url, headers=self._supabase_headers())
            resp.raise_for_status()
        return resp.content

    def upload_to_supabase_generated(self, destination_path: str, pdf_bytes: bytes) -> str:
        url = self._object_url(self.settings.supabase_generated_bucket, destination_path)
        headers = self._supabase_headers(content_type="application/pdf")
        headers["x-upsert"] = "true"
        with httpx.Client(timeout=60.0) as client:
            resp = client.post(url, content=pdf_bytes, headers=headers)
            resp.raise_for_status()
        return destination_path

    def upload_to_supabase_temp(
        self,
        destination_path: str,
        payload_bytes: bytes,
        content_type: str = "application/octet-stream",
    ) -> str:
        url = self._object_url(self.settings.supabase_temp_bucket, destination_path)
        headers = self._supabase_headers(content_type=content_type)
        headers["x-upsert"] = "true"
        with httpx.Client(timeout=60.0) as client:
            resp = client.post(url, content=payload_bytes, headers=headers)
            resp.raise_for_status()
        return destination_path

    def delete_from_supabase_bucket(self, bucket: str, object_key: str) -> None:
        url = self._object_url(bucket, object_key)
        with httpx.Client(timeout=30.0) as client:
            resp = client.delete(url, headers=self._supabase_headers())
            resp.raise_for_status()
