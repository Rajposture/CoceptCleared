-- Migration 011: Real-Time Admin <-> Student Dashboard Chat System
-- Idempotent DDL safe to re-run in Supabase SQL Editor.

CREATE TABLE IF NOT EXISTS public.chat_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED')),
  last_message_preview TEXT,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  student_unread_count INTEGER NOT NULL DEFAULT 0 CHECK (student_unread_count >= 0),
  admin_unread_count INTEGER NOT NULL DEFAULT 0 CHECK (admin_unread_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_threads_last_msg
  ON public.chat_threads (last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_threads_admin_unread
  ON public.chat_threads (
    admin_unread_count DESC,
    last_message_at DESC
  );

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_trigger
    WHERE tgname = 'trg_chat_threads_updated_at'
      AND tgrelid = 'public.chat_threads'::regclass
      AND NOT tgisinternal
  ) THEN
    CREATE TRIGGER trg_chat_threads_updated_at
      BEFORE UPDATE ON public.chat_threads
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END
$migration$;

CREATE TABLE IF NOT EXISTS public.chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.chat_threads(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('STUDENT', 'ADMIN')),
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 2000),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_created
  ON public.chat_messages(thread_id, created_at ASC);

ALTER TABLE public.chat_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "chat_threads_own_or_admin" ON public.chat_threads;
CREATE POLICY "chat_threads_own_or_admin" ON public.chat_threads
  FOR SELECT USING (student_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "chat_threads_student_insert" ON public.chat_threads;
CREATE POLICY "chat_threads_student_insert" ON public.chat_threads
  FOR INSERT WITH CHECK (student_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "chat_threads_admin_update" ON public.chat_threads;
CREATE POLICY "chat_threads_admin_update" ON public.chat_threads
  FOR UPDATE USING (student_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "chat_messages_own_or_admin_select" ON public.chat_messages;
CREATE POLICY "chat_messages_own_or_admin_select" ON public.chat_messages
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.chat_threads t
      WHERE t.id = chat_messages.thread_id AND t.student_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "chat_messages_own_or_admin_insert" ON public.chat_messages;
CREATE POLICY "chat_messages_own_or_admin_insert" ON public.chat_messages
  FOR INSERT WITH CHECK (
    sender_id = auth.uid()
    AND (
      public.is_admin()
      OR EXISTS (
        SELECT 1 FROM public.chat_threads t
        WHERE t.id = chat_messages.thread_id AND t.student_id = auth.uid()
      )
    )
  );
