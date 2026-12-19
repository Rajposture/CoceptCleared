-- Migration 006: Row Level Security (RLS) Policies across all tables

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'ADMIN'
      AND status = 'ACTIVE'
  );
$$;

-- Enable RLS on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_programmes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storage_objects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.note_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generated_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_explanations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_series ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attempt_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.test_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.result_analytics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.study_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.background_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;

-- Profiles: own read/update (guarded by trigger) + Admin full access
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles
  FOR SELECT USING (id = auth.uid() OR public.is_admin());
CREATE POLICY "profiles_update_own_or_admin" ON public.profiles
  FOR UPDATE USING (id = auth.uid() OR public.is_admin());

-- Devices & Sessions: own select + Admin all
CREATE POLICY "devices_select_own_or_admin" ON public.devices
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "devices_admin_all" ON public.devices
  FOR ALL USING (public.is_admin());

CREATE POLICY "sessions_select_own_or_admin" ON public.sessions
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

-- Access credentials (encrypted PDF passwords): Admin or backend service_role only
CREATE POLICY "access_credentials_admin_only" ON public.access_credentials
  FOR SELECT USING (public.is_admin());

-- Audit logs & Security events: Admin only
CREATE POLICY "audit_logs_admin_only" ON public.audit_logs
  FOR SELECT USING (public.is_admin());
CREATE POLICY "security_events_admin_only" ON public.security_events
  FOR ALL USING (public.is_admin());

-- Public/Authenticated academic catalogue read; Admin write
CREATE POLICY "exam_categories_read" ON public.exam_categories FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "exam_categories_admin" ON public.exam_categories FOR ALL USING (public.is_admin());

CREATE POLICY "programmes_read" ON public.academic_programmes FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "programmes_admin" ON public.academic_programmes FOR ALL USING (public.is_admin());

CREATE POLICY "batches_read" ON public.academic_batches FOR SELECT USING (TRUE);
CREATE POLICY "batches_admin" ON public.academic_batches FOR ALL USING (public.is_admin());

CREATE POLICY "subjects_read" ON public.subjects FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "subjects_admin" ON public.subjects FOR ALL USING (public.is_admin());

CREATE POLICY "chapters_read" ON public.chapters FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "chapters_admin" ON public.chapters FOR ALL USING (public.is_admin());

CREATE POLICY "topics_read" ON public.topics FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "topics_admin" ON public.topics FOR ALL USING (public.is_admin());

-- Courses & Notes catalogue metadata readable when PUBLISHED; Admin all
CREATE POLICY "courses_read" ON public.courses FOR SELECT USING (status = 'PUBLISHED' OR public.is_admin());
CREATE POLICY "courses_admin" ON public.courses FOR ALL USING (public.is_admin());

CREATE POLICY "course_modules_read" ON public.course_modules FOR SELECT USING (TRUE);
CREATE POLICY "course_modules_admin" ON public.course_modules FOR ALL USING (public.is_admin());

CREATE POLICY "lessons_read" ON public.lessons FOR SELECT USING (status = 'PUBLISHED' OR public.is_admin());
CREATE POLICY "lessons_admin" ON public.lessons FOR ALL USING (public.is_admin());

CREATE POLICY "notes_read" ON public.notes FOR SELECT USING (status = 'PUBLISHED' OR public.is_admin());
CREATE POLICY "notes_admin" ON public.notes FOR ALL USING (public.is_admin());

CREATE POLICY "note_versions_admin" ON public.note_versions FOR ALL USING (public.is_admin());
CREATE POLICY "storage_objects_admin" ON public.storage_objects FOR ALL USING (public.is_admin());

CREATE POLICY "generated_files_own_or_admin" ON public.generated_files
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

-- Commerce & Entitlements: Students see ONLY their own records; never self-approve
CREATE POLICY "products_read" ON public.products FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "products_admin" ON public.products FOR ALL USING (public.is_admin());

CREATE POLICY "payment_orders_own_select" ON public.payment_orders
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "payment_orders_own_insert" ON public.payment_orders
  FOR INSERT WITH CHECK (user_id = auth.uid() AND status = 'PENDING_PAYMENT');
CREATE POLICY "payment_orders_admin_all" ON public.payment_orders
  FOR ALL USING (public.is_admin());

CREATE POLICY "purchases_own_or_admin" ON public.purchases
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "entitlements_own_or_admin" ON public.entitlements
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

-- Question Bank: NEVER allow direct student SELECT on question_answers!
CREATE POLICY "questions_admin_all" ON public.questions FOR ALL USING (public.is_admin());
CREATE POLICY "question_options_admin_all" ON public.question_options FOR ALL USING (public.is_admin());
CREATE POLICY "question_answers_admin_only" ON public.question_answers FOR ALL USING (public.is_admin());
CREATE POLICY "question_explanations_admin_only" ON public.question_explanations FOR ALL USING (public.is_admin());

-- Attempts & Results: Student owns their own attempt; result_analytics own
CREATE POLICY "test_attempts_own_or_admin" ON public.test_attempts
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "test_results_own_or_admin" ON public.test_results
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "result_analytics_own_or_admin" ON public.result_analytics
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());

-- Student tools & notifications
CREATE POLICY "enrollments_own_or_admin" ON public.enrollments
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "lesson_progress_own" ON public.lesson_progress
  FOR ALL USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "assignments_read" ON public.assignments
  FOR SELECT USING (status = 'PUBLISHED' OR public.is_admin());
CREATE POLICY "assignments_admin" ON public.assignments
  FOR ALL USING (public.is_admin());
CREATE POLICY "assignment_submissions_own" ON public.assignment_submissions
  FOR ALL USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "bookmarks_own" ON public.student_bookmarks
  FOR ALL USING (user_id = auth.uid());
CREATE POLICY "student_notes_own" ON public.student_notes
  FOR ALL USING (user_id = auth.uid());
CREATE POLICY "study_sessions_own" ON public.study_sessions
  FOR ALL USING (user_id = auth.uid());
CREATE POLICY "student_progress_own" ON public.student_progress
  FOR SELECT USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "announcements_read" ON public.announcements
  FOR SELECT USING (publish_at <= NOW() OR public.is_admin());
CREATE POLICY "announcements_admin" ON public.announcements
  FOR ALL USING (public.is_admin());
CREATE POLICY "notifications_own" ON public.notifications
  FOR ALL USING (user_id = auth.uid() OR public.is_admin());
CREATE POLICY "notification_prefs_own" ON public.notification_preferences
  FOR ALL USING (user_id = auth.uid());
CREATE POLICY "platform_settings_admin" ON public.platform_settings
  FOR ALL USING (public.is_admin());
