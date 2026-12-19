from typing import Optional
from pydantic import BaseModel, Field


class ValidatePdfResponse(BaseModel):
    valid: bool
    sha256_hash: str
    page_count: int
    file_size_bytes: int


class PersonalizePdfRequest(BaseModel):
    storage_object_key: str = Field(..., min_length=3)
    supabase_destination_path: str = Field(..., min_length=3)
    student_name: str = Field(..., min_length=1, max_length=120)
    student_email: str = Field(..., min_length=3, max_length=255)
    purchase_id: str = Field(..., min_length=3, max_length=100)
    user_password: Optional[str] = Field(default=None, min_length=6, max_length=64)
    encrypt_pdf: bool = True
    allow_printing: bool = True


class PersonalizePdfResponse(BaseModel):
    supabase_object_path: str
    sha256_hash: str
    page_count: int
    file_size_bytes: int
    watermark_text: str
    is_encrypted: bool
