import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { watermarkPdfInNode } from '../src/utils/pdfWatermark';
import { sha256Hex } from '../src/utils/crypto';

describe('Built-in Node.js PDF Watermarker (pdf-lib)', () => {
  it('stamps every page with student watermark and license metadata without external Python service', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([595, 842]);
    doc.addPage([595, 842]);
    const rawBuffer = Buffer.from(await doc.save());

    const result = await watermarkPdfInNode({
      masterPdfBuffer: rawBuffer,
      studentName: 'Aman Thakur 🎓',
      studentEmail: 'rajunofficial2008@gmail.com',
      purchaseCode: 'PUR-20261220-FA3CF79C',
      noteTitle: 'Physics New',
    });

    expect(result.pageCount).toBe(2);
    expect(result.fileSizeBytes).toBeGreaterThan(rawBuffer.length);
    expect(result.sha256Hash).not.toBe(sha256Hex(rawBuffer));
    expect(result.buffer.subarray(0, 8).toString('latin1')).toContain('%PDF-');
    expect(result.watermarkText).toContain('Aman Thakur');
    expect(result.watermarkText).toContain('rajunofficial2008@gmail.com');
    expect(result.watermarkText).toContain('PUR-20261220-FA3CF79C');

    // Verify reloaded PDF is valid and contains provenance metadata
    const reloaded = await PDFDocument.load(result.buffer);
    expect(reloaded.getPageCount()).toBe(2);
    expect(reloaded.getAuthor()).toContain('rajunofficial2008@gmail.com');
    expect(reloaded.getSubject()).toContain('PUR-20261220-FA3CF79C');
  });
});
