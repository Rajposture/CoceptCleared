import hmac
from fastapi import Depends, FastAPI, File, Header, HTTPException, Response, UploadFile, status
from .config import Settings, get_settings
from .pdf_engine import (
    PdfSecurityError,
    optimize_master_pdf,
    personalize_and_encrypt_pdf,
    validate_pdf_bytes,
)
from .schemas import PersonalizePdfRequest, PersonalizePdfResponse, ValidatePdfResponse
from .storage import SupabaseStorageClient

app = FastAPI(
    title="ConceptCleared JEE PDF Security Processor",
    version="1.0.0",
    docs_url="/docs",
)


def verify_internal_secret(
    x_internal_secret: str = Header(default=""),
    settings: Settings = Depends(get_settings),
) -> None:
    if not settings.pdf_processor_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="PDF_PROCESSOR_SECRET is not configured on service.",
        )
    if not hmac.compare_digest(x_internal_secret, settings.pdf_processor_secret):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal service authentication token.",
        )


@app.get("/health")
def health_check():
    return {"status": "ok", "service": "pdf-processor"}


@app.post(
    "/api/v1/pdf/validate",
    response_model=ValidatePdfResponse,
    dependencies=[Depends(verify_internal_secret)],
)
async def validate_uploaded_pdf(
    file: UploadFile = File(...),
    settings: Settings = Depends(get_settings),
):
    raw = await file.read()
    try:
        sha256_hash, page_count, file_size = validate_pdf_bytes(
            raw,
            max_mb=settings.max_pdf_upload_mb,
            max_pages=settings.max_pdf_pages,
        )
    except PdfSecurityError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    return ValidatePdfResponse(
        valid=True,
        sha256_hash=sha256_hash,
        page_count=page_count,
        file_size_bytes=file_size,
    )


@app.post(
    "/api/v1/pdf/optimize",
    dependencies=[Depends(verify_internal_secret)],
)
async def optimize_uploaded_pdf(
    file: UploadFile = File(...),
    settings: Settings = Depends(get_settings),
):
    raw = await file.read()
    try:
        optimized_bytes, sha256_hash, page_count = optimize_master_pdf(
            raw,
            max_mb=settings.max_pdf_upload_mb,
            max_pages=settings.max_pdf_pages,
        )
    except PdfSecurityError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc

    return Response(
        content=optimized_bytes,
        media_type="application/pdf",
        headers={
            "X-Pdf-Page-Count": str(page_count),
            "X-Pdf-Sha256": sha256_hash,
            "X-Pdf-Original-Bytes": str(len(raw)),
            "X-Pdf-Optimized-Bytes": str(len(optimized_bytes)),
        },
    )


@app.post(
    "/api/v1/pdf/personalize",
    response_model=PersonalizePdfResponse,
    dependencies=[Depends(verify_internal_secret)],
)
def personalize_pdf_artifact(
    req: PersonalizePdfRequest,
    settings: Settings = Depends(get_settings),
):
    storage = SupabaseStorageClient(settings)
    try:
        master_bytes = storage.download_from_supabase_masters(req.storage_object_key)
        output_bytes, sha256_hash, page_count, watermark_text, is_encrypted = personalize_and_encrypt_pdf(
            master_pdf_bytes=master_bytes,
            student_name=req.student_name,
            student_email=req.student_email,
            purchase_id=req.purchase_id,
            user_password=req.user_password,
            encrypt_pdf=req.encrypt_pdf,
            allow_printing=req.allow_printing,
        )
        stored_path = storage.upload_to_supabase_generated(req.supabase_destination_path, output_bytes)
    except PdfSecurityError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=f"Storage/processing failed: {exc}") from exc

    return PersonalizePdfResponse(
        supabase_object_path=stored_path,
        sha256_hash=sha256_hash,
        page_count=page_count,
        file_size_bytes=len(output_bytes),
        watermark_text=watermark_text,
        is_encrypted=is_encrypted,
    )
