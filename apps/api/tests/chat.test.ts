import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { emitChatEvent, subscribeChatEvents, type ChatRealtimeEvent } from '../src/modules/chat/chatEvents';
import { assertValidChatImageBuffer } from '../src/services/storage.service';

describe('Real-Time Admin <-> Student Chat & Attachments', () => {
  const app = createApp();

  it('delivers NEW_MESSAGE and MESSAGES_READ events and cleans up unsubscribed listeners', () => {
    const received: ChatRealtimeEvent[] = [];
    const unsubscribe = subscribeChatEvents((ev) => received.push(ev));

    emitChatEvent({
      type: 'NEW_MESSAGE',
      threadId: 'thread-1',
      studentId: 'student-1',
      message: {
        id: 'msg-1',
        thread_id: 'thread-1',
        sender_id: 'student-1',
        sender_role: 'STUDENT',
        body: 'Check this screenshot please',
        attachment_url: 'https://signed.example.com/chat.png',
        read_at: null,
        created_at: new Date().toISOString(),
      },
    });

    emitChatEvent({
      type: 'MESSAGES_READ',
      threadId: 'thread-1',
      studentId: 'student-1',
      readByRole: 'ADMIN',
      readAt: new Date().toISOString(),
    });

    expect(received).toHaveLength(2);
    expect(received[0].message?.attachment_url).toBe('https://signed.example.com/chat.png');
    expect(received[1].type).toBe('MESSAGES_READ');

    unsubscribe();

    emitChatEvent({
      type: 'THREAD_UPDATED',
      threadId: 'thread-1',
      studentId: 'student-1',
      status: 'RESOLVED',
    });

    expect(received).toHaveLength(2);
  });

  it('validates PNG, JPEG, and WebP magic bytes and blocks SVG XSS or oversized files', () => {
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
    const webpBuf = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 \x00\x00', 'binary');
    const svgXss = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');

    expect(assertValidChatImageBuffer(pngBuf).mimeType).toBe('image/png');
    expect(assertValidChatImageBuffer(jpgBuf).mimeType).toBe('image/jpeg');
    expect(assertValidChatImageBuffer(webpBuf).mimeType).toBe('image/webp');
    expect(() => assertValidChatImageBuffer(svgXss)).toThrow(/Only PNG, JPEG, and WebP/i);
    expect(() => assertValidChatImageBuffer(Buffer.alloc(5 * 1024 * 1024 + 1))).toThrow(/5 MB/i);
  });

  it('enforces authentication on student chat, admin inbox, start-thread, and SSE stream routes', async () => {
    const [r1, r2, r3, r4, r5] = await Promise.all([
      request(app).get('/api/v1/chat/my-thread'),
      request(app).post('/api/v1/chat/my-thread/messages').send({ body: 'Hi' }),
      request(app).get('/api/v1/chat/admin/threads'),
      request(app).post('/api/v1/chat/admin/threads/start').send({ studentId: '00000000-0000-0000-0000-000000000000' }),
      request(app).get('/api/v1/chat/stream'),
    ]);

    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(401);
    expect(r4.status).toBe(401);
    expect(r5.status).toBe(401);
  });
});
