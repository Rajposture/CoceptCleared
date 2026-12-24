import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { supabaseAdmin } from '../../config/supabase';
import { requireAuth } from '../../middleware/auth';
import { requireRole } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { chatSendRateLimiter, chatTypingRateLimiter } from '../../middleware/rateLimit';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { createInAppNotification } from '../../services/notification.service';
import { sendPushToUser } from '../../services/push.service';
import {
  CHAT_RETENTION_DAYS,
  createSignedChatImageUrl,
  uploadPrivateChatImage,
} from '../../services/storage.service';

function getChatRetentionCutoffIso(): string {
  return new Date(Date.now() - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
}
import { emitChatEvent, subscribeChatEvents, type ChatMessagePayload } from './chatEvents';

export const chatRouter = Router();

const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB max screenshot / photo
    files: 1,
  },
});

// Handle multipart/form-data cleanly while still allowing plain application/json requests
function optionalImageUpload(req: Request, res: Response, next: NextFunction) {
  const ct = (req.headers['content-type'] || '').toLowerCase();
  if (!ct.includes('multipart/form-data')) {
    return next();
  }
  chatUpload.single('image')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(Errors.badRequest('Image exceeds maximum 5 MB limit'));
      }
      return next(Errors.badRequest(err.message));
    }
    if (err) return next(err);
    return next();
  });
}

// Never cache real-time chat responses
chatRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  next();
});

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMG_PREFIX_REGEX = /^\[\[img:(chat\/[0-9a-f-]{36}\/[0-9]+-[0-9a-f]{12}\.(?:png|jpg|webp))\]\](?:\n([\s\S]*))?$/i;

const threadStatusSchema = z.object({
  status: z.enum(['OPEN', 'RESOLVED']),
});

const typingSchema = z.object({
  isTyping: z.boolean(),
});

function formatPreviewText(cleanCaption: string, hasImage: boolean, imageFallback: string): string {
  // Strip optional quote-reply header (`> [Name]: ...\n\nactual text`) for crisp inbox previews
  const stripped = cleanCaption.replace(/^> \[[^\]]+\]:[^\n]*\n\n/, '').trim() || cleanCaption;
  if (hasImage) {
    return stripped ? `📷 ${stripped}`.slice(0, 140) : imageFallback;
  }
  return stripped.slice(0, 140);
}

const startThreadSchema = z.object({
  studentId: z.string().uuid('Valid student ID is required'),
});

/** Strip any manually typed [[img:...]] tokens so a user can NEVER forge a storage object key */
function sanitizeUserBody(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\[\[img:[^\]]*\]\]/gi, '')
    .trim()
    .slice(0, 1850);
}

function encodeStoredMessage(cleanCaption: string, objectKey?: string): string {
  if (!objectKey) return cleanCaption;
  return cleanCaption ? `[[img:${objectKey}]]\n${cleanCaption}` : `[[img:${objectKey}]]`;
}

function decodeStoredMessage(rawBody: string, expectedThreadId: string): {
  body: string;
  objectKey: string | null;
} {
  const match = rawBody.match(IMG_PREFIX_REGEX);
  if (!match) {
    return { body: rawBody, objectKey: null };
  }
  const objectKey = match[1];
  const caption = (match[2] ?? '').trim();
  // Strict per-thread ownership check on the embedded key
  if (!objectKey.startsWith(`chat/${expectedThreadId}/`)) {
    return { body: caption, objectKey: null };
  }
  return { body: caption, objectKey };
}

interface RawMessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_role: 'STUDENT' | 'ADMIN';
  body: string;
  read_at: string | null;
  created_at: string;
}

async function hydrateMessages(rows: RawMessageRow[], threadId: string): Promise<ChatMessagePayload[]> {
  return Promise.all(
    rows.map(async (row) => {
      const { body, objectKey } = decodeStoredMessage(row.body, threadId);
      const attachmentUrl = objectKey ? await createSignedChatImageUrl(objectKey, 3600) : null;
      return {
        id: row.id,
        thread_id: row.thread_id,
        sender_id: row.sender_id,
        sender_role: row.sender_role,
        body,
        attachment_url: attachmentUrl,
        read_at: row.read_at,
        created_at: row.created_at,
      };
    })
  );
}

function isMissingChatTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = 'message' in err ? String((err as { message?: unknown }).message) : '';
  return code === 'PGRST205' || code === '42P01' || /chat_threads|chat_messages/i.test(msg);
}

