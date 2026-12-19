from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

_ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_ENV_FILE,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    port: int = 8001
    environment: str = "development"
    pdf_processor_secret: str = ""
    max_pdf_upload_mb: int = 50
    max_pdf_pages: int = 500

    supabase_url: str = ""
    supabase_service_role_key: str = ""
    supabase_masters_bucket: str = "jee-platform-private-masters"
    supabase_generated_bucket: str = "generated-pdfs"
    supabase_temp_bucket: str = "temp-files"


def get_settings() -> Settings:
    return Settings()
