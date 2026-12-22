import type { AttemptExamSummary, AttemptSubmissionResponse, AttemptSummary } from './exam-attempt.model';
import type { PaginationMeta } from './pagination.model';

export type ExamAvailabilityState = 'upcoming' | 'open' | 'closed';

export interface AssignedExam extends AttemptExamSummary {
  readonly opensAt: string;
  readonly closesAt: string;
  readonly state: ExamAvailabilityState;
  readonly attempt: AttemptSummary | null;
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

export type ExamHistoryQuery = {
  page: number;
  limit: number;
  sort: string;
  order: string;
};

export type ExamSectionId = 'in-progress' | 'expired' | 'available' | 'upcoming' | 'completed' | 'closed';

export interface ActiveExamOperation {
  readonly examId: number;
  readonly label: string;
}

export interface ExamSection {
  readonly id: ExamSectionId;
  readonly title: string;
  readonly statusLabel: string;
  readonly exams: readonly AssignedExam[];
}

export interface ServerTimeAnchor {
  readonly serverTimeMs: number;
  readonly receivedAtWallMs: number;
}

export function findExamForAttempt(exams: readonly AssignedExam[], attemptId: number) {
  return exams.find((exam) => exam.attempt?.id === attemptId);
}

export function canViewExamResult(exam: AssignedExam | undefined): boolean {
  return exam?.state === 'closed' && exam.attempt?.status === 'submitted';
}
