import { isRecord, isPositiveInteger, isDateString } from './api-validation';
import type { ResultSummary } from './result.model';
import type {
  AttemptAnswer,
  AttemptAnswerFields,
  AttemptAnswerUpdate,
  AttemptQuestion,
  AttemptQuestionOption,
} from './question.models';

export interface NegativeMarkingSettings {
  readonly enabled: boolean;
  readonly deduction: number;
}

export interface AttemptExamSummary {
  readonly id: number;
  readonly title: string;
  readonly instructions: string;
  readonly durationMinutes: number;
  readonly passPercentage: number;
  readonly totalMarks: number;
  readonly questionCount: number;
  readonly negativeMarking: NegativeMarkingSettings;
}

export type AttemptStatus = 'in-progress' | 'submitted';

export interface AttemptSummary {
  readonly id: number;
  readonly status: AttemptStatus;
  readonly startedAt: string;
  readonly expiresAt: string;
  readonly submittedAt: string | null;
  readonly result: ResultSummary | null;
}

interface AttemptResponseBase extends Pick<AttemptSummary, 'id' | 'startedAt' | 'expiresAt' | 'submittedAt'> {
  readonly examId: number;
  readonly serverTime: string;
  readonly remainingSeconds: number;
  readonly exam: AttemptExamSummary;
  readonly lastSavedAt: string | null;
}

export interface InProgressAttemptResponse extends AttemptResponseBase {
  readonly status: 'in-progress';
  readonly questions: readonly AttemptQuestion[];
  readonly answers: Readonly<Record<string, AttemptAnswer>>;
}

export interface FinishedAttemptResponse extends AttemptResponseBase {
  readonly status: 'submitted';
  readonly remainingSeconds: 0;
  readonly resultAvailable: true;
}

export type StudentAttemptResponse = InProgressAttemptResponse | FinishedAttemptResponse;

export interface AttemptQuestionProgress {
  readonly questionId: number;
  readonly questionNumber: number;
  readonly isAnswered: boolean;
  readonly isMarkedForReview: boolean;
  readonly isCurrent: boolean;
}

export interface AttemptSubmissionResponse extends AttemptSummary {
  readonly status: 'submitted';
  readonly submittedAt: string;
}

export interface AttemptSubmissionRequest {
  readonly answers: Readonly<Record<string, AttemptAnswerUpdate | null>>;
}

export type AttemptLifecycleStatus = 'idle' | AttemptStatus;
export type AttemptLifecycleEvent = 'expired' | 'submitted';
export type AttemptSubmissionStatus = 'idle' | 'confirming' | 'submitting' | 'failed' | 'submitted';
export type TimerUrgency = 'normal' | 'warning' | 'critical' | 'expired';

export interface AttemptRoute {
  readonly examId: number | null;
  readonly attemptId: number | null;
  readonly key: string;
}

export interface AttemptInitializationRequest extends AttemptRoute {
  readonly navigationResponse: unknown;
}

