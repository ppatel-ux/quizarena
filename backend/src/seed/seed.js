// Builds data/db.json. Content is the same on every run; dates are calculated from "now",
// so the open, upcoming and closed exams stay that way whenever you reset.
import fs from 'node:fs';
import { hashPassword } from '../core/auth.js';
import { createRandom } from '../core/random.js';
import { addDays } from '../core/time.js';
import { computeResult, finalizeAttempt } from '../marking.js';
import { DATA_DIR, DB_FILE } from '../paths.js';
import { freezeQuestion } from '../snapshot.js';
import { ARCHIVED_QUESTIONS, CLASSES, EXAMS, QUESTION_BANK, STAFF, SUBJECTS, TOPIC_CODES, UNASSIGNED_STUDENTS } from './content.js';

export const DEMO_PASSWORD = 'Password@123';
const MARKS_BY_DIFFICULTY = { easy: 1, medium: 2, hard: 3 };
const DEFAULT_SETTINGS = { shuffleQuestions: false, shuffleOptions: false, negativeMarking: { enabled: false, deduction: 0 } };

// Who attempts which closed or open exam, and how.
const ATTEMPT_PLAN = {
  'Science Unit Test 1': {
    skip: ['Nisha Rao', 'Varun Iyer'],
    pendingReview: ['Kabir Singh', 'Tara Bhat', 'Simran Kaur'],
    manuallyMarked: ['Aisha Khan'],
    autoSubmitted: ['Dev Patel'],
  },
  'Mathematics Weekly Quiz': {
    only: ['Aisha Khan', 'Ira Menon', 'Dev Patel'],
    inProgress: ['Kabir Singh'],
  },
  'Computer Science Mid-term': { skip: ['Rohan Sharma', 'Pooja Nair'], pendingReview: ['Arnav Gupta'] },
  'English Vocabulary Quiz': { skip: ['Yash Agarwal', 'Om Kulkarni', 'Sia Malik'], pendingReview: ['Krisha Shah'] },
};

