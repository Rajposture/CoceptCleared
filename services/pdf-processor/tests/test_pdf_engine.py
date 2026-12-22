import io
import os
import sys
import unittest
from pypdf import PdfReader
from reportlab.pdfgen import canvas

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from app.pdf_engine import (
    PdfSecurityError,
    optimize_master_pdf,
    personalize_and_encrypt_pdf,
    validate_pdf_bytes,
)


def make_sample_pdf(pages: int = 2) -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    for idx in range(pages):
        c.drawString(72, 720, f"JEE Rotational Motion Master Notes - Page {idx + 1}")
        c.showPage()
    c.save()
    return buf.getvalue()


class TestPdfSecurityEngine(unittest.TestCase):
    def test_valid_pdf_passes_validation_and_hashes(self):
        raw = make_sample_pdf(pages=3)
        digest, page_count, size = validate_pdf_bytes(raw)
        self.assertEqual(len(digest), 64)
        self.assertEqual(page_count, 3)
        self.assertEqual(size, len(raw))

    def test_non_pdf_file_is_rejected(self):
        with self.assertRaises(PdfSecurityError):
            validate_pdf_bytes(b"NOT_A_PDF_EXECUTABLE_PAYLOAD")

    def test_empty_file_is_rejected(self):
        with self.assertRaises(PdfSecurityError):
            validate_pdf_bytes(b"")

    def test_watermark_and_aes256_encryption_enforced(self):
        raw = make_sample_pdf(pages=2)
        out_bytes, digest, page_count, wm_text, is_encrypted = personalize_and_encrypt_pdf(
            master_pdf_bytes=raw,
            purchase_id="PUR-20261211-ABCD1234",
            user_password="StrongPdfPass99!",
            encrypt_pdf=True,
        )
        self.assertTrue(is_encrypted)
        self.assertEqual(page_count, 2)
        self.assertIn("PUR-20261211-ABCD1234", wm_text)
        self.assertNotIn("Aarav Sharma", wm_text)
        self.assertNotIn("@", wm_text)
        self.assertEqual(len(digest), 64)

        reader = PdfReader(io.BytesIO(out_bytes))
        self.assertTrue(reader.is_encrypted)
        # Wrong password fails
        self.assertEqual(reader.decrypt("WrongPassword"), 0)
        # Individualized password succeeds
        self.assertGreater(reader.decrypt("StrongPdfPass99!"), 0)
        extracted = reader.pages[0].extract_text()
        self.assertIn("PUR-20261211-ABCD1234", extracted)
        self.assertNotIn("Aarav Sharma", extracted)
        self.assertNotIn("aarav@example.com", extracted)

    def test_optimize_master_pdf_preserves_valid_pages_and_hashes(self):
        raw = make_sample_pdf(pages=2)
        opt_bytes, digest, page_count = optimize_master_pdf(raw)
        self.assertEqual(page_count, 2)
        self.assertEqual(len(digest), 64)
        self.assertLessEqual(len(opt_bytes), len(raw))
        self.assertIn(b"%PDF-", opt_bytes[:1024])


if __name__ == "__main__":
    unittest.main()
