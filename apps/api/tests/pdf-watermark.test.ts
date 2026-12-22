import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { watermarkPdfInNode } from '../src/utils/pdfWatermark';
import { sha256Hex } from '../src/utils/crypto';

describe('Built-in Node.js PDF Watermarker (pdf-lib)', () => {
  it('stamps every page without including student identity in the content or metadata', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    doc.addPage([595, 842]);
    const rawBuffer = Buffer.from(await doc.save());

    const result = await watermarkPdfInNode({
      masterPdfBuffer: rawBuffer,
      purchaseCode: 'PUR-20261220-FA3CF79C',
      noteTitle: 'Physics New',
    });

    expect(result.pageCount).toBe(2);
    expect(result.fileSizeBytes).toBeGreaterThan(rawBuffer.length);
    expect(result.sha256Hash).not.toBe(sha256Hex(rawBuffer));
    expect(result.buffer.subarray(0, 8).toString('latin1')).toContain('%PDF-');
    expect(result.watermarkText).toContain('PUR-20261220-FA3CF79C');
    expect(result.watermarkText).not.toContain('@');

    // Verify the PDF metadata contains no student identity.
    const reloaded = await PDFDocument.load(result.buffer);
    expect(reloaded.getPageCount()).toBe(2);
    expect(reloaded.getAuthor()).toBe('ConceptCleared');
    expect(reloaded.getSubject()).toContain('PUR-20261220-FA3CF79C');
    expect(reloaded.getKeywords()).not.toContain('rajunofficial2008@gmail.com');
  });
});
