-- Migration 004: Question Bank, Versioned Answers, Quizzes, Test Series, Timed Examinations & Results

CREATE TABLE public.questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  chapter_id UUID NOT NULL REFERENCES public.chapters(id) ON DELETE RESTRICT,
  topic_id UUID REFERENCES public.topics(id) ON DELETE SET NULL,
  question_type TEXT NOT NULL CHECK (question_type IN ('SINGLE_MCQ', 'MULTIPLE_MCQ', 'NUMERICAL')),
  difficulty TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (difficulty IN ('EASY', 'MEDIUM', 'HARD', 'ADVANCED')),
  exam_target TEXT NOT NULL DEFAULT 'JEE_MAIN' CHECK (exam_target IN ('JEE_MAIN', 'JEE_ADVANCED', 'BOTH')),
  prompt_text TEXT NOT NULL,
  diagram_url TEXT,
  positive_marks NUMERIC(5,2) NOT NULL DEFAULT 4.00,
  negative_marks NUMERIC(5,2) NOT NULL DEFAULT 1.00,
  version INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_questions_taxonomy ON public.questions(subject_id, chapter_id, topic_id, difficulty, exam_target);

CREATE TABLE public.question_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  option_key TEXT NOT NULL CHECK (option_key IN ('A', 'B', 'C', 'D')),
  option_text TEXT NOT NULL,
  image_url TEXT,
  UNIQUE(question_id, option_key)
);

-- Separated answer key table with strict RLS (never readable by students during active attempts)
CREATE TABLE public.question_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL UNIQUE REFERENCES public.questions(id) ON DELETE CASCADE,
  correct_option_keys TEXT[] NOT NULL DEFAULT '{}',
  numerical_answer NUMERIC(14,4),
  numerical_tolerance NUMERIC(10,4) NOT NULL DEFAULT 0.01,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.question_explanations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL UNIQUE REFERENCES public.questions(id) ON DELETE CASCADE,
  explanation_text TEXT NOT NULL,
  solution_image_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.question_tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  tag TEXT NOT NULL,
  UNIQUE(question_id, tag)
);

CREATE INDEX idx_question_tags_tag ON public.question_tags(tag);

CREATE TABLE public.question_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('DIAGRAM', 'OPTION_IMAGE', 'SOLUTION_IMAGE')),
  storage_object_key TEXT NOT NULL,
  public_cdn_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Practice Quizzes
CREATE TABLE public.quizzes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  programme_id UUID NOT NULL REFERENCES public.academic_programmes(id) ON DELETE CASCADE,
  subject_id UUID REFERENCES public.subjects(id) ON DELETE SET NULL,
  chapter_id UUID REFERENCES public.chapters(id) ON DELETE SET NULL,
  topic_id UUID REFERENCES public.topics(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  duration_minutes INTEGER NOT NULL DEFAULT 30 CHECK (duration_minutes > 0),
  max_attempts INTEGER CHECK (max_attempts IS NULL OR max_attempts > 0),
  shuffle_questions BOOLEAN NOT NULL DEFAULT TRUE,
  instant_feedback BOOLEAN NOT NULL DEFAULT TRUE,
  is_free BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'PUBLISHED' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.quiz_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE RESTRICT,
  display_order INTEGER NOT NULL DEFAULT 1,
  UNIQUE(quiz_id, question_id)
);

