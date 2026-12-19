import {
  AttemptAnswer,
  AttemptAnswerUpdate,
  AttemptQuestion,
} from './exam-attempt.model';

export const ATTEMPT_RECOVERY_SCHEMA_VERSION = 1;

export interface AttemptRecoveryRecord {
  readonly schemaVersion: typeof ATTEMPT_RECOVERY_SCHEMA_VERSION;
  readonly userId: number;
  readonly attemptId: number;
  readonly revision: number;
  readonly stateRevision: number;
  readonly pendingAnswerChanges: Readonly<Record<string, AttemptAnswerUpdate | null>>;
  readonly pendingReviewChanges: Readonly<Record<string, boolean>>;
  readonly confirmedAnswers: Readonly<Record<string, AttemptAnswer | null>>;
  readonly updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function parseAnswer(value: unknown, question: AttemptQuestion): AttemptAnswer | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    Object.keys(value).some(
      (key) =>
        key !== 'optionIds' &&
        key !== 'value' &&
        key !== 'text' &&
        key !== 'markedForReview' &&
        key !== 'savedAt',
    )
  ) {
    return null;
  }

  const markedForReview = value['markedForReview'];
  const savedAt = value['savedAt'];
  if (
    (markedForReview !== undefined && typeof markedForReview !== 'boolean') ||
    (savedAt !== undefined &&
      (typeof savedAt !== 'string' || !Number.isFinite(Date.parse(savedAt))))
  ) {
    return null;
  }

  const answer: {
    optionIds?: readonly string[];
    value?: boolean | null;
    text?: string;
    markedForReview?: boolean;
    savedAt?: string;
  } = {};
  if (markedForReview !== undefined) {
    answer.markedForReview = markedForReview;
  }
  if (savedAt !== undefined) {
    answer.savedAt = savedAt;
  }

  switch (question.type) {
    case 'single':
    case 'multiple': {
      if (value['value'] !== undefined || value['text'] !== undefined) {
        return null;
      }
      const optionIds = value['optionIds'];
      if (optionIds !== undefined) {
        if (!Array.isArray(optionIds)) {
          return null;
        }
        const ids = optionIds as unknown[];
        if (
          ids.some(
            (id) =>
              typeof id !== 'string' ||
              !question.options.some((option) => option.id === id),
          ) ||
          new Set(ids).size !== ids.length ||
          (question.type === 'single' && ids.length > 1)
        ) {
          return null;
        }
        answer.optionIds = ids as string[];
      }
      break;
    }
    case 'truefalse': {
      if (value['optionIds'] !== undefined || value['text'] !== undefined) {
        return null;
      }
      const booleanValue = value['value'];
      if (
        booleanValue !== undefined &&
        booleanValue !== null &&
        typeof booleanValue !== 'boolean'
      ) {
        return null;
      }
      if (booleanValue !== undefined) {
        answer.value = booleanValue;
      }
      break;
    }
    case 'text': {
      if (value['optionIds'] !== undefined || value['value'] !== undefined) {
        return null;
      }
      const text = value['text'];
      if (text !== undefined && (typeof text !== 'string' || text.length > 500)) {
        return null;
      }
      if (text !== undefined) {
        answer.text = text;
      }
      break;
    }
  }

  return answer;
}

function parseAnswerUpdate(
  value: unknown,
  question: AttemptQuestion,
): AttemptAnswerUpdate | null {
  if (!isRecord(value)) {
    return null;
  }

  const review = value['markedForReview'];
  if (review !== undefined && typeof review !== 'boolean') {
    return null;
  }

  const keys = Object.keys(value);
  if (keys.some((key) => key !== 'markedForReview' && key !== 'optionIds' && key !== 'value' && key !== 'text')) {
    return null;
  }

  const hasOptionIds = value['optionIds'] !== undefined;
  const hasBooleanValue = value['value'] !== undefined;
  const hasText = value['text'] !== undefined;
  if (Number(hasOptionIds) + Number(hasBooleanValue) + Number(hasText) > 1) {
    return null;
  }

  if (hasOptionIds) {
    const parsed = parseAnswer({ optionIds: value['optionIds'] }, question);
    if (!parsed || !parsed.optionIds) {
      return null;
    }
    return review === undefined
      ? { optionIds: parsed.optionIds }
      : { optionIds: parsed.optionIds, markedForReview: review };
  }

  if (hasBooleanValue) {
    const parsed = parseAnswer({ value: value['value'] }, question);
    if (!parsed || parsed.value === undefined) {
      return null;
    }
    return review === undefined
      ? { value: parsed.value }
      : { value: parsed.value, markedForReview: review };
  }

  if (hasText) {
    const parsed = parseAnswer({ text: value['text'] }, question);
    if (!parsed || parsed.text === undefined) {
      return null;
    }
    return review === undefined
      ? { text: parsed.text }
      : { text: parsed.text, markedForReview: review };
  }

  return typeof review === 'boolean' ? { markedForReview: review } : null;
}