export function seedDatabase({ now = new Date() } = {}) {
  const random = createRandom(20261216);
  const passwordHash = hashPassword(DEMO_PASSWORD);
  const nowMs = now.getTime();
  const iso = (value) => new Date(value).toISOString();
  const at = ({ days = 0, hour = 9, minute = 0, minutesAgo }) => {
    if (minutesAgo !== undefined) return new Date(nowMs - minutesAgo * 60_000);
    const date = addDays(now, days);
    date.setHours(hour, minute, 0, 0);
    return date;
  };

  // ---------- users and classes ----------
  const users = STAFF.map((person, index) => ({
    id: index + 1,
    name: person.name,
    email: person.email,
    role: person.role,
    active: true,
    classId: null,
    passwordHash,
    createdAt: iso(at({ days: -200 + index })),
  }));
  const userByEmail = (email) => users.find((user) => user.email === email);
  const emailOf = (name) => `${name.split(' ')[0].toLowerCase()}@quizarena.test`;

  const classes = CLASSES.map((entry, index) => ({
    id: index + 1,
    name: entry.name,
    teacherIds: entry.teachers.map((email) => userByEmail(email).id),
    createdAt: iso(at({ days: -180 + index })),
  }));
  const classByName = (name) => classes.find((entry) => entry.name === name);

  const addStudent = (name, classId, active = true) =>
    users.push({
      id: users.length + 1,
      name,
      email: emailOf(name),
      role: 'student',
      active,
      classId,
      passwordHash,
      createdAt: iso(at({ days: -170 + users.length })),
    });
  CLASSES.forEach((entry, index) => entry.students.forEach((name) => addStudent(name, classes[index].id)));
  UNASSIGNED_STUDENTS.forEach((entry) => addStudent(entry.name, null, entry.active));
  const studentByName = (name) => users.find((user) => user.name === name);

  // ---------- questions ----------
  const authors = { 1: 'meera@quizarena.test', 2: 'meera@quizarena.test', 3: 'arjun@quizarena.test', 4: 'kavita@quizarena.test' };
  const questions = [];
  const questionByKey = new Map();
  const nearMisses = new Map();

  for (const subject of SUBJECTS) {
    for (const topic of subject.topics) {
      QUESTION_BANK[subject.name][topic].forEach((entry, index) => {
        const key = `${subject.code}.${TOPIC_CODES[topic]}.${index + 1}`;
        const created = iso(at({ days: -90 + questions.length, hour: 16 }));
        const question = {
          id: questions.length + 1,
          subjectId: subject.id,
          topic,
          difficulty: entry.difficulty,
          type: entry.type,
          text: entry.text,
          marks: MARKS_BY_DIFFICULTY[entry.difficulty],
        };
        if (entry.type === 'single' || entry.type === 'multiple') {
          // Shuffled once, so the correct answer is not always the first option (or always "o1").
          question.options = random.shuffle(entry.options).map(([text, correct], i) => ({ id: `o${i + 1}`, text, isCorrect: correct === true }));
        } else if (entry.type === 'truefalse') {
          question.correctAnswer = entry.answer;
        } else {
          question.acceptedAnswers = entry.accepted;
          question.caseSensitive = entry.caseSensitive;
          nearMisses.set(question.id, entry.nearMisses);
        }
        Object.assign(question, {
          status: ARCHIVED_QUESTIONS.includes(key) ? 'archived' : 'active',
          createdBy: userByEmail(authors[subject.id]).id,
          createdAt: created,
          updatedAt: created,
        });
        questions.push(question);
        questionByKey.set(key, question);
      });
    }
  }

  // ---------- exams ----------
  const subjectName = (id) => SUBJECTS.find((subject) => subject.id === id).name;
  const exams = EXAMS.map((plan, index) => {
    const items = plan.questions.map((key) => {
      const question = questionByKey.get(key);
      if (!question) throw new Error(`Unknown question key ${key}`);
      return { questionId: question.id, marks: question.marks };
    });
    const settings = {
      shuffleQuestions: plan.settings?.shuffleQuestions === true,
      shuffleOptions: plan.settings?.shuffleOptions === true,
      negativeMarking: plan.settings?.negativeMarking ?? { ...DEFAULT_SETTINGS.negativeMarking },
    };
    const opensAt = plan.opens ? iso(at(plan.opens)) : null;
    const created = iso(Math.min(nowMs - 3_600_000, (opensAt ? Date.parse(opensAt) : nowMs) - 3 * 86_400_000));
    return {
      id: index + 1,
      title: plan.title,
      instructions: plan.instructions,
      durationMinutes: plan.durationMinutes,
      passPercentage: plan.passPercentage,
      opensAt,
      closesAt: plan.closes ? iso(at(plan.closes)) : null,
      classIds: plan.classes.map((name) => classByName(name).id).sort((a, b) => a - b),
      questions: items,
      settings,
      status: plan.status,
      snapshot:
        plan.status === 'published'
          ? items.map((item) => {
              const question = questions.find((entry) => entry.id === item.questionId);
              return { questionId: item.questionId, marks: item.marks, question: freezeQuestion(question, subjectName(question.subjectId)) };
            })
          : null,
      createdBy: userByEmail(plan.teacher).id,
      createdAt: created,
      updatedAt: created,
      publishedAt: plan.status === 'published' ? iso(Date.parse(created) + 3_600_000) : null,
    };
  });

  // ---------- attempts ----------
  const attempts = [];
  const ability = new Map(users.filter((user) => user.role === 'student').map((user) => [user.id, 0.45 + random.next() * 0.47]));
  ability.set(studentByName('Rohan Sharma').id, 0.82);

  function makeAnswer(question, skill, { allowPending, forcePending }) {
    if (!forcePending && random.chance(0.05)) return null;
    const right = !forcePending && random.chance(skill);
    if (question.type === 'single') {
      const pickFrom = right ? question.options.filter((o) => o.isCorrect) : question.options.filter((o) => !o.isCorrect);
      return { optionIds: [random.pick(pickFrom).id] };
    }
    if (question.type === 'multiple') {
      const correct = question.options.filter((o) => o.isCorrect).map((o) => o.id);
      if (right) return { optionIds: random.shuffle(correct) };
      const wrongOne = random.pick(question.options.filter((o) => !o.isCorrect)).id;
      return { optionIds: correct.length > 1 && random.chance(0.5) ? correct.slice(0, -1) : [...correct, wrongOne] };
    }
    if (question.type === 'truefalse') return { value: right ? question.correctAnswer : !question.correctAnswer };
    if (right) {
      const accepted = question.acceptedAnswers[0];
      return { text: !question.caseSensitive && random.chance(0.3) ? accepted.toUpperCase() : accepted };
    }
    return allowPending || forcePending ? { text: random.pick(nearMisses.get(question.id)) } : null;
  }

  function addAttempt(exam, student, { mode = 'submitted', allowPending = false, startMs }) {
    const skill = ability.get(student.id);
    const ids = exam.snapshot.map((item) => item.questionId);
    const optionOrder = {};
    for (const item of exam.snapshot) {
      if (item.question.options) {
        const optionIds = item.question.options.map((option) => option.id);
        optionOrder[item.questionId] = exam.settings.shuffleOptions ? random.shuffle(optionIds) : optionIds;
      }
    }
    const expiresMs = Math.min(startMs + exam.durationMinutes * 60_000, Date.parse(exam.closesAt));
    const endMs =
      mode === 'auto'
        ? expiresMs
        : mode === 'in-progress'
          ? nowMs
          : startMs + exam.durationMinutes * 60_000 * (0.35 + random.next() * 0.6);
    const order = exam.settings.shuffleQuestions ? random.shuffle(ids) : ids;
    const textIds = exam.snapshot.filter((item) => item.question.type === 'text').map((item) => item.questionId);
    const forcedPending = allowPending ? textIds[0] : null;
    const answered = mode === 'in-progress' ? order.slice(0, 4) : order;

    const answers = {};
    answered.forEach((questionId, index) => {
      const { question } = exam.snapshot.find((item) => item.questionId === questionId);
      const answer = makeAnswer(question, skill, { allowPending, forcePending: questionId === forcedPending });
      if (!answer) return;
      const savedMs = startMs + ((endMs - startMs) * (index + 1)) / (answered.length + 1);
      answers[questionId] = { ...answer, ...(random.chance(0.1) ? { markedForReview: true } : {}), savedAt: iso(savedMs) };
    });

    const attempt = {
      id: attempts.length + 1,
      examId: exam.id,
      studentId: student.id,
      status: 'in-progress',
      startedAt: iso(startMs),
      expiresAt: iso(expiresMs),
      submittedAt: null,
      questionOrder: order,
      optionOrder,
      answers,
      focusLossCount: random.weighted([[0, 60], [1, 25], [2, 10], [4, 5]]),
      lastSavedAt: Object.keys(answers).length ? iso(Math.max(...Object.values(answers).map((answer) => Date.parse(answer.savedAt)))) : null,
      timeTakenSeconds: null,
      result: null,
    };
    if (mode === 'auto') finalizeAttempt(attempt, exam, expiresMs + 60_000);
    else if (mode === 'submitted') finalizeAttempt(attempt, exam, endMs);
    attempts.push(attempt);
    return attempt;
  }

  for (const exam of exams.filter((item) => item.status === 'published')) {
    const plan = ATTEMPT_PLAN[exam.title];
    if (!plan) continue;
    const roster = users.filter((user) => user.role === 'student' && exam.classIds.includes(user.classId));
    const opensMs = Date.parse(exam.opensAt);
    const latestStart = Math.min(Date.parse(exam.closesAt), nowMs) - exam.durationMinutes * 60_000;

    for (const student of roster) {
      if (plan.skip?.includes(student.name)) continue;
      if (plan.inProgress?.includes(student.name)) {
        addAttempt(exam, student, { mode: 'in-progress', startMs: nowMs - 5 * 60_000 });
        continue;
      }
      if (plan.only && !plan.only.includes(student.name)) continue;

      const startMs = opensMs + random.next() * Math.max(0, latestStart - opensMs);
      const attempt = addAttempt(exam, student, {
        mode: plan.autoSubmitted?.includes(student.name) ? 'auto' : 'submitted',
        allowPending: Boolean(plan.pendingReview?.includes(student.name) || plan.manuallyMarked?.includes(student.name)),
        startMs,
      });

      // A teacher already reviewed this student's typed answer and gave full marks.
      if (plan.manuallyMarked?.includes(student.name)) {
        for (const [questionId, entry] of Object.entries(attempt.result.breakdown)) {
          if (entry.outcome !== 'pending-review') continue;
          const item = exam.snapshot.find((snapshotItem) => String(snapshotItem.questionId) === questionId);
          attempt.result.breakdown[questionId] = {
            outcome: 'manually-marked',
            marksAwarded: item.marks,
            manual: true,
            autoOutcome: 'pending-review',
            markedBy: exam.createdBy,
            markedAt: iso(Date.parse(exam.closesAt) + 86_400_000),
          };
        }
        attempt.result = computeResult(exam, attempt);
      }
    }
  }

  // ---------- write ----------
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const data = {
    subjects: SUBJECTS.map(({ id, name, topics }) => ({ id, name, topics })),
    users,
    classes,
    questions,
    exams,
    attempts,
    _sequences: {},
  };
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
  return { users: users.length, classes: classes.length, questions: questions.length, exams: exams.length, attempts: attempts.length };
}
