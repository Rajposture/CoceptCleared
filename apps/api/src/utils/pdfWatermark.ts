import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { sha256Hex } from './crypto';

function toWinAnsiSafe(input: string): string {
  // Helvetica standard font supports printable WinAnsi (ASCII 0x20-0x7E) safely without throwing
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface NodeWatermarkResult {
  buffer: Buffer;
  sha256Hash: string;
  pageCount: number;
  fileSizeBytes: number;
  watermarkText: string;
}

/**
 * Pure-Node.js per-student PDF watermarker powered by pdf-lib.
 * Stamps every page with a diagonal student license watermark + subtle secondary stamp + bottom footer
 * and embeds purchase provenance in PDF metadata. Never depends on an external Python service.
 */
export async function watermarkPdfInNode(params: {
  masterPdfBuffer: Buffer;
  studentName: string;
  studentEmail: string;
  purchaseCode: string;
  noteTitle?: string;
}): Promise<NodeWatermarkResult> {
  const safeName = toWinAnsiSafe(params.studentName || 'Student');
  const safeEmail = toWinAnsiSafe(params.studentEmail || '');
  const safeCode = toWinAnsiSafe(params.purchaseCode || '');
  const year = new Date().getFullYear();

  const watermarkText = `Licensed to ${safeName} (${safeEmail}) | ${safeCode} | ${year}`;
  const footerText = `ConceptCleared MHT-CET  |  Licensed to ${safeName} (${safeEmail})  |  Ref: ${safeCode}`;

  const pdfDoc = await PDFDocument.load(params.masterPdfBuffer, {
    ignoreEncryption: true,
    updateMetadata: false,
  });

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = pdfDoc.getPages();

  for (const page of pages) {
    const { width, height } = page.getSize();

    // Scale diagonal font smoothly so long emails never clip off narrow pages
    const diagonalFontSize = Math.max(10, Math.min(18, Math.floor(width / 36)));
    const textWidth = fontBold.widthOfTextAtSize(watermarkText, diagonalFontSize);
    const angleRad = (32 * Math.PI) / 180;
    const centerX = width / 2 - (textWidth * Math.cos(angleRad)) / 2;
    const centerY = height / 2 - (textWidth * Math.sin(angleRad)) / 2;

    // 1. Primary center diagonal watermark
    page.drawText(watermarkText, {
      x: Math.max(24, centerX),
      y: Math.max(60, centerY),
      size: diagonalFontSize,
      font: fontBold,
      color: rgb(0.12, 0.38, 0.68),
      opacity: 0.18,
      rotate: degrees(32),
    });

    // 2. Subtle upper-left & lower-right repeat marks (resistant to casual cropping)
    const repeatText = `ConceptCleared | ${safeEmail} | ${safeCode}`;
    const repeatSize = Math.max(9, Math.min(13, Math.floor(width / 48)));
    page.drawText(repeatText, {
      x: width * 0.1,
      y: height * 0.72,
      size: repeatSize,
      font: fontRegular,
      color: rgb(0.25, 0.42, 0.62),
      opacity: 0.11,
      rotate: degrees(32),
    });
    page.drawText(repeatText, {
      x: width * 0.18,
      y: height * 0.22,
      size: repeatSize,
      font: fontRegular,
      color: rgb(0.25, 0.42, 0.62),
      opacity: 0.11,
      rotate: degrees(32),
    });

    // 3. Crisp footer provenance line at the bottom of every page
    const footerSize = 8;
    const footerWidth = fontRegular.widthOfTextAtSize(footerText, footerSize);
    page.drawText(footerText, {
      x: Math.max(18, (width - footerWidth) / 2),
      y: 12,
      size: footerSize,
      font: fontRegular,
      color: rgb(0.32, 0.39, 0.49),
      opacity: 0.78,
    });
  }

  // Embed forensic provenance in PDF document properties
  if (params.noteTitle) {
    pdfDoc.setTitle(toWinAnsiSafe(params.noteTitle));
  }
  pdfDoc.setAuthor(`ConceptCleared (Licensed to ${safeEmail})`);
  pdfDoc.setSubject(`Protected Study Material | Ref: ${safeCode}`);
  pdfDoc.setKeywords(['ConceptCleared', 'MHT-CET', safeCode, safeEmail]);
  pdfDoc.setProducer('ConceptCleared Secure PDF Engine');

  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  const buffer = Buffer.from(outBytes);

  return {
    buffer,
    sha256Hash: sha256Hex(buffer),
    pageCount: pages.length,
    fileSizeBytes: buffer.length,
    watermarkText,
  };
}
