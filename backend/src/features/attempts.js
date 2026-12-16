import { httpErrors } from '../core/errors.js';
import { pageOf, sortItems } from '../core/listing.js';
import { nowIso } from '../core/time.js';
import { checkNumber, checkOneOf, createValidator } from '../core/validation.js';
import { isFinished } from '../domain.js';
import { computeResult, deadlineOf, isPastGrace, finalizeAttempt, round2 } from '../marking.js';

const ANSWER_KEYS = {
  single: ['optionIds', 'markedForReview'],
  multiple: ['optionIds', 'markedForReview'],
  truefalse: ['value', 'markedForReview'],
  text: ['text', 'markedForReview'],
};

/** Validates { answers: { "<questionId>": {...} | null } } against the exam's questions. */
function readAnswers(body, exam) {
  const v = createValidator();
  const input = body?.answers;
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length) {
    v.fail('answers', 'Send { "answers": { "<questionId>": { ... } } } with at least one question.');
    v.throwIfInvalid();
  }

  const changes = {};
  for (const [key, value] of Object.entries(input)) {
    const field = `answers.${key}`;
    const item = exam.snapshot.find((entry) => String(entry.questionId) === key);
    if (!item) {
      v.fail(field, 'This question is not part of the exam.');
      continue;
    }
    if (value === null) {
      changes[key] = null;
      continue;
    }
    if (typeof value !== 'object' || Array.isArray(value)) {
      v.fail(field, 'Each answer must be an object or null.');
      continue;
    }

    const { question } = item;
    const allowed = ANSWER_KEYS[question.type];
    const unexpected = Object.keys(value).filter((name) => !allowed.includes(name));
    if (unexpected.length) {
      v.fail(field, `A ${question.type} question accepts only: ${allowed.join(', ')}.`);
      continue;
    }

    const answer = {};
    if (value.markedForReview !== undefined) {
      if (typeof value.markedForReview === 'boolean') answer.markedForReview = value.markedForReview;
      else v.fail(`${field}.markedForReview`, 'markedForReview must be true or false.');
    }
    if (value.optionIds !== undefined) {
      const ids = value.optionIds;
      const valid =
        Array.isArray(ids) &&
        ids.every((id) => typeof id === 'string' && question.options.some((option) => option.id === id)) &&
        new Set(ids).size === ids.length;
      if (!valid) v.fail(`${field}.optionIds`, 'Use option ids from this question, each at most once.');
      else if (question.type === 'single' && ids.length > 1) v.fail(`${field}.optionIds`, 'Choose only one option for this question.');
      else answer.optionIds = ids;
    }
    if (value.value !== undefined) {
      if (value.value === null || typeof value.value === 'boolean') answer.value = value.value;
      else v.fail(`${field}.value`, 'The answer must be true, false or null.');
    }
    if (value.text !== undefined) {
      if (typeof value.text === 'string' && value.text.length <= 500) answer.text = value.text;
      else v.fail(`${field}.text`, 'The answer must be text of at most 500 characters.');
    }
    changes[key] = answer;
  }
  v.throwIfInvalid();
  return changes;
}

