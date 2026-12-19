-- Migration 008: Complete migration to private Supabase Storage buckets
-- Safe to run on both fresh databases and existing databases that previously ran migrations 001-007.

-- 1. Provision private Supabase Storage buckets for masters, generated PDFs, and temporary files
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('jee-platform-private-masters', 'jee-platform-private-masters', FALSE, 52428800, ARRAY['application/pdf']),
  ('generated-pdfs', 'generated-pdfs', FALSE, 52428800, ARRAY['application/pdf']),
  ('temp-files', 'temp-files', FALSE, 52428800, NULL)
ON CONFLICT (id) DO UPDATE
SET public = FALSE;

-- 2. Migrate storage_objects provider metadata to SUPABASE_STORAGE only
UPDATE public.storage_objects
SET provider = 'SUPABASE_STORAGE'
WHERE provider <> 'SUPABASE_STORAGE';

ALTER TABLE public.storage_objects
  DROP CONSTRAINT IF EXISTS storage_objects_provider_check;

ALTER TABLE public.storage_objects
  ALTER COLUMN provider SET DEFAULT 'SUPABASE_STORAGE',
  ADD CONSTRAINT storage_objects_provider_check CHECK (provider IN ('SUPABASE_STORAGE'));

-- 3. Rename legacy object-key columns if present on existing databases
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'note_versions' AND column_name = 'r2_object_key'
  ) THEN
    ALTER TABLE public.note_versions RENAME COLUMN r2_object_key TO storage_object_key;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'lesson_resources' AND column_name = 'r2_object_key'
  ) THEN
    ALTER TABLE public.lesson_resources RENAME COLUMN r2_object_key TO storage_object_key;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'question_assets' AND column_name = 'r2_object_key'
  ) THEN
    ALTER TABLE public.question_assets RENAME COLUMN r2_object_key TO storage_object_key;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'assignments' AND column_name = 'attachment_r2_key'
  ) THEN
    ALTER TABLE public.assignments RENAME COLUMN attachment_r2_key TO attachment_object_key;
  END IF;
END $$;

-- 4. Update lessons.video_provider constraint to replace legacy stream provider with SUPABASE_STORAGE
UPDATE public.lessons
SET video_provider = 'CUSTOM'
WHERE video_provider NOT IN ('YOUTUBE_UNLISTED', 'VIMEO', 'SUPABASE_STORAGE', 'CUSTOM');

ALTER TABLE public.lessons
  DROP CONSTRAINT IF EXISTS lessons_video_provider_check;

ALTER TABLE public.lessons
  ADD CONSTRAINT lessons_video_provider_check
  CHECK (video_provider IN ('YOUTUBE_UNLISTED', 'VIMEO', 'SUPABASE_STORAGE', 'CUSTOM'));

-- 5. Keep private bucket objects locked down from direct anon/authenticated client access;
--    backend services authorize access and serve via service_role / short-lived signed URLs.
DROP POLICY IF EXISTS "deny_direct_private_bucket_select" ON storage.objects;
CREATE POLICY "deny_direct_private_bucket_select"
  ON storage.objects
  FOR SELECT
  TO authenticated, anon
  USING (bucket_id NOT IN ('jee-platform-private-masters', 'generated-pdfs', 'temp-files'));
