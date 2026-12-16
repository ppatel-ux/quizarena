// Starting and finishing attempts. The server clock is the only clock that counts.
import { finalizeAttempt, isPastGrace } from './marking.js';

const shuffle = (list) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

export function createAttemptService(db) {
  const exams = db.collection('exams');
  const attempts = db.collection('attempts');

  /** Finishes an attempt whose time (plus grace period) is over. Returns true when it changed. */
  function refresh(attempt, exam = exams.get(attempt.examId)) {
    if (attempt.status !== 'in-progress' || !isPastGrace(attempt)) return false;
    finalizeAttempt(attempt, exam);
    db.save();
    return true;
  }

  /** Runs every few seconds so results appear even if the student never comes back. */
  function sweep() {
    let changed = 0;
    for (const attempt of attempts.filter((item) => item.status === 'in-progress' && isPastGrace(item))) {
      finalizeAttempt(attempt, exams.get(attempt.examId));
      changed += 1;
    }
    if (changed) db.save();
    return changed;
  }

  /** An attempt ends after the exam duration or when the exam closes, whichever comes first. */
  function start(exam, student) {
    const now = Date.now();
    const expiresMs = Math.min(now + exam.durationMinutes * 60_000, Date.parse(exam.closesAt));
    const ids = exam.snapshot.map((item) => item.questionId);
    const optionOrder = {};
    for (const item of exam.snapshot) {
      if (item.question.options) {
        const optionIds = item.question.options.map((option) => option.id);
        optionOrder[item.questionId] = exam.settings.shuffleOptions ? shuffle(optionIds) : optionIds;
      }
    }
    return attempts.insert({
      examId: exam.id,
      studentId: student.id,
      status: 'in-progress',
      startedAt: new Date(now).toISOString(),
      expiresAt: new Date(expiresMs).toISOString(),
      submittedAt: null,
      questionOrder: exam.settings.shuffleQuestions ? shuffle(ids) : ids,
      optionOrder,
      answers: {},
      focusLossCount: 0,
      lastSavedAt: null,
      timeTakenSeconds: null,
      result: null,
    });
  }

  return { refresh, sweep, start };
}
