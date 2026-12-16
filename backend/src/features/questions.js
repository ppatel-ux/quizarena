import { httpErrors } from '../core/errors.js';
import { listOfParam, listParam, matchesSearch, numberParam, oneOfParam, pageOf, sortItems, textParam } from '../core/listing.js';
import { nowIso } from '../core/time.js';
import { checkBoolean, checkInteger, checkOneOf, checkText, createValidator } from '../core/validation.js';
import { DIFFICULTIES, MAX_QUESTION_MARKS, OPTION_LIMITS, QUESTION_TYPES } from '../domain.js';
import { normalizeText } from '../marking.js';

function readOptions(v, type, input) {
  if (!Array.isArray(input) || input.length < OPTION_LIMITS.min || input.length > OPTION_LIMITS.max) {
    v.fail('options', `Add between ${OPTION_LIMITS.min} and ${OPTION_LIMITS.max} options.`);
    return [];
  }
  const keptIds = new Set();
  const texts = new Set();
  const options = input.map((option, index) => {
    const field = `options[${index}]`;
    if (!option || typeof option !== 'object') {
      v.fail(field, 'Each option must look like { "text": "...", "isCorrect": true }.');
      return null;
    }
    checkText(v, `${field}.text`, option.text, { label: 'Option text', required: true, max: 300 });
    checkBoolean(v, `${field}.isCorrect`, option.isCorrect, { label: 'isCorrect' });
    const key = String(option.text ?? '').trim().toLowerCase();
    if (key && texts.has(key)) v.fail(`${field}.text`, 'Two options have the same text.');
    texts.add(key);
    // Existing option ids are kept, so reordering options keeps their identity.
    const id = typeof option.id === 'string' && /^o\d{1,3}$/.test(option.id) && !keptIds.has(option.id) ? option.id : null;
    if (id) keptIds.add(id);
    return { id, text: String(option.text ?? '').trim(), isCorrect: option.isCorrect === true };
  });

  let counter = 1;
  for (const option of options) {
    if (option && !option.id) {
      while (keptIds.has(`o${counter}`)) counter += 1;
      option.id = `o${counter}`;
      keptIds.add(option.id);
    }
  }
  const correct = options.filter((option) => option?.isCorrect).length;
  if (type === 'single' && correct !== 1) v.fail('options', 'Mark exactly one option as correct.');
  if (type === 'multiple' && correct < 1) v.fail('options', 'Mark at least one option as correct.');
  return options;
}

function readAcceptedAnswers(v, input, caseSensitive) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 10) {
    v.fail('acceptedAnswers', 'Add between 1 and 10 accepted answers.');
    return [];
  }
  const seen = new Set();
  return input.map((answer, index) => {
    checkText(v, `acceptedAnswers[${index}]`, answer, { label: 'Accepted answer', required: true, max: 100 });
    const key = normalizeText(answer, caseSensitive);
    if (key && seen.has(key)) v.fail(`acceptedAnswers[${index}]`, 'This accepted answer is listed twice.');
    seen.add(key);
    return String(answer ?? '').trim();
  });
}

