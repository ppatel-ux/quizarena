import type { AuthUser } from './auth.models';
import type { PaginationMeta } from './pagination.model';
import type { AttemptStatus } from './exam-attempt.model';
import type { ResultStatus } from './result.model';

export interface ExamStats {
  totalMarks: number;
  passPercentage: number;
  submitted: number;
  pendingReview: number;
  averageScore: number | null;
  highestScore: number | null;
  lowestScore: number | null;
  passRate: number | null;
}

export interface StudentAttempt {
  attemptId: number | null;
  student: Pick<AuthUser, 'id' | 'name' | 'email' | 'className'>;
  status: 'not-started' | AttemptStatus;
  submittedAt: string | null;
  timeTakenSeconds: number | null; 
  score: number | null;
  totalMarks: number | null;
  percentage: number | null;
  passed: boolean | null;
  resultStatus: ResultStatus | null;
  pendingReviewCount: number;
}

export interface ExamAttemptsPage {
  data: StudentAttempt[];
  meta: PaginationMeta;
}
