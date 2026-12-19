import hashlib
import io
import secrets
from datetime import datetime, timezone
from typing import Optional, Tuple

try:
    import fitz  # PyMuPDF
    HAS_PYMUPDF = True
except ImportError:
    fitz = None
    HAS_PYMUPDF = False

from pypdf import PdfReader, PdfWriter
from reportlab.lib.colors import Color
from reportlab.pdfgen import canvas


class PdfSecurityError(ValueError):
    pass


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def validate_pdf_bytes(pdf_bytes: bytes, max_mb: int = 50, max_pages: int = 500) -> Tuple[str, int, int]:
    if not pdf_bytes or len(pdf_bytes) < 10:
        raise PdfSecurityError("Uploaded file is empty or truncated.")

    max_bytes = max_mb * 1024 * 1024
    if len(pdf_bytes) > max_bytes:
        raise PdfSecurityError(f"PDF exceeds maximum allowed size of {max_mb} MB.")

    # Verify PDF magic header within first 1024 bytes per PDF specification
    if b"%PDF-" not in pdf_bytes[:1024]:
        raise PdfSecurityError("Invalid file signature: missing %PDF- header.")

    if HAS_PYMUPDF:
        try:
            doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        except Exception as exc:
            raise PdfSecurityError(f"Malformed or unreadable PDF: {exc}") from exc
        if doc.needs_pass:
            doc.close()
            raise PdfSecurityError("Master PDF must not already require a password.")
        page_count = doc.page_count
        doc.close()
    else:
        try:
            reader = PdfReader(io.BytesIO(pdf_bytes))
            if reader.is_encrypted:
                raise PdfSecurityError("Master PDF must not already require a password.")
            page_count = len(reader.pages)
        except PdfSecurityError:
            raise
        except Exception as exc:
            raise PdfSecurityError(f"Malformed or unreadable PDF: {exc}") from exc

    if page_count < 1:
        raise PdfSecurityError("PDF must contain at least 1 page.")
    if page_count > max_pages:
        raise PdfSecurityError(f"PDF page count ({page_count}) exceeds limit of {max_pages}.")

    return compute_sha256(pdf_bytes), page_count, len(pdf_bytes)


def build_watermark_label(student_name: str, student_email: str, purchase_id: str) -> str:
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    clean_name = " ".join(student_name.split())[:48]
    return f"Licensed to {clean_name} ({student_email}) | Purchase: {purchase_id} | {ts}"


def _create_overlay_pdf(width: float, height: float, watermark_text: str, page_num: int, total_pages: int) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(width, height))
    # Subtle diagonal watermark
    c.saveState()
    c.setFillColor(Color(0.18, 0.36, 0.62, alpha=0.14))
    c.setFont("Helvetica-Bold", 15)
    c.translate(width / 2.0, height / 2.0)
    c.rotate(35)
    c.drawCentredString(0, 0, watermark_text[:88])
    c.restoreState()

    # Crisp footer stamp
    c.saveState()
    c.setFillColor(Color(0.25, 0.32, 0.42, alpha=0.65))
    c.setFont("Helvetica", 7.5)
    footer = f"{watermark_text} | Page {page_num}/{total_pages}"
    c.drawString(24, 14, footer[:135])
    c.restoreState()
    c.save()
    return buf.getvalue()


def personalize_and_encrypt_pdf(
    master_pdf_bytes: bytes,
    student_name: str,
    student_email: str,
    purchase_id: str,
    user_password: Optional[str] = None,
    encrypt_pdf: bool = True,
    allow_printing: bool = True,
) -> Tuple[bytes, str, int, str, bool]:
    _, page_count, _ = validate_pdf_bytes(master_pdf_bytes)
    watermark_text = build_watermark_label(student_name, student_email, purchase_id)
    owner_password = secrets.token_urlsafe(24)

    if HAS_PYMUPDF:
        doc = fitz.open(stream=master_pdf_bytes, filetype="pdf")
        for idx, page in enumerate(doc):
            rect = page.rect
            # Diagonal stamp
            center = fitz.Point(rect.width * 0.15, rect.height * 0.65)
            page.insert_text(
                center,
                watermark_text[:85],
                fontsize=14,
                fontname="helv",
                color=(0.2, 0.4, 0.68),
                morph=(center, fitz.Matrix(30)),
                overlay=True,
            )
            # Footer stamp
            footer_pt = fitz.Point(24, rect.height - 14)
            page.insert_text(
                footer_pt,
                f"{watermark_text} | Page {idx + 1}/{page_count}",
                fontsize=7.5,
                fontname="helv",
                color=(0.3, 0.35, 0.45),
                overlay=True,
            )

        if encrypt_pdf and user_password:
            perms = fitz.PDF_PERM_ACCESSIBILITY | (fitz.PDF_PERM_PRINT if allow_printing else 0)
            output_bytes = doc.tobytes(
                encryption=fitz.PDF_ENCRYPT_AES_256,
                user_pw=user_password,
                owner_pw=owner_password,
                permissions=perms,
                garbage=3,
                deflate=True,
            )
            is_encrypted = True
        else:
            output_bytes = doc.tobytes(garbage=3, deflate=True)
            is_encrypted = False
        doc.close()
    else:
        reader = PdfReader(io.BytesIO(master_pdf_bytes))
        writer = PdfWriter()
        for idx, page in enumerate(reader.pages):
            width = float(page.mediabox.width)
            height = float(page.mediabox.height)
            overlay_bytes = _create_overlay_pdf(width, height, watermark_text, idx + 1, page_count)
            overlay_reader = PdfReader(io.BytesIO(overlay_bytes))
            page.merge_page(overlay_reader.pages[0])
            writer.add_page(page)

        if encrypt_pdf and user_password:
            writer.encrypt(
                user_password=user_password,
                owner_password=owner_password,
                algorithm="AES-256",
            )
            is_encrypted = True
        else:
            is_encrypted = False

        out_buf = io.BytesIO()
        writer.write(out_buf)
        output_bytes = out_buf.getvalue()

    sha256_hash = compute_sha256(output_bytes)
    return output_bytes, sha256_hash, page_count, watermark_text, is_encrypted


def optimize_master_pdf(pdf_bytes: bytes, max_mb: int = 50, max_pages: int = 500) -> Tuple[bytes, str, int]:
    """Validates and losslessly compresses a master PDF to minimize Supabase Storage footprint."""
    orig_hash, page_count, _ = validate_pdf_bytes(pdf_bytes, max_mb=max_mb, max_pages=max_pages)
    if not HAS_PYMUPDF:
        return pdf_bytes, orig_hash, page_count

    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    try:
        compressed = doc.tobytes(garbage=4, deflate=True, clean=True)
    finally:
        doc.close()

    # Keep whichever is smaller so we never inflate an already-compressed PDF
    final_bytes = compressed if len(compressed) < len(pdf_bytes) else pdf_bytes
    return final_bytes, compute_sha256(final_bytes), page_count
