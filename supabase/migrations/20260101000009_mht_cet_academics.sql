-- Align academic categories, programmes, subjects (PCM + PCB), and core MHT-CET chapters
-- Preserves all existing UUIDs so foreign keys remain 100% intact.

UPDATE public.exam_categories
SET name = 'MHT-CET (PCM)', slug = 'mht-cet-pcm'
WHERE id = '11111111-1111-1111-1111-111111111101';

UPDATE public.exam_categories
SET name = 'MHT-CET (PCB)', slug = 'mht-cet-pcb'
WHERE id = '11111111-1111-1111-1111-111111111102';

UPDATE public.academic_programmes
SET name = 'Class 11 HSC + MHT-CET Foundation', slug = 'class-11-mht-cet'
WHERE id = '22222222-2222-2222-2222-222222222201';

UPDATE public.academic_programmes
SET name = 'Class 12 HSC + MHT-CET Target', slug = 'class-12-mht-cet'
WHERE id = '22222222-2222-2222-2222-222222222202';

UPDATE public.academic_programmes
SET name = 'MHT-CET Repeater / Crash Batch', slug = 'repeater-mht-cet'
WHERE id = '22222222-2222-2222-2222-222222222203';

-- Add Biology (Class 11 & Class 12) for MHT-CET PCB
INSERT INTO public.subjects (id, programme_id, code, name, display_order, is_active)
VALUES
  ('44444444-4444-4444-4444-444444444407', '22222222-2222-2222-2222-222222222201', 'BIO-11', 'Biology (Class 11)', 4, TRUE),
  ('44444444-4444-4444-4444-444444444408', '22222222-2222-2222-2222-222222222202', 'BIO-12', 'Biology (Class 12)', 4, TRUE)
ON CONFLICT (id) DO NOTHING;

-- Seed popular MHT-CET chapters so Admin PDF upload folder dropdown is ready immediately
INSERT INTO public.chapters (id, subject_id, chapter_number, name, slug, weightage_percent, is_active)
VALUES
  ('55555555-5555-5555-5555-555555555511', '44444444-4444-4444-4444-444444444403', 1, 'Complex Numbers', 'complex-numbers-11', 6, TRUE),
  ('55555555-5555-5555-5555-555555555512', '44444444-4444-4444-4444-444444444403', 2, 'Limits', 'limits-11', 6, TRUE),
  ('55555555-5555-5555-5555-555555555513', '44444444-4444-4444-4444-444444444403', 3, 'Continuity', 'continuity-11', 5, TRUE),
  ('55555555-5555-5555-5555-555555555514', '44444444-4444-4444-4444-444444444403', 4, 'Functions', 'functions-11', 6, TRUE),
  ('55555555-5555-5555-5555-555555555515', '44444444-4444-4444-4444-444444444403', 5, 'Permutation & Combination', 'permutation-combination-11', 5, TRUE),
  ('55555555-5555-5555-5555-555555555516', '44444444-4444-4444-4444-444444444406', 1, 'Mathematical Logic', 'mathematical-logic-12', 8, TRUE),
  ('55555555-5555-5555-5555-555555555517', '44444444-4444-4444-4444-444444444406', 2, 'Matrices', 'matrices-12', 6, TRUE),
  ('55555555-5555-5555-5555-555555555518', '44444444-4444-4444-4444-444444444406', 3, 'Vectors & 3D Geometry', 'vectors-3d-12', 10, TRUE),
  ('55555555-5555-5555-5555-555555555519', '44444444-4444-4444-4444-444444444406', 4, 'Differentiation & Applications', 'differentiation-12', 10, TRUE)
ON CONFLICT (id) DO NOTHING;
