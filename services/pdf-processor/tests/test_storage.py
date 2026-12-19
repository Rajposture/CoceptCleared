import os
import sys
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from app.config import Settings
from app.storage import SupabaseStorageClient


class TestSupabaseStorageClient(unittest.TestCase):
    def setUp(self):
        self.settings = Settings(
            supabase_url="https://demo.supabase.co",
            supabase_service_role_key="service-role-secret",
            supabase_masters_bucket="jee-platform-private-masters",
            supabase_generated_bucket="generated-pdfs",
            supabase_temp_bucket="temp-files",
        )
        self.storage = SupabaseStorageClient(self.settings)

    def test_download_from_supabase_masters_uses_private_bucket(self):
        mock_resp = MagicMock()
        mock_resp.content = b"%PDF-1.4 sample"
        mock_client = MagicMock()
        mock_client.__enter__.return_value = mock_client
        mock_client.get.return_value = mock_resp

        with patch("app.storage.httpx.Client", return_value=mock_client):
            data = self.storage.download_from_supabase_masters("masters/notes/123/v1.pdf")

        self.assertEqual(data, b"%PDF-1.4 sample")
        mock_client.get.assert_called_once_with(
            "https://demo.supabase.co/storage/v1/object/jee-platform-private-masters/masters/notes/123/v1.pdf",
            headers={
                "Authorization": "Bearer service-role-secret",
                "apikey": "service-role-secret",
            },
        )
        mock_resp.raise_for_status.assert_called_once()

    def test_upload_to_supabase_generated_sets_pdf_headers(self):
        mock_resp = MagicMock()
        mock_client = MagicMock()
        mock_client.__enter__.return_value = mock_client
        mock_client.post.return_value = mock_resp

        with patch("app.storage.httpx.Client", return_value=mock_client):
            out = self.storage.upload_to_supabase_generated("user/pur/v1.pdf", b"%PDF-watermarked")

        self.assertEqual(out, "user/pur/v1.pdf")
        mock_client.post.assert_called_once_with(
            "https://demo.supabase.co/storage/v1/object/generated-pdfs/user/pur/v1.pdf",
            content=b"%PDF-watermarked",
            headers={
                "Authorization": "Bearer service-role-secret",
                "apikey": "service-role-secret",
                "Content-Type": "application/pdf",
                "x-upsert": "true",
            },
        )
        mock_resp.raise_for_status.assert_called_once()

    def test_upload_and_delete_temp_file(self):
        mock_resp = MagicMock()
        mock_client = MagicMock()
        mock_client.__enter__.return_value = mock_client
        mock_client.post.return_value = mock_resp
        mock_client.delete.return_value = mock_resp

        with patch("app.storage.httpx.Client", return_value=mock_client):
            path = self.storage.upload_to_supabase_temp("tmp/job-1.bin", b"tempdata")
            self.storage.delete_from_supabase_bucket("temp-files", path)

        mock_client.post.assert_called_once()
        mock_client.delete.assert_called_once_with(
            "https://demo.supabase.co/storage/v1/object/temp-files/tmp/job-1.bin",
            headers={
                "Authorization": "Bearer service-role-secret",
                "apikey": "service-role-secret",
            },
        )


if __name__ == "__main__":
    unittest.main()