export interface NavigationAttemptContext {
  readonly response: unknown;
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function parseExamSummary(value: unknown): AttemptExamSummary | null {
  if (!isRecord(value) || !isRecord(value['negativeMarking'])) {
    return null;
  }

  const negativeMarking = value['negativeMarking'];
  const id = value['id'];
  const durationMinutes = value['durationMinutes'];
  const passPercentage = value['passPercentage'];
  const totalMarks = value['totalMarks'];
  const questionCount = value['questionCount'];
  const deduction = negativeMarking['deduction'];
  const title = value['title'];
  const instructions = value['instructions'];
  const negativeMarkingEnabled = negativeMarking['enabled'];

  if (
    !isPositiveInteger(id) ||
    typeof title !== 'string' ||
    typeof instructions !== 'string' ||
    !isPositiveInteger(durationMinutes) ||
    !isNonNegativeNumber(passPercentage) ||
    !isNonNegativeNumber(totalMarks) ||
    typeof questionCount !== 'number' ||
    !Number.isInteger(questionCount) ||
    questionCount < 0 ||
    typeof negativeMarkingEnabled !== 'boolean' ||
    !isNonNegativeNumber(deduction)
  ) {
    return null;
  }

  return {
    id,
    title,
    instructions,
    durationMinutes,
    passPercentage,
    totalMarks,
    questionCount,
    negativeMarking: {
      enabled: negativeMarkingEnabled,
      deduction,
    },
  };
}

function parseQuestion(value: unknown): AttemptQuestion | null {
  if (!isRecord(value)) {
    return null;
  }

  const id = value['id'];
  const number = value['number'];
  const type = value['type'];
  const marks = value['marks'];
  const text = value['text'];

  if (
    !isPositiveInteger(id) ||
    !isPositiveInteger(number) ||
    (type !== 'single' && type !== 'multiple' && type !== 'truefalse' && type !== 'text') ||
    typeof text !== 'string' ||
    !isNonNegativeNumber(marks)
  ) {
    return null;
  }

  let options: AttemptQuestionOption[] | undefined;
  const rawOptions = value['options'];
  if (rawOptions !== undefined) {
    if (!Array.isArray(rawOptions)) {
      return null;
    }

    options = [];
    const optionIds = new Set<string>();
    const optionValues: readonly unknown[] = rawOptions;

    for (const rawOption of optionValues) {
      if (!isRecord(rawOption)) {
        return null;
      }

      const optionId = rawOption['id'];
      const optionText = rawOption['text'];
      if (
        typeof optionId !== 'string' ||
        typeof optionText !== 'string' ||
        optionIds.has(optionId)
      ) {
        return null;
      }

      optionIds.add(optionId);
      options.push({ id: optionId, text: optionText });
    }
  }

  const questionBase = {
    id,
    number,
    text,
    marks,
  };

  switch (type) {
    case 'single':
      if (!options || options.length === 0) {
        return null;
      }
      return { ...questionBase, type: 'single', options };
    case 'multiple':
      if (!options || options.length === 0) {
        return null;
      }
      return { ...questionBase, type: 'multiple', options };
    case 'truefalse':
      return { ...questionBase, type };
    case 'text':
      return { ...questionBase, type };
  }

  return null;
}

function parseAnswer(value: unknown, question: AttemptQuestion): AttemptAnswer | null {
  if (!isRecord(value)) {
    return null;
  }

  const answer: AttemptAnswerFields = {};

  const markedForReview = value['markedForReview'];
  if (markedForReview !== undefined) {
    if (typeof markedForReview !== 'boolean') {
      return null;
    }
    answer.markedForReview = markedForReview;
  }

  const savedAt = value['savedAt'];
  if (savedAt !== undefined) {
    if (!isDateString(savedAt)) {
      return null;
    }
    answer.savedAt = savedAt;
  }

  switch (question.type) {
    case 'single':
    case 'multiple': {
      if (value['value'] !== undefined || value['text'] !== undefined) {
        return null;
      }

      const rawOptionIds = value['optionIds'];
      if (rawOptionIds !== undefined) {
        if (!Array.isArray(rawOptionIds)) {
          return null;
        }
        const optionIdValues: readonly unknown[] = rawOptionIds;
        const optionIds: string[] = [];

        for (const optionId of optionIdValues) {
          if (
            typeof optionId !== 'string' ||
            !(question.options ?? []).some((option) => option.id === optionId)
          ) {
            return null;
          }
          optionIds.push(optionId);
        }

        if (
          new Set(optionIds).size !== optionIds.length ||
          (question.type === 'single' && optionIds.length > 1)
        ) {
          return null;
        }
        answer.optionIds = optionIds;
      }
      break;
    }
    case 'truefalse': {
      if (value['optionIds'] !== undefined || value['text'] !== undefined) {
        return null;
      }
      const answerValue = value['value'];
      if (answerValue !== undefined) {
        if (answerValue !== null && typeof answerValue !== 'boolean') {
          return null;
        }
        answer.value = answerValue;
      }
      break;
    }
    case 'text': {
      if (value['optionIds'] !== undefined || value['value'] !== undefined) {
        return null;
      }
      const answerText = value['text'];
      if (answerText !== undefined) {
        if (typeof answerText !== 'string' || answerText.length > 500) {
          return null;
        }
        answer.text = answerText;
      }
      break;
    }
  }

  return answer;
}

function parseAnswers(
  value: unknown,
  questions: readonly AttemptQuestion[],
): Readonly<Record<string, AttemptAnswer>> | null {
  if (!isRecord(value)) {
    return null;
  }

  const questionsById = new Map(
    questions.map((question) => [String(question.id), question] as const),
  );
  const answers: Record<string, AttemptAnswer> = {};

  for (const [questionId, rawAnswer] of Object.entries(value)) {
    const question = questionsById.get(questionId);
    if (!question) {
      return null;
    }

    const answer = parseAnswer(rawAnswer, question);
    if (!answer) {
      return null;
    }
    answers[questionId] = answer;
  }

  return answers;
}

export function parseAttemptSubmissionResponse(
  value: unknown,
): AttemptSubmissionResponse | null {
  if (!isRecord(value)) {
    return null;
  }

  const { id, status, startedAt, expiresAt, submittedAt, result } = value;
  if (
    !isPositiveInteger(id) ||
    status !== 'submitted' ||
    !isDateString(startedAt) ||
    !isDateString(expiresAt) ||
    !isDateString(submittedAt)
  ) {
    return null;
  }

  if (result === null) {
    return { id, status, startedAt, expiresAt, submittedAt, result: null };
  }
  if (
    !isRecord(result) ||
    !isNonNegativeNumber(result['score']) ||
    !isNonNegativeNumber(result['totalMarks']) ||
    !isNonNegativeNumber(result['percentage']) ||
    typeof result['passed'] !== 'boolean' ||
    (result['status'] !== 'final' && result['status'] !== 'pending-review')
  ) {
    return null;
  }

  return {
    id,
    status,
    startedAt,
    expiresAt,
    submittedAt,
    result: {
      score: result['score'],
      totalMarks: result['totalMarks'],
      percentage: result['percentage'],
      passed: result['passed'],
      status: result['status'],
    },
  };
}

export function parseStudentAttemptResponse(value: unknown): StudentAttemptResponse | null {
  if (!isRecord(value)) {
    return null;
  }

  const id = value['id'];
  const examId = value['examId'];
  const exam = parseExamSummary(value['exam']);
  const submittedAt = value['submittedAt'];
  const lastSavedAt = value['lastSavedAt'];
  const remainingSeconds = value['remainingSeconds'];
  const startedAt = value['startedAt'];
  const expiresAt = value['expiresAt'];
  const serverTime = value['serverTime'];
  const status = value['status'];

  if (
    !isPositiveInteger(id) ||
    !isPositiveInteger(examId) ||
    !exam ||
    exam.id !== examId ||
    !isDateString(startedAt) ||
    !isDateString(expiresAt) ||
    (submittedAt !== null && !isDateString(submittedAt)) ||
    !isDateString(serverTime) ||
    !isNonNegativeNumber(remainingSeconds) ||
    (lastSavedAt !== null && !isDateString(lastSavedAt))
  ) {
    return null;
  }

  const base = {
    id,
    examId,
    startedAt,
    expiresAt,
    submittedAt,
    serverTime,
    remainingSeconds,
    exam,
    lastSavedAt,
  };

  if (status === 'in-progress') {
    if (!Array.isArray(value['questions'])) {
      return null;
    }

    const questions: AttemptQuestion[] = [];
    const questionIds = new Set<number>();
    for (const rawQuestion of value['questions']) {
      const question = parseQuestion(rawQuestion);
      if (!question || questionIds.has(question.id)) {
        return null;
      }
      questionIds.add(question.id);
      questions.push(question);
    }

    if (questions.length !== exam.questionCount) {
      return null;
    }

    const answers = parseAnswers(value['answers'], questions);
    if (!answers) {
      return null;
    }

    return {
      ...base,
      status: 'in-progress',
      questions,
      answers,
    };
  }

  if (
    status === 'submitted' &&
    remainingSeconds === 0 &&
    value['resultAvailable'] === true
  ) {
    return {
      ...base,
      status,
      remainingSeconds: 0,
      resultAvailable: true,
    };
  }

  return null;
}