export function registerQuestionRoutes(router, { db, auth, views }) {
  const questions = db.collection('questions');
  const exams = db.collection('exams');
  const subjects = db.value('subjects');
  const teacherOnly = auth.requireRole('teacher');

  function findQuestion(id) {
    const question = questions.get(id);
    if (!question) throw httpErrors.notFound('Question');
    return question;
  }

  function readQuestion(body) {
    const v = createValidator();
    const subject = subjects.find((item) => item.id === body.subjectId);
    v.check('subjectId', Boolean(subject), 'Choose a subject from GET /subjects.');
    if (subject) checkOneOf(v, 'topic', body.topic, subject.topics, { label: 'Topic' });
    checkOneOf(v, 'difficulty', body.difficulty, DIFFICULTIES, { label: 'Difficulty' });
    checkOneOf(v, 'type', body.type, QUESTION_TYPES, { label: 'Question type' });
    checkText(v, 'text', body.text, { label: 'Question text', required: true, min: 5, max: 1000 });
    checkInteger(v, 'marks', body.marks, { label: 'Marks', required: true, min: 1, max: MAX_QUESTION_MARKS });

    const question = {
      subjectId: body.subjectId,
      topic: body.topic,
      difficulty: body.difficulty,
      type: body.type,
      text: String(body.text ?? '').trim(),
      marks: body.marks,
    };
    if (body.type === 'single' || body.type === 'multiple') {
      question.options = readOptions(v, body.type, body.options);
    } else if (body.type === 'truefalse') {
      v.check('correctAnswer', typeof body.correctAnswer === 'boolean', 'Set correctAnswer to true or false.');
      question.correctAnswer = body.correctAnswer;
    } else if (body.type === 'text') {
      checkBoolean(v, 'caseSensitive', body.caseSensitive, { label: 'caseSensitive' });
      question.caseSensitive = body.caseSensitive === true;
      question.acceptedAnswers = readAcceptedAnswers(v, body.acceptedAnswers, question.caseSensitive);
    }
    v.throwIfInvalid();
    return question;
  }

  router.get('/subjects', auth.requireRole('teacher', 'admin'), (req, res) => {
    res.json(subjects);
  });

  // Picks random active questions, for example to fill an exam quickly.
  router.get('/questions/random', teacherOnly, (req, res) => {
    const query = req.query;
    const subjectId = numberParam(query, 'subjectId', { integer: true });
    const count = numberParam(query, 'count', { min: 1, max: 50, integer: true });
    if (subjectId === undefined || count === undefined) {
      throw httpErrors.invalidQuery('Send "subjectId" and "count" (1-50). "topic", "difficulty" and "exclude" are optional.');
    }
    const topic = textParam(query, 'topic');
    const difficulties = listOfParam(query, 'difficulty', DIFFICULTIES);
    const exclude = new Set(listParam(query.exclude).map(Number));
    const pool = questions.filter(
      (question) =>
        question.status === 'active' &&
        question.subjectId === subjectId &&
        (!topic || question.topic === topic) &&
        (!difficulties.length || difficulties.includes(question.difficulty)) &&
        !exclude.has(question.id),
    );
    if (pool.length < count) {
      throw httpErrors.conflict('NOT_ENOUGH_QUESTIONS', `Only ${pool.length} matching question(s) are available.`, {
        details: { available: pool.length, requested: count },
      });
    }
    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const picked = shuffled.slice(0, count);
    res.json(picked.map((question) => views.questionView(question)));
  });

  router.get('/questions', teacherOnly, (req, res) => {
    const query = req.query;
    const subjectId = numberParam(query, 'subjectId', { integer: true });
    const topic = textParam(query, 'topic');
    const difficulties = listOfParam(query, 'difficulty', DIFFICULTIES);
    const types = listOfParam(query, 'type', QUESTION_TYPES);
    const status = oneOfParam(query, 'status', ['active', 'archived', 'all'], 'active');
    const search = textParam(query, 'q');

    const matches = questions.filter(
      (question) =>
        (subjectId === undefined || question.subjectId === subjectId) &&
        (!topic || question.topic === topic) &&
        (!difficulties.length || difficulties.includes(question.difficulty)) &&
        (!types.length || types.includes(question.type)) &&
        (status === 'all' || question.status === status) &&
        matchesSearch(search, [question.text, question.topic]),
    );
    const order = { easy: 1, medium: 2, hard: 3 };
    const sorted = sortItems(matches, query, {
      fields: {
        createdAt: (question) => question.createdAt,
        updatedAt: (question) => question.updatedAt,
        difficulty: (question) => order[question.difficulty],
        marks: (question) => question.marks,
        topic: (question) => question.topic,
      },
      defaultSort: 'createdAt',
      defaultOrder: 'desc',
    });
    res.json(pageOf(sorted, query, views.questionView, { defaultLimit: 10, maxLimit: 100 }));
  });

  router.get('/questions/:id', teacherOnly, (req, res) => {
    res.json(views.questionView(findQuestion(req.params.id)));
  });

  router.post('/questions', teacherOnly, (req, res) => {
    const now = nowIso();
    const question = questions.insert({ ...readQuestion(req.body ?? {}), status: 'active', createdBy: req.user.id, createdAt: now, updatedAt: now });
    res.status(201).json(views.questionView(question));
  });

  // Published exams keep a frozen copy of their questions, so editing here never changes them.
  router.put('/questions/:id', teacherOnly, (req, res) => {
    const question = findQuestion(req.params.id);
    const next = readQuestion(req.body ?? {});
    delete question.options;
    delete question.correctAnswer;
    delete question.acceptedAnswers;
    delete question.caseSensitive;
    questions.update(question.id, { ...next, updatedAt: nowIso() });
    res.json(views.questionView(question));
  });

  router.post('/questions/:id/archive', teacherOnly, (req, res) => {
    const question = findQuestion(req.params.id);
    if (question.status !== 'archived') questions.update(question.id, { status: 'archived', updatedAt: nowIso() });
    res.json(views.questionView(question));
  });

  router.post('/questions/:id/unarchive', teacherOnly, (req, res) => {
    const question = findQuestion(req.params.id);
    if (question.status !== 'active') questions.update(question.id, { status: 'active', updatedAt: nowIso() });
    res.json(views.questionView(question));
  });

  router.delete('/questions/:id', teacherOnly, (req, res) => {
    const question = findQuestion(req.params.id);
    const published = exams.filter((exam) => exam.status === 'published' && exam.snapshot.some((item) => item.questionId === question.id));
    if (published.length) {
      throw httpErrors.conflict('QUESTION_IN_USE', 'This question is used in a published exam. Archive it instead.', {
        details: { exams: published.map((exam) => ({ id: exam.id, title: exam.title })) },
      });
    }
    const drafts = exams.filter((exam) => exam.status === 'draft' && exam.questions.some((item) => item.questionId === question.id));
    for (const exam of drafts) {
      exam.questions = exam.questions.filter((item) => item.questionId !== question.id);
      exam.updatedAt = nowIso();
    }
    questions.remove(question.id);
    res.json({ deleted: true, removedFromDraftExams: drafts.map((exam) => ({ id: exam.id, title: exam.title })) });
  });
}
