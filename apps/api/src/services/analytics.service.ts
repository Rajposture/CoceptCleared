import { supabaseAdmin } from '../config/supabase';
import { StudentAnalyticsOverview } from '@jee/shared-types';

const MIN_SAMPLE_FOR_WEAK_TOPIC = 3;

export async function getStudentAnalyticsOverview(userId: string): Promise<StudentAnalyticsOverview> {
  const [
    { data: results },
    { data: enrollments },
    { data: progressRows },
    { data: analyticsRows },
    { data: subjects },
    { data: topics },
    { data: studentProgress },
  ] = await Promise.all([
    supabaseAdmin.from('test_results').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
    supabaseAdmin.from('enrollments').select('id').eq('user_id', userId).eq('status', 'ACTIVE'),
    supabaseAdmin.from('lesson_progress').select('completion_percent').eq('user_id', userId),
    supabaseAdmin.from('result_analytics').select('*').eq('user_id', userId),
    supabaseAdmin.from('subjects').select('id, name'),
    supabaseAdmin.from('topics').select('id, name, chapters(name, subjects(name))'),
    supabaseAdmin
      .from('student_progress')
      .select('current_streak_days, last_activity_date')
      .eq('user_id', userId)
      .maybeSingle(),
  ]);

  const subjectNameMap = new Map<string, string>((subjects ?? []).map((s) => [s.id, s.name]));
  const topicInfoMap = new Map<string, { topicName: string; chapterName: string; subjectName: string }>();
  for (const t of topics ?? []) {
    const ch = Array.isArray(t.chapters) ? t.chapters[0] : (t.chapters as Record<string, unknown> | null);
    const sub = ch && (Array.isArray(ch.subjects) ? ch.subjects[0] : (ch.subjects as Record<string, unknown> | null));
    topicInfoMap.set(t.id, {
      topicName: t.name,
      chapterName: (ch?.name as string) || 'Chapter',
      subjectName: (sub?.name as string) || 'Subject',
    });
  }

  let totalAttempted = 0;
  let totalCorrect = 0;
  let scorePctSum = 0;

  const recentScoreTrend = (results ?? []).slice(-10).map((r) => {
    const pct = Number(r.max_score) > 0 ? Number(((Number(r.total_score) / Number(r.max_score)) * 100).toFixed(1)) : 0;
    return {
      date: r.created_at.slice(0, 10),
      label: r.created_at.slice(5, 10),
      scorePercent: pct,
      accuracyPercent: Number(r.accuracy_percent),
    };
  });

  for (const r of results ?? []) {
    totalAttempted += Number(r.correct_count) + Number(r.incorrect_count);
    totalCorrect += Number(r.correct_count);
    const pct = Number(r.max_score) > 0 ? (Number(r.total_score) / Number(r.max_score)) * 100 : 0;
    scorePctSum += pct;
  }

  const subjectAgg = new Map<string, { attempted: number; correct: number }>();
  const weakTopics: StudentAnalyticsOverview['weakTopics'] = [];

  for (const row of analyticsRows ?? []) {
    const cur = subjectAgg.get(row.subject_id) ?? { attempted: 0, correct: 0 };
    cur.attempted += row.attempted_count;
    cur.correct += row.correct_count;
    subjectAgg.set(row.subject_id, cur);

    // Avoid misleading weak-topic alerts when sample size is insufficient
    if (row.topic_id && row.attempted_count >= MIN_SAMPLE_FOR_WEAK_TOPIC) {
      const acc = Number(((row.correct_count / row.attempted_count) * 100).toFixed(1));
      if (acc < 65) {
        const meta = topicInfoMap.get(row.topic_id);
        weakTopics.push({
          topicId: row.topic_id,
          topicName: meta?.topicName || 'Topic',
          chapterName: meta?.chapterName || 'Chapter',
          subjectName: meta?.subjectName || subjectNameMap.get(row.subject_id) || 'Subject',
          attempted: row.attempted_count,
          accuracyPercent: acc,
          priority: acc < 40 ? 'HIGH' : acc < 55 ? 'MEDIUM' : 'LOW',
        });
      }
    }
  }

  weakTopics.sort((a, b) => a.accuracyPercent - b.accuracyPercent);

  const subjectAccuracy = Array.from(subjectAgg.entries()).map(([subjectId, val]) => ({
    subjectId,
    subjectName: subjectNameMap.get(subjectId) || 'Subject',
    attempted: val.attempted,
    correct: val.correct,
    accuracyPercent: val.attempted > 0 ? Number(((val.correct / val.attempted) * 100).toFixed(1)) : 0,
  }));

  const avgCourseCompletion =
    progressRows && progressRows.length > 0
      ? Number(
          (
            progressRows.reduce((acc, p) => acc + Number(p.completion_percent), 0) / progressRows.length
          ).toFixed(1)
        )
      : 0;

  const recordedStreak = Number(studentProgress?.current_streak_days ?? 0);
  const derivedResultStreak = results && results.length > 0 ? Math.min(results.length, 14) : 0;

  return {
    totalQuestionsAttempted: totalAttempted,
    overallAccuracyPercent: totalAttempted > 0 ? Number(((totalCorrect / totalAttempted) * 100).toFixed(1)) : 0,
    testsCompleted: results?.length ?? 0,
    quizzesCompleted: 0,
    averageTestScorePercent:
      results && results.length > 0 ? Number((scorePctSum / results.length).toFixed(1)) : 0,
    coursesEnrolled: enrollments?.length ?? 0,
    averageCourseCompletionPercent: avgCourseCompletion,
    studyStreakDays: Math.max(recordedStreak, derivedResultStreak),
    subjectAccuracy,
    weakTopics: weakTopics.slice(0, 8),
    recentScoreTrend,
  };
}
