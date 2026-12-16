// Marking rules. Used by the API and by the seed, so demo results follow the same rules.
//
// single / truefalse : full marks when correct
// multiple           : full marks only when the chosen set equals the correct set (no partial marks)
// text               : trimmed, repeated spaces collapsed, compared with the accepted answers
//                      (case-insensitive unless the question is case-sensitive). No match = "pending-review",
//                      0 marks until a teacher marks it.
// negative marking   : the deduction applies to wrong single, multiple and true/false answers only.
//                      The total never goes below 0.
import { ATTEMPT_GRACE_SECONDS } from './domain.js';

export const round2 = (value) => Math.round(value * 100) / 100;

export function normalizeText(value, caseSensitive) {
  const collapsed = String(value ?? '').trim().replace(/\s+/g, ' ');
  return caseSensitive ? collapsed : collapsed.toLowerCase();
}

export function isAnswered(question, answer) {
  if (!answer) return false;
  if (question.type === 'single' || question.type === 'multiple') return Array.isArray(answer.optionIds) && answer.optionIds.length > 0;
  if (question.type === 'truefalse') return typeof answer.value === 'boolean';
  return typeof answer.text === 'string' && answer.text.trim().length > 0;
}

export function correctAnswerOf(question) {
  if (question.type === 'single' || question.type === 'multiple') {
    return { optionIds: question.options.filter((option) => option.isCorrect).map((option) => option.id) };
  }
  if (question.type === 'truefalse') return { value: question.correctAnswer };
  return { acceptedAnswers: question.acceptedAnswers, caseSensitive: question.caseSensitive };
}

export function autoMark(question, marks, answer, negativeMarking) {
  if (!isAnswered(question, answer)) return { outcome: 'unanswered', marksAwarded: 0 };
  const wrong = { outcome: 'wrong', marksAwarded: negativeMarking?.enabled ? -negativeMarking.deduction : 0 };
  const correct = { outcome: 'correct', marksAwarded: marks };

  if (question.type === 'single' || question.type === 'multiple') {
    const expected = correctAnswerOf(question).optionIds.sort();
    const given = [...new Set(answer.optionIds)].sort();
    const same = expected.length === given.length && expected.every((id, index) => id === given[index]);
    return same ? correct : wrong;
  }
  if (question.type === 'truefalse') return answer.value === question.correctAnswer ? correct : wrong;

  const given = normalizeText(answer.text, question.caseSensitive);
  const matched = question.acceptedAnswers.some((accepted) => normalizeText(accepted, question.caseSensitive) === given);
  return matched ? correct : { outcome: 'pending-review', marksAwarded: 0 };
}

/** Marks every question of the exam snapshot. Marks a teacher set by hand are kept. */
export function computeResult(exam, attempt) {
  const breakdown = {};
  let score = 0;
  let totalMarks = 0;
  let pendingReviewCount = 0;

  for (const item of exam.snapshot) {
    totalMarks += item.marks;
    const previous = attempt.result?.breakdown?.[item.questionId];
    const entry = previous?.manual
      ? previous
      : { ...autoMark(item.question, item.marks, attempt.answers[item.questionId], exam.settings.negativeMarking), manual: false };
    breakdown[item.questionId] = entry;
    score += entry.marksAwarded;
    if (entry.outcome === 'pending-review') pendingReviewCount += 1;
  }

  score = Math.max(0, round2(score));
  const percentage = totalMarks ? round2((score / totalMarks) * 100) : 0;
  return {
    score,
    totalMarks,
    percentage,
    passed: percentage >= exam.passPercentage,
    status: pendingReviewCount ? 'pending-review' : 'final',
    pendingReviewCount,
    breakdown,
  };
}

export const deadlineOf = (attempt) => Date.parse(attempt.expiresAt);
export const isPastGrace = (attempt, now = Date.now()) => now > deadlineOf(attempt) + ATTEMPT_GRACE_SECONDS * 1000;

/**
 * Ends an attempt and marks it. Submitted after the deadline (inside the grace period) or
 * finished by the server = "auto-submitted". Time taken never exceeds the time allowed.
 */
export function finalizeAttempt(attempt, exam, now = Date.now()) {
  const deadline = deadlineOf(attempt);
  const submittedMs = isPastGrace(attempt, now) ? deadline : now;
  attempt.status = now > deadline ? 'auto-submitted' : 'submitted';
  attempt.submittedAt = new Date(submittedMs).toISOString();
  attempt.timeTakenSeconds = Math.max(0, Math.round((Math.min(submittedMs, deadline) - Date.parse(attempt.startedAt)) / 1000));
  attempt.result = computeResult(exam, attempt);
  return attempt;
}
