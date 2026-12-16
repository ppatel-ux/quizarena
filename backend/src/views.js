// Shapes stored records into API responses. Students never receive correct answers
// before they submit, and password hashes never leave the server.
import { nowIso } from './core/time.js';
import { examState, isFinished } from './domain.js';
import { correctAnswerOf, round2 } from './marking.js';

export function createViews(db) {
  const users = db.collection('users');
  const classes = db.collection('classes');
  const questions = db.collection('questions');
  const exams = db.collection('exams');
  const attempts = db.collection('attempts');
  const subjects = db.value('subjects');

  const subjectName = (id) => subjects.find((subject) => subject.id === id)?.name ?? null;
  const personRef = (id) => {
    const user = users.get(id);
    return user ? { id: user.id, name: user.name } : null;
  };
  const classRef = (id) => {
    const found = classes.get(id);
    return found ? { id: found.id, name: found.name } : null;
  };
  const studentsOf = (classId) => users.filter((user) => user.role === 'student' && user.classId === classId);

  // ---------- users and classes ----------

  function userView(user) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      active: user.active,
      classId: user.classId ?? null,
      className: user.classId ? (classes.get(user.classId)?.name ?? null) : null,
      createdAt: user.createdAt,
    };
  }

  function classView(found) {
    return {
      id: found.id,
      name: found.name,
      teacherIds: found.teacherIds,
      teachers: found.teacherIds.map(personRef).filter(Boolean),
      studentCount: studentsOf(found.id).length,
      createdAt: found.createdAt,
    };
  }

  function classDetail(found) {
    return {
      ...classView(found),
      students: studentsOf(found.id)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((student) => ({ id: student.id, name: student.name, email: student.email, active: student.active })),
    };
  }

  // ---------- questions ----------

  function answerFields(question) {
    if (question.type === 'single' || question.type === 'multiple') {
      return { options: question.options.map(({ id, text, isCorrect }) => ({ id, text, isCorrect })) };
    }
    if (question.type === 'truefalse') return { correctAnswer: question.correctAnswer };
    return { acceptedAnswers: question.acceptedAnswers, caseSensitive: question.caseSensitive };
  }

  function questionUsage(questionId) {
    const usage = { draftExams: 0, publishedExams: 0 };
    for (const exam of exams.all()) {
      const items = exam.status === 'published' ? exam.snapshot : exam.questions;
      if (items.some((item) => item.questionId === questionId)) {
        usage[exam.status === 'published' ? 'publishedExams' : 'draftExams'] += 1;
      }
    }
    return usage;
  }

  function questionView(question, { withUsage = true } = {}) {
    const view = {
      id: question.id,
      subjectId: question.subjectId,
      subject: subjectName(question.subjectId),
      topic: question.topic,
      difficulty: question.difficulty,
      type: question.type,
      text: question.text,
      marks: question.marks,
      ...answerFields(question),
      status: question.status,
      createdBy: personRef(question.createdBy),
      createdAt: question.createdAt,
      updatedAt: question.updatedAt,
    };
    if (withUsage) view.usage = questionUsage(question.id);
    return view;
  }

  // ---------- exams ----------

  /** Published exams use the frozen snapshot; drafts read the live question bank. */
  function examItems(exam) {
    if (exam.status === 'published') {
      return exam.snapshot.map((item) => ({ questionId: item.questionId, marks: item.marks, question: item.question }));
    }
    return exam.questions.map((item) => {
      const question = questions.get(item.questionId);
      return { questionId: item.questionId, marks: item.marks, question: question ? questionView(question, { withUsage: false }) : null };
    });
  }

  function attemptCounts(examId) {
    const list = attempts.filter((attempt) => attempt.examId === examId);
    return {
      inProgress: list.filter((attempt) => attempt.status === 'in-progress').length,
      submitted: list.filter(isFinished).length,
    };
  }

  function examSummary(exam) {
    const items = examItems(exam);
    return {
      id: exam.id,
      title: exam.title,
      status: exam.status,
      state: examState(exam),
      opensAt: exam.opensAt,
      closesAt: exam.closesAt,
      durationMinutes: exam.durationMinutes,
      passPercentage: exam.passPercentage,
      classes: exam.classIds.map(classRef).filter(Boolean),
      questionCount: items.length,
      totalMarks: items.reduce((sum, item) => sum + item.marks, 0),
      attempts: attemptCounts(exam.id),
      createdBy: personRef(exam.createdBy),
      createdAt: exam.createdAt,
      updatedAt: exam.updatedAt,
      publishedAt: exam.publishedAt,
    };
  }

  function examDetail(exam) {
    return {
      ...examSummary(exam),
      instructions: exam.instructions,
      classIds: exam.classIds,
      settings: exam.settings,
      questions: examItems(exam),
    };
  }

  // ---------- student views ----------

  function attemptSummary(attempt) {
    if (!attempt) return null;
    return {
      id: attempt.id,
      status: attempt.status,
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      submittedAt: attempt.submittedAt,
      result: attempt.result
        ? {
            score: attempt.result.score,
            totalMarks: attempt.result.totalMarks,
            percentage: attempt.result.percentage,
            passed: attempt.result.passed,
            status: attempt.result.status,
          }
        : null,
    };
  }

  function studentExamView(exam, attempt) {
    return {
      id: exam.id,
      title: exam.title,
      instructions: exam.instructions,
      durationMinutes: exam.durationMinutes,
      passPercentage: exam.passPercentage,
      totalMarks: exam.snapshot.reduce((sum, item) => sum + item.marks, 0),
      questionCount: exam.snapshot.length,
      opensAt: exam.opensAt,
      closesAt: exam.closesAt,
      state: examState(exam),
      negativeMarking: exam.settings.negativeMarking,
      attempt: attemptSummary(attempt),
    };
  }

  const snapshotItem = (exam, questionId) => exam.snapshot.find((item) => item.questionId === questionId);

  function orderedOptions(attempt, question) {
    const order = attempt.optionOrder[question.id] ?? question.options.map((option) => option.id);
    return order.map((id) => question.options.find((option) => option.id === id));
  }

  function attemptView(attempt, exam) {
    const inProgress = attempt.status === 'in-progress';
    const view = {
      id: attempt.id,
      examId: exam.id,
      status: attempt.status,
      startedAt: attempt.startedAt,
      expiresAt: attempt.expiresAt,
      submittedAt: attempt.submittedAt,
      serverTime: nowIso(),
      remainingSeconds: inProgress ? Math.max(0, Math.ceil((Date.parse(attempt.expiresAt) - Date.now()) / 1000)) : 0,
      exam: {
        id: exam.id,
        title: exam.title,
        instructions: exam.instructions,
        durationMinutes: exam.durationMinutes,
        passPercentage: exam.passPercentage,
        totalMarks: exam.snapshot.reduce((sum, item) => sum + item.marks, 0),
        questionCount: exam.snapshot.length,
        negativeMarking: exam.settings.negativeMarking,
      },
      lastSavedAt: attempt.lastSavedAt,
    };
    if (!inProgress) return { ...view, resultAvailable: true };

    view.questions = attempt.questionOrder.map((questionId, index) => {
      const item = snapshotItem(exam, questionId);
      const { question } = item;
      return {
        id: questionId,
        number: index + 1,
        type: question.type,
        text: question.text,
        marks: item.marks,
        ...(question.options ? { options: orderedOptions(attempt, question).map(({ id, text }) => ({ id, text })) } : {}),
      };
    });
    view.answers = attempt.answers;
    return view;
  }

  function classAveragePercentage(examId) {
    const done = attempts.filter((attempt) => attempt.examId === examId && isFinished(attempt));
    if (!done.length) return null;
    return round2(done.reduce((sum, attempt) => sum + attempt.result.percentage, 0) / done.length);
  }

  function resultView(attempt, exam, { forTeacher = false } = {}) {
    const result = attempt.result;
    const view = {
      attemptId: attempt.id,
      examId: exam.id,
      examTitle: exam.title,
      status: attempt.status,
      resultStatus: result.status,
      startedAt: attempt.startedAt,
      submittedAt: attempt.submittedAt,
      timeTakenSeconds: attempt.timeTakenSeconds,
      score: result.score,
      totalMarks: result.totalMarks,
      percentage: result.percentage,
      passPercentage: exam.passPercentage,
      passed: result.passed,
      pendingReviewCount: result.pendingReviewCount,
      classAveragePercentage: classAveragePercentage(exam.id),
      negativeMarking: exam.settings.negativeMarking,
      questions: attempt.questionOrder.map((questionId, index) => {
        const item = snapshotItem(exam, questionId);
        const { question } = item;
        const entry = result.breakdown[questionId];
        const { savedAt, markedForReview, ...yourAnswer } = attempt.answers[questionId] ?? {};
        return {
          questionId,
          number: index + 1,
          type: question.type,
          text: question.text,
          subject: question.subject,
          topic: question.topic,
          difficulty: question.difficulty,
          marks: item.marks,
          ...(question.options ? { options: orderedOptions(attempt, question).map(({ id, text, isCorrect }) => ({ id, text, isCorrect })) } : {}),
          yourAnswer: Object.keys(yourAnswer).length ? yourAnswer : null,
          correctAnswer: correctAnswerOf(question),
          outcome: entry.outcome,
          marksAwarded: entry.marksAwarded,
          ...(entry.manual ? { markedBy: personRef(entry.markedBy), markedAt: entry.markedAt, autoOutcome: entry.autoOutcome } : {}),
        };
      }),
    };
    if (forTeacher) {
      const student = users.get(attempt.studentId);
      view.student = student ? { id: student.id, name: student.name, email: student.email, className: classRef(student.classId)?.name ?? null } : null;
      view.focusLossCount = attempt.focusLossCount;
    }
    return view;
  }

  return {
    personRef,
    classRef,
    userView,
    classView,
    classDetail,
    questionView,
    questionUsage,
    examItems,
    examSummary,
    examDetail,
    attemptSummary,
    studentExamView,
    attemptView,
    resultView,
  };
}
