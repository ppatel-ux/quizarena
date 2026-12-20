import type { AttemptSubmissionResponse } from './exam-attempt.model';
import type { PaginationMeta } from './pagination.model';

type ExamAvailabilityState = 'upcoming' | 'open' | 'closed';

type StudentAttemptStatus = 'in-progress' | 'submitted';

type StudentExamResultStatus = 'final' | 'pending-review';

type StudentExamResultSummary = {
  readonly score: number;
  readonly totalMarks: number;
  readonly percentage: number;
  readonly passed: boolean;
  readonly status: StudentExamResultStatus;
}

type StudentExamAttemptSummary = {
  readonly id: number;
  readonly status: StudentAttemptStatus;
  readonly startedAt: string;
  readonly expiresAt: string;
  readonly submittedAt: string | null;
  readonly result: StudentExamResultSummary | null;
}

export type AssignedExam ={
  readonly id: number;
  readonly title: string;
  readonly instructions: string;
  readonly durationMinutes: number;
  readonly passPercentage: number;
  readonly totalMarks: number;
  readonly questionCount: number;
  readonly opensAt: string;
  readonly closesAt: string;
  readonly state: ExamAvailabilityState;
  readonly negativeMarking: {
    readonly enabled: boolean;
    readonly deduction: number;
  };
  readonly attempt: StudentExamAttemptSummary | null;
}

export type AssignedExamsResponse = {
  readonly serverTime: string;
  readonly data: readonly AssignedExam[];
}

export interface AssignedExamDetailResponse extends AssignedExam {
  readonly serverTime: string;
}

export interface ExamHistoryResponse {
  data: (AttemptSubmissionResponse & { examTitle: string })[];
  meta: PaginationMeta;
}
