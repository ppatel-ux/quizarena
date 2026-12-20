import type { AssignedExam } from './assigned-exams.model';

export interface ExamInstructionsDialogData {
  readonly exam: Pick<
    AssignedExam,
    | 'title'
    | 'instructions'
    | 'durationMinutes'
    | 'passPercentage'
    | 'totalMarks'
    | 'questionCount'
    | 'opensAt'
    | 'closesAt'
    | 'negativeMarking'
  >;
}

export type ExamInstructionsDialogResult = 'start' | 'cancel';
