import type { AuthUser } from '../../../../core/auth/models/auth.models';
import type { PaginationMeta } from '../../models/pagination.model';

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
  status: 'not-started' | 'in-progress' | 'submitted' | 'auto-submitted';
  submittedAt: string | null;
  timeTakenSeconds: number | null;
  score: number | null;
  totalMarks: number | null;
  percentage: number | null;
  passed: boolean | null;
  resultStatus: 'final' | 'pending-review' | null;
  pendingReviewCount: number;
}

export interface ExamAttemptsPage {
  data: StudentAttempt[];
  meta: PaginationMeta;
}
