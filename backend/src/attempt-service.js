// Starting attempts. The server clock is the only clock that counts.

const shuffle = (list) => {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

export function createAttemptService(db) {
  const attempts = db.collection('attempts');

  /** Answer editing ends after the exam duration or when the exam closes, whichever comes first. */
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

  return { start };
}