-- Test Series & Full-Length JEE Examinations
CREATE TABLE public.test_series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NULL,
  programme_id UUID NOT NULL REFERENCES public.academic_programmes(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT,
  is_free BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_series_id UUID REFERENCES public.test_series(id) ON DELETE SET NULL,
  programme_id UUID NOT NULL REFERENCES public.academic_programmes(id) ON DELETE RESTRICT,
  subject_id UUID REFERENCES public.subjects(id) ON DELETE SET NULL,
  chapter_id UUID REFERENCES public.chapters(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  exam_type TEXT NOT NULL CHECK (exam_type IN ('FULL_MOCK', 'SUBJECT_TEST', 'CHAPTER_TEST', 'PART_TEST')),
  duration_minutes INTEGER NOT NULL DEFAULT 180 CHECK (duration_minutes > 0),
  total_marks NUMERIC(7,2) NOT NULL DEFAULT 300 CHECK (total_marks > 0),
  instructions TEXT NOT NULL DEFAULT 'Read all instructions carefully. Server timer is authoritative.',
  marking_scheme JSONB NOT NULL DEFAULT '{
    "version": 1,
    "singleMcq": { "positive": 4, "negative": 1 },
    "multipleMcq": { "positive": 4, "negative": 2, "partialPerOption": 1, "allowPartial": true },
    "numerical": { "positive": 4, "negative": 0, "tolerance": 0.01 }
  }'::jsonb,
  is_free BOOLEAN NOT NULL DEFAULT FALSE,
  scheduled_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_tests_series_status ON public.tests(test_series_id, status);

CREATE TABLE public.test_sections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES public.tests(id) ON DELETE CASCADE,
  subject_id UUID REFERENCES public.subjects(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  question_type_filter TEXT CHECK (question_type_filter IS NULL OR question_type_filter IN ('SINGLE_MCQ', 'MULTIPLE_MCQ', 'NUMERICAL')),
  display_order INTEGER NOT NULL DEFAULT 1,
  section_marks NUMERIC(6,2) NOT NULL DEFAULT 100
);

CREATE TABLE public.test_questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES public.tests(id) ON DELETE CASCADE,
  section_id UUID REFERENCES public.test_sections(id) ON DELETE SET NULL,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE RESTRICT,
  display_order INTEGER NOT NULL DEFAULT 1,
  positive_marks_override NUMERIC(5,2),
  negative_marks_override NUMERIC(5,2),
  UNIQUE(test_id, question_id)
);

-- Server-Authoritative Test Attempts
CREATE TABLE public.test_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  test_id UUID NOT NULL REFERENCES public.tests(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED')),
  marking_scheme_snapshot JSONB NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  must_submit_by TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  time_spent_seconds INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_test_attempts_user_test ON public.test_attempts(user_id, test_id, status);

-- Snapshotted per-question responses & immutable question/answer snapshot for historical fidelity
CREATE TABLE public.attempt_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL REFERENCES public.test_attempts(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.questions(id) ON DELETE RESTRICT,
  section_id UUID REFERENCES public.test_sections(id) ON DELETE SET NULL,
  display_order INTEGER NOT NULL DEFAULT 1,
  question_version INTEGER NOT NULL DEFAULT 1,
  question_snapshot JSONB NOT NULL,
  answer_key_snapshot JSONB NOT NULL,
  selected_options TEXT[] NOT NULL DEFAULT '{}',
  numerical_response NUMERIC(14,4),
  response_state TEXT NOT NULL DEFAULT 'NOT_VISITED' CHECK (
    response_state IN ('NOT_VISITED', 'NOT_ANSWERED', 'ANSWERED', 'MARKED_FOR_REVIEW', 'ANSWERED_AND_MARKED')
  ),
  is_marked_for_review BOOLEAN NOT NULL DEFAULT FALSE,
  time_spent_seconds INTEGER NOT NULL DEFAULT 0,
  is_correct BOOLEAN,
  marks_awarded NUMERIC(6,2) DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(attempt_id, question_id)
);

CREATE INDEX idx_attempt_responses_attempt ON public.attempt_responses(attempt_id, display_order);

CREATE TABLE public.test_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL UNIQUE REFERENCES public.test_attempts(id) ON DELETE CASCADE,
  test_id UUID NOT NULL REFERENCES public.tests(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  total_score NUMERIC(7,2) NOT NULL,
  max_score NUMERIC(7,2) NOT NULL,
  accuracy_percent NUMERIC(5,2) NOT NULL,
  correct_count INTEGER NOT NULL DEFAULT 0,
  incorrect_count INTEGER NOT NULL DEFAULT 0,
  unattempted_count INTEGER NOT NULL DEFAULT 0,
  subject_breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_test_results_user ON public.test_results(user_id, created_at DESC);

CREATE TABLE public.result_analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE CASCADE,
  chapter_id UUID REFERENCES public.chapters(id) ON DELETE CASCADE,
  topic_id UUID REFERENCES public.topics(id) ON DELETE CASCADE,
  attempted_count INTEGER NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  incorrect_count INTEGER NOT NULL DEFAULT 0,
  total_time_seconds INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, subject_id, chapter_id, topic_id)
);

CREATE INDEX idx_result_analytics_user ON public.result_analytics(user_id);
