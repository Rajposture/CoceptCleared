import { describe, expect, it } from 'vitest';
import {
  buildWhatsAppMaterialMessage,
  buildWhatsAppMaterialUrl,
  SUPPORT_WHATSAPP_NUMBER,
} from '../src/lib/whatsapp';

describe('WhatsApp Study Material Fallback Helper', () => {
  it('targets +91 98924 97879 and encodes structured request details cleanly', () => {
    expect(SUPPORT_WHATSAPP_NUMBER).toBe('919892497879');

    const msg = buildWhatsAppMaterialMessage({
      materialName: 'Electrostatics PYQ Booklet',
      subject: 'Physics',
      examLevel: 'JEE Main & Advanced',
      details: 'Need handwritten derivations',
      studentName: 'Aman Thakur',
      studentEmail: 'aman@example.com',
    });

    expect(msg).toContain('Electrostatics PYQ Booklet');
    expect(msg).toContain('Physics');
    expect(msg).toContain('Aman Thakur (aman@example.com)');

    const url = buildWhatsAppMaterialUrl({
      materialName: 'Electrostatics PYQ Booklet',
      subject: 'Physics',
      examLevel: 'JEE Main & Advanced',
    });

    expect(url.startsWith('https://wa.me/919892497879?text=')).toBe(true);
    expect(decodeURIComponent(url.split('?text=')[1])).toContain('Electrostatics PYQ Booklet');
  });
});
