import type {
  AttemptAnswer,
  AttemptQuestion,
  AttemptQuestionOption,
} from './question.models';

export type ResultStatus = 'final' | 'pending-review';

export interface ResultSummary {
  readonly score: number;
  readonly totalMarks: number;
  readonly percentage: number;
  readonly passed: boolean;
  readonly status: ResultStatus;
}

export interface ExamResult extends Pick<ResultSummary, 'score' | 'totalMarks' | 'percentage' | 'passed'> {
  attemptId: number;
  examTitle: string;
  submittedAt: string;
  timeTakenSeconds: number;
  passPercentage: number;
  resultStatus: ResultStatus;
  pendingReviewCount: number;
  questions: ResultQuestion[];
}

export interface ResultQuestion {
  questionId: number;
  number: number;
  type: AttemptQuestion['type'];
  text: string;
  marks: number;
  options?: AttemptQuestionOption[];
  yourAnswer: AttemptAnswer | null;
  correctAnswer: {
    optionIds?: string[];
    value?: boolean;
    acceptedAnswers?: string[];
    caseSensitive?: boolean;
  };
  outcome: 'correct' | 'wrong' | 'unanswered' | 'pending-review' | 'manually-marked';
  marksAwarded: number;
}
