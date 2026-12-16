// The frozen copy of a question that a published exam keeps. Later edits to the
// question bank never change an exam that students are taking or have taken.
export function freezeQuestion(question, subjectName) {
  const frozen = {
    id: question.id,
    subjectId: question.subjectId,
    subject: subjectName,
    topic: question.topic,
    difficulty: question.difficulty,
    type: question.type,
    text: question.text,
    marks: question.marks,
  };
  if (question.type === 'single' || question.type === 'multiple') {
    frozen.options = question.options.map(({ id, text, isCorrect }) => ({ id, text, isCorrect }));
  } else if (question.type === 'truefalse') {
    frozen.correctAnswer = question.correctAnswer;
  } else {
    frozen.acceptedAnswers = [...question.acceptedAnswers];
    frozen.caseSensitive = question.caseSensitive;
  }
  return frozen;
}