export function parseAttemptRecoveryRecord(
  value: unknown,
  userId: number,
  attemptId: number,
  questions: readonly AttemptQuestion[],
): AttemptRecoveryRecord | null {
  if (!isRecord(value)) {
    return null;
  }

  const pending = value['pendingAnswerChanges'];
  const reviews = value['pendingReviewChanges'];
  const baseline = value['confirmedAnswers'];
  const revision = value['revision'];
  const stateRevision = value['stateRevision'];
  const updatedAt = value['updatedAt'];
  const allowedFields = new Set([
    'schemaVersion',
    'userId',
    'attemptId',
    'revision',
    'stateRevision',
    'pendingAnswerChanges',
    'pendingReviewChanges',
    'confirmedAnswers',
    'updatedAt',
  ]);
  if (
    Object.keys(value).some((key) => !allowedFields.has(key)) ||
    value['schemaVersion'] !== ATTEMPT_RECOVERY_SCHEMA_VERSION ||
    value['userId'] !== userId ||
    value['attemptId'] !== attemptId ||
    !Number.isSafeInteger(revision) ||
    (revision as number) < 0 ||
    !Number.isSafeInteger(stateRevision) ||
    (stateRevision as number) < 0 ||
    typeof updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(updatedAt)) ||
    !isRecord(pending) ||
    !isRecord(reviews) ||
    !isRecord(baseline)
  ) {
    return null;
  }

  const questionsById = new Map(
    questions.map((question) => [String(question.id), question] as const),
  );
  const pendingAnswerChanges: Record<string, AttemptAnswerUpdate | null> = {};
  const pendingReviewChanges: Record<string, boolean> = {};
  const confirmedAnswers: Record<string, AttemptAnswer | null> = {};

  for (const [questionId, rawChange] of Object.entries(pending)) {
    const question = questionsById.get(questionId);
    if (!question) {
      return null;
    }
    if (rawChange === null) {
      pendingAnswerChanges[questionId] = null;
    } else {
      const change = parseAnswerUpdate(rawChange, question);
      if (!change) {
        return null;
      }
      pendingAnswerChanges[questionId] = change;
    }
  }

  for (const [questionId, rawReview] of Object.entries(reviews)) {
    if (!questionsById.has(questionId) || typeof rawReview !== 'boolean') {
      return null;
    }
    pendingReviewChanges[questionId] = rawReview;
  }

  for (const [questionId, rawAnswer] of Object.entries(baseline)) {
    const question = questionsById.get(questionId);
    if (!question) {
      return null;
    }
    if (rawAnswer === null) {
      confirmedAnswers[questionId] = null;
    } else {
      const answer = parseAnswer(rawAnswer, question);
      if (!answer) {
        return null;
      }
      confirmedAnswers[questionId] = answer;
    }
  }

  const relevantIds = new Set([
    ...Object.keys(pendingAnswerChanges),
    ...Object.keys(pendingReviewChanges),
  ]);
  if (
    relevantIds.size === 0 ||
    [...relevantIds].some((questionId) => !(questionId in confirmedAnswers))
  ) {
    return null;
  }

  return {
    schemaVersion: ATTEMPT_RECOVERY_SCHEMA_VERSION,
    userId,
    attemptId,
    revision: revision as number,
    stateRevision: stateRevision as number,
    pendingAnswerChanges,
    pendingReviewChanges,
    confirmedAnswers,
    updatedAt,
  };
}

export function isAttemptRecoveryRecord(value: unknown): value is AttemptRecoveryRecord {
  return (
    isRecord(value) &&
    value['schemaVersion'] === ATTEMPT_RECOVERY_SCHEMA_VERSION &&
    isPositiveInteger(value['userId']) &&
    isPositiveInteger(value['attemptId'])
  );
}
