import type {
  AttemptAnswer,
  AttemptQuestion,
  AttemptQuestionOption,
} from '../exam-attempt/models/question.models';

export interface ExamResult {
  attemptId: number;
  examTitle: string;
  submittedAt: string;
  timeTakenSeconds: number;
  score: number;
  totalMarks: number;
  percentage: number;
  passPercentage: number;
  passed: boolean;
  resultStatus: 'final' | 'pending-review';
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
