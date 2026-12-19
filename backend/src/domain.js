// QuizArena business rules in one place.

export const ROLES = ['admin', 'teacher', 'student'];
export const QUESTION_TYPES = ['single', 'multiple', 'truefalse', 'text'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const QUESTION_STATUSES = ['active', 'archived'];
export const ATTEMPT_STATUSES = ['in-progress', 'submitted'];

export const OPTION_LIMITS = { min: 2, max: 6 };
export const MAX_QUESTION_MARKS = 10;
export const MAX_EXAM_QUESTION_MARKS = 20;
export const MAX_EXAM_QUESTIONS = 100;

/** draft | upcoming | open | closed */
export function examState(exam, now = Date.now()) {
  if (exam.status === 'draft') return 'draft';
  if (now < Date.parse(exam.opensAt)) return 'upcoming';
  if (now < Date.parse(exam.closesAt)) return 'open';
  return 'closed';
}

export const isFinished = (attempt) => attempt.status === 'submitted';
