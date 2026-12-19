export interface StudentAnalyticsOverview {
  totalQuestionsAttempted: number;
  overallAccuracyPercent: number;
  testsCompleted: number;
  quizzesCompleted: number;
  averageTestScorePercent: number;
  coursesEnrolled: number;
  averageCourseCompletionPercent: number;
  studyStreakDays: number;
  subjectAccuracy: Array<{
    subjectId: string;
    subjectName: string;
    attempted: number;
    correct: number;
    accuracyPercent: number;
  }>;
  weakTopics: Array<{
    topicId: string;
    topicName: string;
    chapterName: string;
    subjectName: string;
    attempted: number;
    accuracyPercent: number;
    priority: 'HIGH' | 'MEDIUM' | 'LOW';
  }>;
  recentScoreTrend: Array<{
    date: string;
    label: string;
    scorePercent: number;
    accuracyPercent: number;
  }>;
}
