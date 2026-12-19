-- Seed Data for ConceptCleared JEE LMS Platform
-- Note: Create your first ADMIN user via Supabase Auth Dashboard or Admin CLI and promote their profile role to 'ADMIN'.

INSERT INTO public.platform_settings (key, value, description) VALUES
  ('merchant_upi', '{"upiId": "conceptcleared@okaxis", "merchantName": "ConceptCleared Education"}', 'Merchant UPI details displayed on checkout QR'),
  ('platform_branding', '{"name": "ConceptCleared", "tagline": "Precision JEE Main & Advanced Mastery"}', 'Platform branding settings'),
  ('pdf_retention', '{"generatedArtifactDays": 30, "maxDownloadsPerPurchase": 5}', 'Generated individualized PDF retention and download limits'),
ON CONFLICT (key) DO NOTHING;

-- Exam Categories (extensible for NEET/other competitive exams)
INSERT INTO public.exam_categories (id, slug, name, description, display_order) VALUES
  ('11111111-1111-1111-1111-111111111101', 'jee-main', 'JEE Main', 'Joint Entrance Examination (Main) for NITs, IIITs, and CFTIs', 1),
  ('11111111-1111-1111-1111-111111111102', 'jee-advanced', 'JEE Advanced', 'Joint Entrance Examination (Advanced) for Indian Institutes of Technology (IITs)', 2)
ON CONFLICT (slug) DO NOTHING;

-- Academic Programmes (Class 11 = 2 years / 730 days, Class 12 = 1 year / 365 days, Dropper = 1 year)
INSERT INTO public.academic_programmes (id, exam_category_id, slug, name, class_level, default_validity_days, description) VALUES
  ('22222222-2222-2222-2222-222222222201', '11111111-1111-1111-1111-111111111102', 'class-11-jee', 'Class 11 Two-Year JEE Integrated Programme', 'CLASS_11', 730, 'Complete 2-year foundation and advanced coverage for Class 11 aspirants.'),
  ('22222222-2222-2222-2222-222222222202', '11111111-1111-1111-1111-111111111102', 'class-12-jee', 'Class 12 One-Year JEE Target Programme', 'CLASS_12', 365, 'Focused 1-year Class 12 syllabus + Class 11 revision for JEE Main & Advanced.'),
  ('22222222-2222-2222-2222-222222222203', '11111111-1111-1111-1111-111111111102', 'dropper-jee', 'Repeater / Dropper Rank Booster Batch', 'DROPPER', 365, 'Intensive 1-year problem-solving and full-syllabus test series for repeaters.')
ON CONFLICT (slug) DO NOTHING;

-- Academic Batches (actual academic end dates used for entitlement expiry)
INSERT INTO public.academic_batches (id, programme_id, name, code, academic_year, starts_at, ends_at, is_enrollment_open) VALUES
  ('33333333-3333-3333-3333-333333333301', '22222222-2222-2222-2222-222222222201', 'Aarambh Class 11 Batch (Target 2028)', 'JEE11-2026-28', '2026-2028', '2026-04-01T00:00:00Z', '2028-06-30T23:59:59Z', TRUE),
  ('33333333-3333-3333-3333-333333333302', '22222222-2222-2222-2222-222222222202', 'Lakshya Class 12 Batch (Target 2027)', 'JEE12-2026-27', '2026-2027', '2026-04-01T00:00:00Z', '2027-06-30T23:59:59Z', TRUE),
  ('33333333-3333-3333-3333-333333333303', '22222222-2222-2222-2222-222222222203', 'Prayas Dropper Batch (Target 2027)', 'JEEDROP-2026-27', '2026-2027', '2026-05-01T00:00:00Z', '2027-06-30T23:59:59Z', TRUE)
ON CONFLICT (code) DO NOTHING;

-- Subjects for Class 11 & Class 12
INSERT INTO public.subjects (id, programme_id, code, name, display_order) VALUES
  ('44444444-4444-4444-4444-444444444401', '22222222-2222-2222-2222-222222222201', 'PHY-11', 'Physics (Class 11)', 1),
  ('44444444-4444-4444-4444-444444444402', '22222222-2222-2222-2222-222222222201', 'CHEM-11', 'Chemistry (Class 11)', 2),
  ('44444444-4444-4444-4444-444444444403', '22222222-2222-2222-2222-222222222201', 'MATH-11', 'Mathematics (Class 11)', 3),
  ('44444444-4444-4444-4444-444444444404', '22222222-2222-2222-2222-222222222202', 'PHY-12', 'Physics (Class 12)', 1),
  ('44444444-4444-4444-4444-444444444405', '22222222-2222-2222-2222-222222222202', 'CHEM-12', 'Chemistry (Class 12)', 2),
  ('44444444-4444-4444-4444-444444444406', '22222222-2222-2222-2222-222222222202', 'MATH-12', 'Mathematics (Class 12)', 3)
ON CONFLICT (programme_id, code) DO NOTHING;

-- Chapters
INSERT INTO public.chapters (id, subject_id, chapter_number, name, slug, weightage_percent) VALUES
  ('55555555-5555-5555-5555-555555555501', '44444444-4444-4444-4444-444444444401', 7, 'Rotational Motion & Rigid Body Dynamics', 'rotational-motion', 9.50),
  ('55555555-5555-5555-5555-555555555502', '44444444-4444-4444-4444-444444444402', 6, 'Chemical Thermodynamics & Thermochemistry', 'chemical-thermodynamics', 8.00),
  ('55555555-5555-5555-5555-555555555503', '44444444-4444-4444-4444-444444444403', 10, 'Conic Sections: Parabola, Ellipse & Hyperbola', 'conic-sections', 10.00),
  ('55555555-5555-5555-5555-555555555504', '44444444-4444-4444-4444-444444444404', 1, 'Electrostatics & Gauss Law', 'electrostatics', 10.50),
  ('55555555-5555-5555-5555-555555555505', '44444444-4444-4444-4444-444444444405', 11, 'Aldehydes, Ketones & Carboxylic Acids', 'aldehydes-ketones', 9.00),
  ('55555555-5555-5555-5555-555555555506', '44444444-4444-4444-4444-444444444406', 7, 'Definite Integration & Area Under Curves', 'definite-integration', 11.00)
