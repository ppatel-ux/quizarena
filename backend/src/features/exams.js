import { HttpError, httpErrors } from '../core/errors.js';
import { booleanParam, listOfParam, matchesSearch, numberParam, oneOfParam, pageOf, sortItems, textParam } from '../core/listing.js';
import { formatDateTime, nowIso } from '../core/time.js';
import { checkBoolean, checkInteger, checkNumber, checkText, createValidator, parseDateTime } from '../core/validation.js';
import { ATTEMPT_STATUSES, MAX_EXAM_QUESTIONS, MAX_EXAM_QUESTION_MARKS, examState, isFinished } from '../domain.js';
import { round2 } from '../marking.js';
import { freezeQuestion } from '../snapshot.js';

// Once published, these can no longer change. Title, instructions and closing time stay editable.
const LOCKED_AFTER_PUBLISH = ['durationMinutes', 'passPercentage', 'opensAt', 'classIds', 'questions', 'settings'];

function readDateTimeField(v, field, value, label) {
  if (value === undefined || value === null || value === '') return null;
  const date = parseDateTime(value);
  if (!date) {
    v.fail(field, `${label} must be an ISO 8601 date-time, for example 2026-12-20T10:00:00+05:30.`);
    return null;
  }
  return date.toISOString();
}

function readSettings(v, input) {
  const settings = input ?? {};
  if (typeof settings !== 'object' || Array.isArray(settings)) {
    v.fail('settings', 'Settings must be an object.');
    return null;
  }
  checkBoolean(v, 'settings.shuffleQuestions', settings.shuffleQuestions, { label: 'Shuffle questions' });
  checkBoolean(v, 'settings.shuffleOptions', settings.shuffleOptions, { label: 'Shuffle options' });
  const negative = settings.negativeMarking ?? { enabled: false };
  checkBoolean(v, 'settings.negativeMarking.enabled', negative.enabled, { label: 'Negative marking' });
  if (negative.enabled === true) {
    checkNumber(v, 'settings.negativeMarking.deduction', negative.deduction, {
      label: 'Deduction per wrong answer',
      required: true,
      min: 0.25,
      max: 10,
    });
  }
  return {
    shuffleQuestions: settings.shuffleQuestions === true,
    shuffleOptions: settings.shuffleOptions === true,
    negativeMarking: { enabled: negative.enabled === true, deduction: negative.enabled === true ? negative.deduction : 0 },
  };
}