export function registerAttemptRoutes(router, { db, auth, views, attemptService }) {
  const exams = db.collection('exams');
  const attempts = db.collection('attempts');
  const studentOnly = auth.requireRole('student');
  const teacherOnly = auth.requireRole('teacher');
  const studentOrTeacher = auth.requireRole('student', 'teacher');

  /** Loads an attempt the caller may see and finishes it first if its time is over. */
  function loadAttempt(req) {
    const attempt = attempts.get(req.params.id);
    if (!attempt) throw httpErrors.notFound('Attempt');
    const exam = exams.get(attempt.examId);
    if (req.user.role === 'student' && attempt.studentId !== req.user.id) {
      throw httpErrors.forbidden('This attempt belongs to another student.');
    }
    if (req.user.role === 'teacher' && exam.createdBy !== req.user.id) {
      throw httpErrors.forbidden('This exam belongs to another teacher.');
    }
    attemptService.refresh(attempt, exam);
    return { attempt, exam };
  }

  function assertInProgress(attempt) {
    if (attempt.status === 'in-progress') return;
    const autoSubmitted = attempt.status === 'auto-submitted';
    throw httpErrors.conflict(
      autoSubmitted ? 'ATTEMPT_EXPIRED' : 'ATTEMPT_SUBMITTED',
      autoSubmitted
        ? 'Time is up. Your exam was submitted automatically with the answers saved before the deadline.'
        : 'This exam has already been submitted.',
      { details: { attemptId: attempt.id, status: attempt.status } },
    );
  }

  // ---------- student ----------

  router.get('/attempts/:id', studentOnly, (req, res) => {
    const { attempt, exam } = loadAttempt(req);
    res.json(views.attemptView(attempt, exam));
  });

  router.patch('/attempts/:id/answers', studentOnly, (req, res) => {
    const { attempt, exam } = loadAttempt(req);
    assertInProgress(attempt);
    const changes = readAnswers(req.body, exam);
    const savedAt = nowIso();
    for (const [questionId, answer] of Object.entries(changes)) {
      if (answer === null) delete attempt.answers[questionId];
      else attempt.answers[questionId] = { ...(attempt.answers[questionId] ?? {}), ...answer, savedAt };
    }
    attempt.lastSavedAt = savedAt;
    db.save();
    res.json({
      savedAt,
      serverTime: savedAt,
      remainingSeconds: Math.max(0, Math.ceil((deadlineOf(attempt) - Date.now()) / 1000)),
      answers: attempt.answers,
    });
  });

  router.post('/attempts/:id/events', studentOnly, (req, res) => {
    const { attempt } = loadAttempt(req);
    assertInProgress(attempt);
    const v = createValidator();
    checkOneOf(v, 'type', req.body?.type, ['focus-lost'], { label: 'Event type' });
    v.throwIfInvalid();
    attempt.focusLossCount += 1;
    db.save();
    res.json({ focusLossCount: attempt.focusLossCount });
  });

  router.post('/attempts/:id/submit', studentOnly, (req, res) => {
    const attempt = attempts.get(req.params.id);
    if (!attempt) throw httpErrors.notFound('Attempt');
    if (attempt.studentId !== req.user.id) throw httpErrors.forbidden('This attempt belongs to another student.');
    const exam = exams.get(attempt.examId);
    if (attempt.status !== 'in-progress') {
      throw httpErrors.conflict('ALREADY_SUBMITTED', 'This exam has already been submitted.', {
        details: { attemptId: attempt.id, status: attempt.status },
      });
    }
    if (isPastGrace(attempt)) {
      finalizeAttempt(attempt, exam);
      db.save();
      throw httpErrors.conflict('ATTEMPT_EXPIRED', 'Time is up. Your exam was submitted automatically with the answers saved before the deadline.', {
        details: { attemptId: attempt.id, status: attempt.status },
      });
    }
    finalizeAttempt(attempt, exam);
    db.save();
    res.json(views.attemptSummary(attempt));
  });

  router.get('/me/attempts', studentOnly, (req, res) => {
    const mine = attempts.filter((attempt) => attempt.studentId === req.user.id);
    mine.forEach((attempt) => attemptService.refresh(attempt));
    const done = mine.filter(isFinished);
    const sorted = sortItems(done, req.query, {
      fields: { submittedAt: (attempt) => attempt.submittedAt, percentage: (attempt) => attempt.result.percentage },
      defaultSort: 'submittedAt',
      defaultOrder: 'desc',
    });
    res.json(
      pageOf(
        sorted,
        req.query,
        (attempt) => {
          const exam = exams.get(attempt.examId);
          return { ...views.attemptSummary(attempt), examId: exam.id, examTitle: exam.title, passPercentage: exam.passPercentage };
        },
        { defaultLimit: 20, maxLimit: 100 },
      ),
    );
  });

  // ---------- results ----------

  router.get('/attempts/:id/result', studentOrTeacher, (req, res) => {
    const { attempt, exam } = loadAttempt(req);
    if (!isFinished(attempt)) {
      throw httpErrors.conflict('RESULT_NOT_AVAILABLE', 'The result is available after the exam is submitted.');
    }
    res.json(views.resultView(attempt, exam, { forTeacher: req.user.role === 'teacher' }));
  });

  // Teachers mark answers that need review, or change any mark (the total is recalculated).
  router.patch('/attempts/:id/answers/:questionId/marks', teacherOnly, (req, res) => {
    const { attempt, exam } = loadAttempt(req);
    if (!isFinished(attempt)) throw httpErrors.conflict('ATTEMPT_IN_PROGRESS', 'The student has not submitted this exam yet.');
    const item = exam.snapshot.find((entry) => String(entry.questionId) === req.params.questionId);
    if (!item) throw httpErrors.notFound('Question in this exam');

    const v = createValidator();
    checkNumber(v, 'marksAwarded', req.body?.marksAwarded, { label: 'Marks awarded', required: true, min: 0, max: item.marks });
    v.throwIfInvalid();

    const previous = attempt.result.breakdown[item.questionId];
    attempt.result.breakdown[item.questionId] = {
      outcome: 'manually-marked',
      marksAwarded: round2(req.body.marksAwarded),
      manual: true,
      autoOutcome: previous.manual ? previous.autoOutcome : previous.outcome,
      markedBy: req.user.id,
      markedAt: nowIso(),
    };
    attempt.result = computeResult(exam, attempt);
    db.save();
    res.json(views.resultView(attempt, exam, { forTeacher: true }));
  });
}