ON CONFLICT (subject_id, slug) DO NOTHING;

-- Topics
INSERT INTO public.topics (id, chapter_id, name, slug, display_order) VALUES
  ('66666666-6666-6666-6666-666666666601', '55555555-5555-5555-5555-555555555501', 'Moment of Inertia & Parallel/Perpendicular Axis Theorems', 'moment-of-inertia', 1),
  ('66666666-6666-6666-6666-666666666602', '55555555-5555-5555-5555-555555555501', 'Rolling Without Slipping on Inclined Planes', 'rolling-motion', 2),
  ('66666666-6666-6666-6666-666666666603', '55555555-5555-5555-5555-555555555504', 'Electric Flux & Applications of Gauss Law', 'gauss-law', 1),
  ('66666666-6666-6666-6666-666666666604', '55555555-5555-5555-5555-555555555506', 'King Property & Newton-Leibniz Differentiation', 'king-property-integration', 1)
ON CONFLICT (chapter_id, slug) DO NOTHING;

-- Sample Coupon
INSERT INTO public.coupons (code, discount_type, discount_value, max_discount_inr, min_order_inr, usage_limit, is_active) VALUES
  ('JEE2027', 'PERCENT', 15, 300, 299, 500, TRUE)
ON CONFLICT (code) DO NOTHING;

-- Sample Questions (Single MCQ, Multiple MCQ, Numerical)
INSERT INTO public.questions (id, subject_id, chapter_id, topic_id, question_type, difficulty, exam_target, prompt_text, positive_marks, negative_marks) VALUES
  ('77777777-7777-7777-7777-777777777701', '44444444-4444-4444-4444-444444444401', '55555555-5555-5555-5555-555555555501', '66666666-6666-6666-6666-666666666602',
   'SINGLE_MCQ', 'MEDIUM', 'JEE_MAIN',
   'A solid cylinder of mass M and radius R rolls down an inclined plane of inclination theta without slipping. What is the linear acceleration of its center of mass?',
   4.00, 1.00),
  ('77777777-7777-7777-7777-777777777702', '44444444-4444-4444-4444-444444444404', '55555555-5555-5555-5555-555555555504', '66666666-6666-6666-6666-666666666603',
   'MULTIPLE_MCQ', 'ADVANCED', 'JEE_ADVANCED',
   'A point charge +q is placed at the center of a spherical conducting shell of inner radius a and outer radius b. Which of the following statements are correct?',
   4.00, 2.00),
  ('77777777-7777-7777-7777-777777777703', '44444444-4444-4444-4444-444444444406', '55555555-5555-5555-5555-555555555506', '66666666-6666-6666-6666-666666666604',
   'NUMERICAL', 'MEDIUM', 'BOTH',
   'Evaluate the definite integral I = integral from 0 to pi/2 of (sin^3(x) / (sin^3(x) + cos^3(x))) dx. Express your answer as 4*I / pi.',
   4.00, 0.00)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.question_options (question_id, option_key, option_text) VALUES
  ('77777777-7777-7777-7777-777777777701', 'A', '(2/3) g sin(theta)'),
  ('77777777-7777-7777-7777-777777777701', 'B', '(1/2) g sin(theta)'),
  ('77777777-7777-7777-7777-777777777701', 'C', '(5/7) g sin(theta)'),
  ('77777777-7777-7777-7777-777777777701', 'D', '(3/4) g sin(theta)'),
  ('77777777-7777-7777-7777-777777777702', 'A', 'Induced charge on the inner surface of the shell is -q'),
  ('77777777-7777-7777-7777-777777777702', 'B', 'Electric field inside the conducting material (a < r < b) is zero'),
  ('77777777-7777-7777-7777-777777777702', 'C', 'Induced charge on the outer surface is +q'),
  ('77777777-7777-7777-7777-777777777702', 'D', 'Electric field for r > b is zero')
ON CONFLICT (question_id, option_key) DO NOTHING;

INSERT INTO public.question_answers (question_id, correct_option_keys, numerical_answer, numerical_tolerance) VALUES
  ('77777777-7777-7777-7777-777777777701', ARRAY['A'], NULL, 0.01),
  ('77777777-7777-7777-7777-777777777702', ARRAY['A', 'B', 'C'], NULL, 0.01),
  ('77777777-7777-7777-7777-777777777703', ARRAY[]::TEXT[], 1.0000, 0.01)
ON CONFLICT (question_id) DO NOTHING;

INSERT INTO public.question_explanations (question_id, explanation_text) VALUES
  ('77777777-7777-7777-7777-777777777701', 'For a solid cylinder, I = (1/2)MR^2. Acceleration a = g sin(theta) / (1 + I/(MR^2)) = g sin(theta) / (1 + 1/2) = (2/3) g sin(theta).'),
  ('77777777-7777-7777-7777-777777777702', 'By Gauss Law inside a conductor (a < r < b), E = 0, requiring -q on inner surface r = a and +q on outer surface r = b by charge conservation. For r > b, E = kq/r^2 != 0.'),
  ('77777777-7777-7777-7777-777777777703', 'Using King property f(x) + f(pi/2 - x) = 1, 2I = pi/2 => I = pi/4. Therefore 4*I/pi = 1.')
ON CONFLICT (question_id) DO NOTHING;