export function registerExamRoutes(router, { db, auth, views, attemptService }) {
  const users = db.collection('users');
  const classes = db.collection('classes');
  const questions = db.collection('questions');
  const exams = db.collection('exams');
  const attempts = db.collection('attempts');
  const teacherOnly = auth.requireRole('teacher');
  const studentOnly = auth.requireRole('student');

  const teacherClassIds = (teacher) => classes.filter((found) => found.teacherIds.includes(teacher.id)).map((found) => found.id);

  function ownExam(req) {
    const exam = exams.get(req.params.id);
    if (!exam) throw httpErrors.notFound('Exam');
    if (exam.createdBy !== req.user.id) throw httpErrors.forbidden('This exam belongs to another teacher.');
    return exam;
  }

  /** Reads the whole exam form. Drafts may be incomplete; publishing checks completeness. */
  function readExam(body, teacher, existing) {
    const v = createValidator();
    checkText(v, 'title', body.title, { label: 'Title', required: true, min: 3, max: 120 });
    checkText(v, 'instructions', body.instructions, { label: 'Instructions', max: 2000 });
    checkInteger(v, 'durationMinutes', body.durationMinutes, { label: 'Duration (minutes)', min: 1, max: 300 });
    checkNumber(v, 'passPercentage', body.passPercentage, { label: 'Pass percentage', min: 0, max: 100 });
    const opensAt = readDateTimeField(v, 'opensAt', body.opensAt, 'Opening time');
    const closesAt = readDateTimeField(v, 'closesAt', body.closesAt, 'Closing time');

    let classIds = [];
    if (body.classIds !== undefined && body.classIds !== null) {
      const allowed = teacherClassIds(teacher);
      if (!Array.isArray(body.classIds) || body.classIds.some((id) => !Number.isInteger(id))) {
        v.fail('classIds', 'Classes must be a list of class ids.');
      } else if (new Set(body.classIds).size !== body.classIds.length) {
        v.fail('classIds', 'A class is listed twice.');
      } else if (body.classIds.some((id) => !allowed.includes(id))) {
        v.fail('classIds', 'You can only assign exams to classes you teach (see GET /classes).');
      } else {
        classIds = [...body.classIds].sort((a, b) => a - b);
      }
    }

    let items = [];
    if (body.questions !== undefined && body.questions !== null) {
      if (!Array.isArray(body.questions)) {
        v.fail('questions', 'Questions must be a list of { "questionId": 1, "marks": 2 }.');
      } else if (body.questions.length > MAX_EXAM_QUESTIONS) {
        v.fail('questions', `An exam can have at most ${MAX_EXAM_QUESTIONS} questions.`);
      } else {
        const seen = new Set();
        items = body.questions.map((item, index) => {
          const field = `questions[${index}]`;
          const question = item && Number.isInteger(item.questionId) ? questions.get(item.questionId) : undefined;
          if (!question) {
            v.fail(`${field}.questionId`, 'Question not found.');
            return null;
          }
          if (seen.has(question.id)) v.fail(`${field}.questionId`, 'This question is already in the exam.');
          seen.add(question.id);
          const alreadyInExam = existing?.questions.some((old) => old.questionId === question.id);
          if (question.status === 'archived' && !alreadyInExam) {
            v.fail(`${field}.questionId`, 'Archived questions cannot be added to an exam.');
          }
          const marks = item.marks ?? question.marks;
          checkInteger(v, `${field}.marks`, marks, { label: 'Marks', required: true, min: 1, max: MAX_EXAM_QUESTION_MARKS });
          return { questionId: question.id, marks };
        });
      }
    }

    const settings = readSettings(v, body.settings);
    if (!existing || existing.status === 'draft') {
      checkWindow(v, { opensAt, closesAt, durationMinutes: body.durationMinutes }, { requireFutureOpening: true });
    }
    v.throwIfInvalid();
    return {
      title: body.title.trim(),
      instructions: String(body.instructions ?? '').trim(),
      durationMinutes: body.durationMinutes ?? null,
      passPercentage: body.passPercentage ?? null,
      opensAt,
      closesAt,
      classIds,
      questions: items,
      settings,
    };
  }

  function checkWindow(v, { opensAt, closesAt, durationMinutes }, { requireFutureOpening = false } = {}) {
    const opens = opensAt ? Date.parse(opensAt) : null;
    const closes = closesAt ? Date.parse(closesAt) : null;
    if (requireFutureOpening && opens !== null && opens <= Date.now()) {
      v.fail('opensAt', 'Opening time must be in the future.');
    }
    if (closes !== null && closes <= Date.now()) {
      v.fail('closesAt', 'Closing time must be in the future.');
    }
    if (opens === null || closes === null) return;
    if (closes <= opens) v.fail('closesAt', 'Closing time must be after opening time.');
    else if (durationMinutes && closes - opens < durationMinutes * 60_000) {
      v.fail('closesAt', `The exam window must be at least as long as the duration (${durationMinutes} minutes).`);
    }
  }

  // ---------- teacher: exams ----------

  router.get('/exams', teacherOnly, (req, res) => {
    const query = req.query;
    const status = oneOfParam(query, 'status', ['draft', 'published', 'all'], 'all');
    const states = listOfParam(query, 'state', ['draft', 'upcoming', 'open', 'closed']);
    const classId = numberParam(query, 'classId', { integer: true });
    const search = textParam(query, 'q');
    const mine = exams.filter(
      (exam) =>
        exam.createdBy === req.user.id &&
        (status === 'all' || exam.status === status) &&
        (!states.length || states.includes(examState(exam))) &&
        (classId === undefined || exam.classIds.includes(classId)) &&
        matchesSearch(search, [exam.title]),
    );
    const sorted = sortItems(mine, query, {
      fields: {
        createdAt: (exam) => exam.createdAt,
        updatedAt: (exam) => exam.updatedAt,
        opensAt: (exam) => exam.opensAt,
        closesAt: (exam) => exam.closesAt,
        title: (exam) => exam.title,
      },
      defaultSort: 'createdAt',
      defaultOrder: 'desc',
    });
    res.json(pageOf(sorted, query, views.examSummary, { defaultLimit: 10, maxLimit: 100 }));
  });

  router.get('/exams/:id', teacherOnly, (req, res) => {
    res.json(views.examDetail(ownExam(req)));
  });

  router.post('/exams', teacherOnly, (req, res) => {
    const input = readExam(req.body ?? {}, req.user);
    const now = nowIso();
    const exam = exams.insert({
      ...input,
      status: 'draft',
      snapshot: null,
      createdBy: req.user.id,
      createdAt: now,
      updatedAt: now,
      publishedAt: null,
    });
    res.status(201).json(views.examDetail(exam));
  });

  router.put('/exams/:id', teacherOnly, (req, res) => {
    const exam = ownExam(req);
    const body = req.body ?? {};
    const input = readExam(body, req.user, exam);

    if (exam.status === 'draft') {
      exams.update(exam.id, { ...input, updatedAt: nowIso() });
      return res.json(views.examDetail(exam));
    }

    const changed = LOCKED_AFTER_PUBLISH.filter(
      (field) => body[field] !== undefined && JSON.stringify(input[field]) !== JSON.stringify(exam[field]),
    );
    if (changed.length) {
      throw httpErrors.conflict(
        'EXAM_PUBLISHED',
        `This exam is published, so ${changed.join(', ')} can no longer change. You can still edit the title, instructions and closing time.`,
        { details: { lockedFields: changed } },
      );
    }
    const closesAt = body.closesAt === undefined ? exam.closesAt : input.closesAt;
    const v = createValidator();
    if (!closesAt) v.fail('closesAt', 'Closing time is required.');
    else if (closesAt !== exam.closesAt) checkWindow(v, { opensAt: exam.opensAt, closesAt, durationMinutes: exam.durationMinutes });
    v.throwIfInvalid();
    exams.update(exam.id, { title: input.title, instructions: input.instructions, closesAt, updatedAt: nowIso() });
    res.json(views.examDetail(exam));
  });

  router.delete('/exams/:id', teacherOnly, (req, res) => {
    const exam = ownExam(req);
    if (exam.status === 'published') {
      throw httpErrors.conflict('EXAM_PUBLISHED', 'Published exams cannot be deleted.');
    }
    exams.remove(exam.id);
    res.status(204).end();
  });

  router.post('/exams/:id/publish', teacherOnly, (req, res) => {
    const exam = ownExam(req);
    if (exam.status === 'published') throw httpErrors.conflict('EXAM_ALREADY_PUBLISHED', 'This exam is already published.');

    const v = createValidator();
    if (!exam.instructions) v.fail('instructions', 'Instructions are required.');
    if (!exam.durationMinutes) v.fail('durationMinutes', 'Duration is required.');
    if (exam.passPercentage === null || exam.passPercentage === undefined) v.fail('passPercentage', 'Pass percentage is required.');
    if (!exam.opensAt) v.fail('opensAt', 'Opening time is required.');
    if (!exam.closesAt) v.fail('closesAt', 'Closing time is required.');
    if (!exam.classIds.length) v.fail('classIds', 'Assign the exam to at least one class.');
    if (!exam.questions.length) v.fail('questions', 'Add at least one question.');
    checkWindow(v, exam, { requireFutureOpening: true });
    exam.questions.forEach((item, index) => {
      const question = questions.get(item.questionId);
      if (!question) v.fail(`questions[${index}].questionId`, 'This question no longer exists. Remove it from the exam.');
      else if (question.status === 'archived') v.fail(`questions[${index}].questionId`, 'This question is archived. Remove it or unarchive it.');
    });
    if (!v.valid) {
      throw new HttpError(400, 'EXAM_NOT_READY', 'The exam cannot be published yet. Fix the listed fields.', { fieldErrors: v.fieldErrors });
    }

    const now = nowIso();
    exams.update(exam.id, {
      status: 'published',
      publishedAt: now,
      updatedAt: now,
      snapshot: exam.questions.map((item) => {
        const question = questions.get(item.questionId);
        const subject = db.value('subjects').find((entry) => entry.id === question.subjectId);
        return { questionId: item.questionId, marks: item.marks, question: freezeQuestion(question, subject?.name ?? null) };
      }),
    });
    res.json(views.examDetail(exam));
  });

  // ---------- teacher: results ----------

  router.get('/exams/:id/attempts', teacherOnly, (req, res) => {
    const exam = ownExam(req);
    const query = req.query;
    const statuses = listOfParam(query, 'status', ['not-started', ...ATTEMPT_STATUSES]);
    const resultStatuses = listOfParam(query, 'resultStatus', ['final', 'pending-review']);
    const passed = booleanParam(query, 'passed');
    const classId = numberParam(query, 'classId', { integer: true });
    const search = textParam(query, 'q');

    const examAttempts = attempts.filter((attempt) => attempt.examId === exam.id);
    const studentIds = new Set([
      ...users.filter((user) => user.role === 'student' && exam.classIds.includes(user.classId)).map((user) => user.id),
      ...examAttempts.map((attempt) => attempt.studentId),
    ]);
    const rows = [...studentIds].map((studentId) => {
      const student = users.get(studentId);
      const attempt = examAttempts.find((item) => item.studentId === studentId);
      const result = attempt?.result;
      return {
        student: {
          id: student.id,
          name: student.name,
          email: student.email,
          active: student.active,
          classId: student.classId ?? null,
          className: views.classRef(student.classId)?.name ?? null,
        },
        attemptId: attempt?.id ?? null,
        status: attempt?.status ?? 'not-started',
        startedAt: attempt?.startedAt ?? null,
        submittedAt: attempt?.submittedAt ?? null,
        timeTakenSeconds: attempt?.timeTakenSeconds ?? null,
        score: result?.score ?? null,
        totalMarks: result?.totalMarks ?? null,
        percentage: result?.percentage ?? null,
        passed: result ? result.passed : null,
        resultStatus: result?.status ?? null,
        pendingReviewCount: result?.pendingReviewCount ?? 0,
        focusLossCount: attempt?.focusLossCount ?? 0,
      };
    });

    const filtered = rows.filter(
      (row) =>
        (!statuses.length || statuses.includes(row.status)) &&
        (!resultStatuses.length || resultStatuses.includes(row.resultStatus)) &&
        (passed === undefined || row.passed === passed) &&
        (classId === undefined || row.student.classId === classId) &&
        matchesSearch(search, [row.student.name, row.student.email]),
    );
    const sorted = sortItems(filtered, query, {
      fields: {
        name: (row) => row.student.name,
        score: (row) => row.score,
        percentage: (row) => row.percentage,
        submittedAt: (row) => row.submittedAt,
        timeTaken: (row) => row.timeTakenSeconds,
        status: (row) => row.status,
      },
      defaultSort: 'name',
    });
    res.json(pageOf(sorted, query, (row) => row, { defaultLimit: 50, maxLimit: 200 }));
  });

  router.get('/exams/:id/stats', teacherOnly, (req, res) => {
    const exam = ownExam(req);
    if (exam.status !== 'published') throw httpErrors.conflict('EXAM_NOT_PUBLISHED', 'Statistics are available once the exam is published.');

    const assigned = users.filter((user) => user.role === 'student' && exam.classIds.includes(user.classId)).length;
    const examAttempts = attempts.filter((attempt) => attempt.examId === exam.id);
    const done = examAttempts.filter(isFinished);
    const percents = done.map((attempt) => attempt.result.percentage);
    const scores = done.map((attempt) => attempt.result.score);
    const average = (list) => (list.length ? round2(list.reduce((sum, value) => sum + value, 0) / list.length) : null);
    const passedCount = done.filter((attempt) => attempt.result.passed).length;

    const questionStats = exam.snapshot.map((item) => {
      const outcomes = done.map((attempt) => attempt.result.breakdown[item.questionId]?.outcome);
      const wrong = outcomes.filter((outcome) => outcome === 'wrong').length;
      const unanswered = outcomes.filter((outcome) => outcome === 'unanswered').length;
      return {
        questionId: item.questionId,
        text: item.question.text,
        topic: item.question.topic,
        attempted: done.length - unanswered,
        wrong,
        unanswered,
        wrongPercentage: done.length ? round2((wrong / done.length) * 100) : 0,
      };
    });

    const topics = new Map();
    for (const item of exam.snapshot) {
      const entry = topics.get(item.question.topic) ?? { topic: item.question.topic, earned: 0, possible: 0 };
      for (const attempt of done) {
        entry.earned += Math.max(0, attempt.result.breakdown[item.questionId]?.marksAwarded ?? 0);
        entry.possible += item.marks;
      }
      topics.set(item.question.topic, entry);
    }

    res.json({
      examId: exam.id,
      totalMarks: exam.snapshot.reduce((sum, item) => sum + item.marks, 0),
      passPercentage: exam.passPercentage,
      assignedStudents: assigned,
      notStarted: Math.max(0, assigned - examAttempts.length),
      inProgress: examAttempts.filter((attempt) => attempt.status === 'in-progress').length,
      submitted: done.length,
      pendingReview: done.filter((attempt) => attempt.result.status === 'pending-review').length,
      passedCount,
      failedCount: done.length - passedCount,
      passRate: done.length ? round2((passedCount / done.length) * 100) : null,
      averagePercentage: average(percents),
      highestPercentage: percents.length ? Math.max(...percents) : null,
      lowestPercentage: percents.length ? Math.min(...percents) : null,
      averageScore: average(scores),
      highestScore: scores.length ? Math.max(...scores) : null,
      lowestScore: scores.length ? Math.min(...scores) : null,
      mostMissedQuestions: questionStats
        .filter((stat) => stat.wrong > 0)
        .sort((a, b) => b.wrong - a.wrong || a.questionId - b.questionId)
        .slice(0, 5),
      topicPerformance: [...topics.values()].map((entry) => ({
        topic: entry.topic,
        percentage: entry.possible ? round2((entry.earned / entry.possible) * 100) : null,
      })),
    });
  });

  // ---------- student ----------

  const assignedTo = (exam, student) => exam.status === 'published' && student.classId && exam.classIds.includes(student.classId);
  const attemptOf = (exam, student) => attempts.find((attempt) => attempt.examId === exam.id && attempt.studentId === student.id);

  function studentExam(req) {
    const exam = exams.get(req.params.id);
    const attempt = exam ? attemptOf(exam, req.user) : undefined;
    if (!exam || exam.status !== 'published') throw httpErrors.notFound('Exam');
    if (!assignedTo(exam, req.user) && !attempt) throw httpErrors.forbidden('This exam is not assigned to your class.');
    return { exam, attempt };
  }

  router.get('/me/exams', studentOnly, (req, res) => {
    const list = exams
      .filter((exam) => assignedTo(exam, req.user) || (exam.status === 'published' && attemptOf(exam, req.user)))
      .sort((a, b) => a.opensAt.localeCompare(b.opensAt));
    res.json({
      serverTime: nowIso(),
      data: list.map((exam) => {
        const attempt = attemptOf(exam, req.user);
        return views.studentExamView(exam, attempt);
      }),
    });
  });

  router.get('/me/exams/:id', studentOnly, (req, res) => {
    const { exam, attempt } = studentExam(req);
    res.json({ serverTime: nowIso(), ...views.studentExamView(exam, attempt) });
  });

  router.post('/exams/:id/start', studentOnly, (req, res) => {
    const { exam, attempt } = studentExam(req);
    if (attempt) {
      if (attempt.status === 'in-progress') return res.json(views.attemptView(attempt, exam));
      throw httpErrors.conflict('ALREADY_SUBMITTED', 'You have already submitted this exam. It cannot be taken again.', {
        details: { attemptId: attempt.id, status: attempt.status },
      });
    }
    const now = Date.now();
    if (now < Date.parse(exam.opensAt)) {
      throw httpErrors.conflict('EXAM_NOT_OPEN', `This exam opens on ${formatDateTime(exam.opensAt)}.`, { details: { opensAt: exam.opensAt } });
    }
    if (now >= Date.parse(exam.closesAt)) {
      throw httpErrors.conflict('EXAM_CLOSED', 'This exam has closed.', { details: { closesAt: exam.closesAt } });
    }
    res.status(201).json(views.attemptView(attemptService.start(exam, req.user), exam));
  });
}