function forwardChatError(err: unknown, next: NextFunction) {
  if (isMissingChatTableError(err)) {
    return next(
      Errors.serviceUnavailable(
        'Chat tables are not initialized in Supabase yet. Run migration 20260101000011_realtime_chat.sql in Supabase SQL Editor.'
      )
    );
  }
  return next(err);
}

async function ensureStudentThread(studentId: string) {
  const { data: existing, error: selErr } = await supabaseAdmin
    .from('chat_threads')
    .select('*')
    .eq('student_id', studentId)
    .maybeSingle();

  if (selErr) throw selErr;
  if (existing) return existing;

  const { data: created, error: insErr } = await supabaseAdmin
    .from('chat_threads')
    .insert({
      student_id: studentId,
      status: 'OPEN',
    })
    .select('*')
    .single();

  if (insErr) {
    if (insErr.code === '23505') {
      const { data: retry, error: retryErr } = await supabaseAdmin
        .from('chat_threads')
        .select('*')
        .eq('student_id', studentId)
        .single();
      if (retryErr) throw retryErr;
      return retry;
    }
    throw insErr;
  }

  return created;
}

// ============================================================================
// REAL-TIME SSE STREAM (Works for both Student & Admin Dashboards)
// ============================================================================
chatRouter.get('/stream', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    const queryToken = typeof req.query.token === 'string' ? req.query.token : '';
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken.trim();

    if (!token) {
      return next(Errors.unauthorized('Authentication token required for live chat stream'));
    }

    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data.user) {
      return next(Errors.unauthorized('Invalid or expired session token'));
    }

    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('id, role, status')
      .eq('id', data.user.id)
      .single();

    if (!profile || profile.status === 'SUSPENDED') {
      return next(Errors.forbidden('Account is suspended or inactive'));
    }

    // Guard against client disconnecting while auth/profile queries were still in flight
    if (req.destroyed || res.writableEnded || res.destroyed) {
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let closed = false;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let unsubscribe: (() => void) | null = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    };

    try {
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, role: profile.role })}\n\n`);
    } catch {
      cleanup();
      return;
    }

    unsubscribe = subscribeChatEvents((event) => {
      if (closed || res.writableEnded || res.destroyed) {
        cleanup();
        return;
      }
      if (profile.role !== 'ADMIN' && event.studentId !== profile.id) {
        return;
      }
      try {
        res.write(`event: chat\ndata: ${JSON.stringify(event)}\n\n`);
      } catch {
        cleanup();
      }
    });

    heartbeat = setInterval(() => {
      if (closed || res.writableEnded || res.destroyed) {
        cleanup();
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        cleanup();
      }
    }, 25_000);

    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  } catch (err) {
    return next(err);
  }
});

// ============================================================================
// UNREAD BADGE COUNTER (Lightweight endpoint for Dashboard & Admin tabs)
// ============================================================================
chatRouter.get('/unread-count', requireAuth, async (req, res, next) => {
  try {
    if (req.user!.role === 'ADMIN') {
      const { data, error } = await supabaseAdmin
        .from('chat_threads')
        .select('admin_unread_count')
        .gt('admin_unread_count', 0);

      if (error) {
        if (isMissingChatTableError(error)) {
          return sendSuccess(res, { unreadCount: 0, unreadThreads: 0 });
        }
        throw error;
      }

      const rows = data || [];
      const unreadCount = rows.reduce((sum, r) => sum + Number(r.admin_unread_count || 0), 0);
      return sendSuccess(res, { unreadCount, unreadThreads: rows.length });
    }

    const { data, error } = await supabaseAdmin
      .from('chat_threads')
      .select('student_unread_count')
      .eq('student_id', req.user!.id)
      .maybeSingle();

    if (error) {
      if (isMissingChatTableError(error)) {
        return sendSuccess(res, { unreadCount: 0, unreadThreads: 0 });
      }
      throw error;
    }

    const unreadCount = Number(data?.student_unread_count || 0);
    return sendSuccess(res, { unreadCount, unreadThreads: unreadCount > 0 ? 1 : 0 });
  } catch (err) {
    return forwardChatError(err, next);
  }
});

// ============================================================================
// STUDENT DASHBOARD CHAT ENDPOINTS
// ============================================================================
chatRouter.get('/my-thread', requireAuth, async (req, res, next) => {
  try {
    if (req.user!.role === 'ADMIN') {
      return next(Errors.forbidden('Admins should use the Admin Chat Inbox'));
    }

    const thread = await ensureStudentThread(req.user!.id);
    const after = typeof req.query.after === 'string' && req.query.after.trim() ? req.query.after.trim() : null;
    if (after && Number.isNaN(Date.parse(after))) {
      return next(Errors.badRequest('Invalid "after" timestamp parameter'));
    }

    const cutoffIso = getChatRetentionCutoffIso();
    let query = supabaseAdmin
      .from('chat_messages')
      .select('id, thread_id, sender_id, sender_role, body, read_at, created_at')
      .eq('thread_id', thread.id);

    if (after) {
      const effectiveAfter = Date.parse(after) > Date.parse(cutoffIso) ? after : cutoffIso;
      query = query.gt('created_at', effectiveAfter).order('created_at', { ascending: true }).limit(150);
    } else {
      // Only return messages within the 7-day rolling window (most recent 150)
      query = query.gte('created_at', cutoffIso).order('created_at', { ascending: false }).limit(150);
    }

    const { data: rawMessages, error: msgErr } = await query;
    if (msgErr) throw msgErr;

    const orderedRaw = after ? (rawMessages || []) : [...(rawMessages || [])].reverse();
    const messages = await hydrateMessages(orderedRaw as RawMessageRow[], thread.id);

    const hasUnread =
      Number(thread.student_unread_count || 0) > 0 ||
      messages.some((m) => m.sender_role === 'ADMIN' && !m.read_at);

    if (hasUnread) {
      const nowIso = new Date().toISOString();
      await Promise.all([
        supabaseAdmin
          .from('chat_messages')
          .update({ read_at: nowIso })
          .eq('thread_id', thread.id)
          .eq('sender_role', 'ADMIN')
          .is('read_at', null),
        supabaseAdmin
          .from('chat_threads')
          .update({ student_unread_count: 0 })
          .eq('id', thread.id),
      ]);
      thread.student_unread_count = 0;

      emitChatEvent({
        type: 'MESSAGES_READ',
        threadId: thread.id,
        studentId: req.user!.id,
        readByRole: 'STUDENT',
        readAt: nowIso,
      });
    }

    return sendSuccess(res, {
      thread,
      messages,
    });
  } catch (err) {
    return forwardChatError(err, next);
  }
});

chatRouter.post(
  '/my-thread/messages',
  requireAuth,
  chatSendRateLimiter,
  optionalImageUpload,
  async (req, res, next) => {
    try {
      if (req.user!.role === 'ADMIN') {
        return next(Errors.forbidden('Admins should reply via the Admin Chat Inbox'));
      }

      const cleanCaption = sanitizeUserBody(req.body?.body);
      const imageFile = req.file;

      if (!cleanCaption && !imageFile) {
        return next(Errors.badRequest('Please type a message or attach a photo / screenshot'));
      }

      const thread = await ensureStudentThread(req.user!.id);
      const nowIso = new Date().toISOString();

      let uploadedKey: string | undefined;
      let signedImageUrl: string | null = null;
      if (imageFile) {
        const uploaded = await uploadPrivateChatImage({
          threadId: thread.id,
          buffer: imageFile.buffer,
          uploadedBy: req.user!.id,
        });
        uploadedKey = uploaded.objectKey;
        signedImageUrl = await createSignedChatImageUrl(uploaded.objectKey, 3600);
      }

      const storedBody = encodeStoredMessage(cleanCaption, uploadedKey);

      const { data: message, error: msgErr } = await supabaseAdmin
        .from('chat_messages')
        .insert({
          thread_id: thread.id,
          sender_id: req.user!.id,
          sender_role: 'STUDENT',
          body: storedBody,
        })
        .select('id, thread_id, sender_id, sender_role, body, read_at, created_at')
        .single();

      if (msgErr || !message) throw msgErr || new Error('Failed to send message');

      const preview = formatPreviewText(cleanCaption, Boolean(uploadedKey), '📷 Sent a screenshot / photo');

      const nextAdminUnread = Number(thread.admin_unread_count || 0) + 1;

      const { data: updatedThread } = await supabaseAdmin
        .from('chat_threads')
        .update({
          status: 'OPEN',
          last_message_preview: preview,
          last_message_at: nowIso,
          admin_unread_count: nextAdminUnread,
          student_unread_count: 0,
        })
        .eq('id', thread.id)
        .select('*')
        .single();

      const hydratedMessage: ChatMessagePayload = {
        id: message.id,
        thread_id: message.thread_id,
        sender_id: message.sender_id,
        sender_role: 'STUDENT',
        body: cleanCaption,
        attachment_url: signedImageUrl,
        read_at: message.read_at,
        created_at: message.created_at,
      };

      emitChatEvent({
        type: 'TYPING',
        threadId: thread.id,
        studentId: req.user!.id,
        senderRole: 'STUDENT',
        isTyping: false,
      });

      emitChatEvent({
        type: 'NEW_MESSAGE',
        threadId: thread.id,
        studentId: req.user!.id,
        message: hydratedMessage,
        status: 'OPEN',
        lastMessagePreview: preview,
        lastMessageAt: nowIso,
      });

      return sendSuccess(
        res,
        {
          message: hydratedMessage,
          thread: updatedThread ?? thread,
        },
        'Message sent',
        201
      );
    } catch (err) {
      return forwardChatError(err, next);
    }
  }
);

// Lightweight real-time typing indicator (Student -> Admin, zero DB writes)
chatRouter.post('/my-thread/typing', requireAuth, chatTypingRateLimiter, validateBody(typingSchema), async (req, res, next) => {
  try {
    if (req.user!.role === 'ADMIN') {
      return sendSuccess(res, { ok: true });
    }
    const { data: thread } = await supabaseAdmin
      .from('chat_threads')
      .select('id')
      .eq('student_id', req.user!.id)
      .maybeSingle();

    if (thread?.id) {
      emitChatEvent({
        type: 'TYPING',
        threadId: thread.id,
        studentId: req.user!.id,
        senderRole: 'STUDENT',
        isTyping: Boolean(req.body.isTyping),
      });
    }
    return sendSuccess(res, { ok: true });
  } catch (err) {
    return forwardChatError(err, next);
  }
});

// ============================================================================
// ADMIN DASHBOARD CHAT INBOX ENDPOINTS
// ============================================================================
chatRouter.get('/admin/threads', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';

    let query = supabaseAdmin
      .from('chat_threads')
      .select(
        'id, student_id, status, last_message_preview, last_message_at, student_unread_count, admin_unread_count, created_at, profiles:student_id(id, full_name, email, avatar_url, target_exam, target_year)'
      )
      .order('last_message_at', { ascending: false })
      .limit(200);

    if (statusFilter === 'OPEN' || statusFilter === 'RESOLVED') {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query;
    if (error) throw error;

    let threads = (data || []).map((row) => {
      const student = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
      return {
        id: row.id,
        student_id: row.student_id,
        status: row.status,
        last_message_preview: row.last_message_preview,
        last_message_at: row.last_message_at,
        student_unread_count: row.student_unread_count,
        admin_unread_count: row.admin_unread_count,
        created_at: row.created_at,
        student: student || null,
      };
    });

    if (search) {
      threads = threads.filter((t) => {
        const name = (t.student?.full_name || '').toLowerCase();
        const email = (t.student?.email || '').toLowerCase();
        const preview = (t.last_message_preview || '').toLowerCase();
        return name.includes(search) || email.includes(search) || preview.includes(search);
      });
    }

    return sendSuccess(res, threads);
  } catch (err) {
    return forwardChatError(err, next);
  }
});

// Admin can initiate or open a chat thread with any registered student
chatRouter.post(
  '/admin/threads/start',
  requireAuth,
  requireRole('ADMIN'),
  validateBody(startThreadSchema),
  async (req, res, next) => {
    try {
      const { studentId } = req.body as { studentId: string };
      const { data: studentProfile } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, email, avatar_url, target_exam, target_year, role')
        .eq('id', studentId)
        .maybeSingle();

      if (!studentProfile) {
        return next(Errors.notFound('Student account not found'));
      }

      const thread = await ensureStudentThread(studentId);
      return sendSuccess(res, {
        ...thread,
        student: studentProfile,
      });
    } catch (err) {
      return forwardChatError(err, next);
    }
  }
);

chatRouter.get('/admin/threads/:threadId/messages', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { threadId } = req.params;
    if (!UUID_REGEX.test(threadId)) {
      return next(Errors.badRequest('Invalid chat thread ID'));
    }

    const after = typeof req.query.after === 'string' && req.query.after.trim() ? req.query.after.trim() : null;
    if (after && Number.isNaN(Date.parse(after))) {
      return next(Errors.badRequest('Invalid "after" timestamp parameter'));
    }

    const { data: threadRow, error: tErr } = await supabaseAdmin
      .from('chat_threads')
      .select(
        'id, student_id, status, last_message_preview, last_message_at, student_unread_count, admin_unread_count, profiles:student_id(id, full_name, email, avatar_url, target_exam, target_year)'
      )
      .eq('id', threadId)
      .maybeSingle();

    if (tErr) throw tErr;
    if (!threadRow) return next(Errors.notFound('Chat thread not found'));

    const cutoffIso = getChatRetentionCutoffIso();
    let msgQuery = supabaseAdmin
      .from('chat_messages')
      .select('id, thread_id, sender_id, sender_role, body, read_at, created_at')
      .eq('thread_id', threadId);

    if (after) {
      const effectiveAfter = Date.parse(after) > Date.parse(cutoffIso) ? after : cutoffIso;
      msgQuery = msgQuery.gt('created_at', effectiveAfter).order('created_at', { ascending: true }).limit(200);
    } else {
      // Only return messages within the 7-day rolling window (most recent 200)
      msgQuery = msgQuery.gte('created_at', cutoffIso).order('created_at', { ascending: false }).limit(200);
    }

    const { data: rawMessages, error: mErr } = await msgQuery;
    if (mErr) throw mErr;

    const orderedRaw = after ? (rawMessages || []) : [...(rawMessages || [])].reverse();
    const messages = await hydrateMessages(orderedRaw as RawMessageRow[], threadId);

    const hasUnread =
      Number(threadRow.admin_unread_count || 0) > 0 ||
      messages.some((m) => m.sender_role === 'STUDENT' && !m.read_at);

    if (hasUnread) {
      const nowIso = new Date().toISOString();
      await Promise.all([
        supabaseAdmin
          .from('chat_messages')
          .update({ read_at: nowIso })
          .eq('thread_id', threadId)
          .eq('sender_role', 'STUDENT')
          .is('read_at', null),
        supabaseAdmin
          .from('chat_threads')
          .update({ admin_unread_count: 0 })
          .eq('id', threadId),
      ]);
      threadRow.admin_unread_count = 0;

      emitChatEvent({
        type: 'MESSAGES_READ',
        threadId: threadRow.id,
        studentId: threadRow.student_id,
        readByRole: 'ADMIN',
        readAt: nowIso,
      });
    }

    const student = Array.isArray(threadRow.profiles) ? threadRow.profiles[0] : threadRow.profiles;

    return sendSuccess(res, {
      thread: {
        id: threadRow.id,
        student_id: threadRow.student_id,
        status: threadRow.status,
        last_message_preview: threadRow.last_message_preview,
        last_message_at: threadRow.last_message_at,
        student_unread_count: threadRow.student_unread_count,
        admin_unread_count: threadRow.admin_unread_count,
        student: student || null,
      },
      messages,
    });
  } catch (err) {
    return forwardChatError(err, next);
  }
});

chatRouter.post(
  '/admin/threads/:threadId/messages',
  requireAuth,
  requireRole('ADMIN'),
  chatSendRateLimiter,
  optionalImageUpload,
  async (req, res, next) => {
    try {
      const { threadId } = req.params;
      if (!UUID_REGEX.test(threadId)) {
        return next(Errors.badRequest('Invalid chat thread ID'));
      }

      const cleanCaption = sanitizeUserBody(req.body?.body);
      const imageFile = req.file;

      if (!cleanCaption && !imageFile) {
        return next(Errors.badRequest('Please type a reply or attach a photo / screenshot'));
      }

      const nowIso = new Date().toISOString();

      const { data: thread, error: tErr } = await supabaseAdmin
        .from('chat_threads')
        .select('*')
        .eq('id', threadId)
        .maybeSingle();

      if (tErr) throw tErr;
      if (!thread) return next(Errors.notFound('Chat thread not found'));

      let uploadedKey: string | undefined;
      let signedImageUrl: string | null = null;
      if (imageFile) {
        const uploaded = await uploadPrivateChatImage({
          threadId: thread.id,
          buffer: imageFile.buffer,
          uploadedBy: req.user!.id,
        });
        uploadedKey = uploaded.objectKey;
        signedImageUrl = await createSignedChatImageUrl(uploaded.objectKey, 3600);
      }

      const storedBody = encodeStoredMessage(cleanCaption, uploadedKey);

      const { data: message, error: msgErr } = await supabaseAdmin
        .from('chat_messages')
        .insert({
          thread_id: thread.id,
          sender_id: req.user!.id,
          sender_role: 'ADMIN',
          body: storedBody,
        })
        .select('id, thread_id, sender_id, sender_role, body, read_at, created_at')
        .single();

      if (msgErr || !message) throw msgErr || new Error('Failed to send reply');

      const preview = formatPreviewText(cleanCaption, Boolean(uploadedKey), '📷 Sent a solution / screenshot');

      const nextStudentUnread = Number(thread.student_unread_count || 0) + 1;

      const { data: updatedThread } = await supabaseAdmin
        .from('chat_threads')
        .update({
          last_message_preview: preview,
          last_message_at: nowIso,
          student_unread_count: nextStudentUnread,
          admin_unread_count: 0,
        })
        .eq('id', thread.id)
        .select('*')
        .single();

      const hydratedMessage: ChatMessagePayload = {
        id: message.id,
        thread_id: message.thread_id,
        sender_id: message.sender_id,
        sender_role: 'ADMIN',
        body: cleanCaption,
        attachment_url: signedImageUrl,
        read_at: message.read_at,
        created_at: message.created_at,
      };

      emitChatEvent({
        type: 'TYPING',
        threadId: thread.id,
        studentId: thread.student_id,
        senderRole: 'ADMIN',
        isTyping: false,
      });

      // Fire-and-forget mobile/web push alert for the student
      void sendPushToUser(thread.student_id, {
        title: 'New Mentor Reply — ConceptCleared',
        body: preview,
        url: '/chat',
      });

      emitChatEvent({
        type: 'NEW_MESSAGE',
        threadId: thread.id,
        studentId: thread.student_id,
        message: hydratedMessage,
        status: thread.status,
        lastMessagePreview: preview,
        lastMessageAt: nowIso,
      });

      void createInAppNotification({
        userId: thread.student_id,
        category: 'ANNOUNCEMENT',
        title: 'New Reply from Support Team',
        message: preview,
        actionUrl: '/chat',
      }).catch(() => undefined);

      return sendSuccess(
        res,
        {
          message: hydratedMessage,
          thread: updatedThread ?? thread,
        },
        'Reply sent',
        201
      );
    } catch (err) {
      return forwardChatError(err, next);
    }
  }
);

// Lightweight real-time typing indicator (Admin -> Student, zero DB writes)
chatRouter.post(
  '/admin/threads/:threadId/typing',
  requireAuth,
  requireRole('ADMIN'),
  chatTypingRateLimiter,
  validateBody(typingSchema),
  async (req, res, next) => {
    try {
      const { threadId } = req.params;
      if (!UUID_REGEX.test(threadId)) {
        return next(Errors.badRequest('Invalid chat thread ID'));
      }
      const { data: thread } = await supabaseAdmin
        .from('chat_threads')
        .select('id, student_id')
        .eq('id', threadId)
        .maybeSingle();

      if (thread) {
        emitChatEvent({
          type: 'TYPING',
          threadId: thread.id,
          studentId: thread.student_id,
          senderRole: 'ADMIN',
          isTyping: Boolean(req.body.isTyping),
        });
      }
      return sendSuccess(res, { ok: true });
    } catch (err) {
      return forwardChatError(err, next);
    }
  }
);

chatRouter.patch(
  '/admin/threads/:threadId/status',
  requireAuth,
  requireRole('ADMIN'),
  validateBody(threadStatusSchema),
  async (req, res, next) => {
    try {
      const { threadId } = req.params;
      if (!UUID_REGEX.test(threadId)) {
        return next(Errors.badRequest('Invalid chat thread ID'));
      }

      const { status } = req.body as { status: 'OPEN' | 'RESOLVED' };

      const { data: updated, error } = await supabaseAdmin
        .from('chat_threads')
        .update({ status })
        .eq('id', threadId)
        .select('*')
        .maybeSingle();

      if (error) throw error;
      if (!updated) return next(Errors.notFound('Chat thread not found'));

      emitChatEvent({
        type: 'THREAD_UPDATED',
        threadId: updated.id,
        studentId: updated.student_id,
        status,
      });

      return sendSuccess(res, updated, `Conversation marked as ${status.toLowerCase()}`);
    } catch (err) {
      return forwardChatError(err, next);
    }
  }
);
