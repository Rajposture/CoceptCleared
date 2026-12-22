import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import {
  updateCourseSchema,
  updateLessonSchema,
  updateModuleSchema,
} from '../src/validators/courses.schema';
import { createNoteMetadataSchema, updateNoteSchema } from '../src/validators/notes.schema';

describe('Admin Post-Publication Course & Master PDF Editing', () => {
  const app = createApp();
  const sampleUuid = '11111111-1111-4111-8111-111111111111';

  it('validates updateCourseSchema for full edits and blocks invalid inputs', () => {
    const valid = updateCourseSchema.safeParse({
      programmeId: sampleUuid,
      title: 'Toppers PCM MHT-CET 2027 Updated',
      subtitle: 'Complete recorded syllabus + PYQs',
      description: 'Updated description with full chapter breakdown.',
      thumbnailUrl: '/api/v1/media/thumbnails/courses/abc12345-cover.jpg',
      isFree: false,
      priceInr: 1299,
      mrpInr: 1999,
      status: 'PUBLISHED',
    });
    expect(valid.success).toBe(true);

    expect(updateCourseSchema.safeParse({ isFree: true, priceInr: 0, status: 'DRAFT' }).success).toBe(true);
    expect(updateCourseSchema.safeParse({ title: 'AB' }).success).toBe(false);
    expect(updateCourseSchema.safeParse({ priceInr: -10 }).success).toBe(false);
    expect(updateCourseSchema.safeParse({ status: 'UNKNOWN' }).success).toBe(false);
    expect(updateCourseSchema.safeParse({ thumbnailUrl: 'javascript:alert(1)' }).success).toBe(false);
  });

  it('validates updateModuleSchema and updateLessonSchema cleanly', () => {
    expect(
      updateModuleSchema.safeParse({
        title: 'Module 1: Rotational Dynamics',
        subjectId: sampleUuid,
        displayOrder: 2,
      }).success
    ).toBe(true);
    expect(updateModuleSchema.safeParse({ title: 'A' }).success).toBe(false);
    expect(updateModuleSchema.safeParse({ subjectId: 'not-a-uuid' }).success).toBe(false);

    expect(
      updateLessonSchema.safeParse({
        title: 'Lecture 1: Moment of Inertia',
        videoProvider: 'YOUTUBE_UNLISTED',
        videoReference: 'https://youtu.be/dQw4w9WgXcQ',
        durationSeconds: 2700,
        isFreePreview: true,
        status: 'PUBLISHED',
      }).success
    ).toBe(true);
    expect(updateLessonSchema.safeParse({ durationSeconds: -5 }).success).toBe(false);
    expect(updateLessonSchema.safeParse({ videoProvider: 'INVALID' }).success).toBe(false);
  });

  it('validates updateNoteSchema for full PDF edits including standalone/chapter switching', () => {
    const valid = updateNoteSchema.safeParse({
      programmeId: sampleUuid,
      subjectId: sampleUuid,
      chapterId: null,
      title: 'Electrostatics Master Formula Sheet (Updated)',
      summary: 'High-yield CET formulas and solved numericals.',
      thumbnailUrl: '/api/v1/media/thumbnails/notes/abc12345-note.webp',
      isFree: false,
      accessMode: 'VIEW_ONLY',
      priceInr: 149,
      mrpInr: 249,
      status: 'PUBLISHED',
    });
    expect(valid.success).toBe(true);

    expect(updateNoteSchema.safeParse({ isFree: true, accessMode: 'WATERMARKED_DOWNLOAD' }).success).toBe(true);
    expect(updateNoteSchema.safeParse({ title: 'Hi' }).success).toBe(false);
    expect(updateNoteSchema.safeParse({ accessMode: 'RAW_UNPROTECTED' }).success).toBe(false);
    expect(updateNoteSchema.safeParse({ chapterId: 'bad-id' }).success).toBe(false);

    // createNoteMetadataSchema accepts optional courseId (valid UUID or blank string -> undefined)
    expect(
      createNoteMetadataSchema.safeParse({
        programmeId: sampleUuid,
        subjectId: sampleUuid,
        courseId: sampleUuid,
        title: 'Course Attached Formula Sheet',
        slug: 'course-attached-formula-sheet',
      }).success
    ).toBe(true);
    expect(
      createNoteMetadataSchema.safeParse({
        programmeId: sampleUuid,
        subjectId: sampleUuid,
        courseId: '',
        title: 'Standalone Formula Sheet',
        slug: 'standalone-formula-sheet',
      }).success
    ).toBe(true);
    expect(
      createNoteMetadataSchema.safeParse({
        programmeId: sampleUuid,
        subjectId: sampleUuid,
        courseId: 'not-a-uuid',
        title: 'Invalid Course Link',
        slug: 'invalid-course-link',
      }).success
    ).toBe(false);
  });

  it('strictly enforces ADMIN authentication on all edit and course-PDF link endpoints', async () => {
    const checks = [
      request(app).get('/api/v1/admin/courses'),
      request(app).get(`/api/v1/admin/courses/${sampleUuid}`),
      request(app).post(`/api/v1/admin/courses/${sampleUuid}/notes`).send({ noteId: sampleUuid }),
      request(app).delete(`/api/v1/admin/courses/${sampleUuid}/notes/${sampleUuid}`),
      request(app).patch(`/api/v1/admin/courses/${sampleUuid}`).send({ title: 'Updated Title' }),
      request(app).patch(`/api/v1/admin/course-modules/${sampleUuid}`).send({ title: 'Updated Module' }),
      request(app).delete(`/api/v1/admin/course-modules/${sampleUuid}`),
      request(app).patch(`/api/v1/admin/lessons/${sampleUuid}`).send({ title: 'Updated Lesson' }),
      request(app).delete(`/api/v1/admin/lessons/${sampleUuid}`),
      request(app).get('/api/v1/admin/notes'),
      request(app).patch(`/api/v1/admin/notes/${sampleUuid}`).send({ title: 'Updated Note' }),
      request(app).post(`/api/v1/admin/notes/${sampleUuid}/versions`),
    ];

    const responses = await Promise.all(checks);
    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });
});
