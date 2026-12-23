import { isDateString, isRecord } from './api-validation';

export interface AttemptQuestionOption {
  readonly id: string;
  readonly text: string;
}

interface AttemptQuestionBase {
  readonly id: number;
  readonly number: number;
  readonly text: string;
  readonly marks: number;
}

interface SingleChoiceQuestion extends AttemptQuestionBase {
  readonly type: 'single';
  readonly options: readonly AttemptQuestionOption[];
}

interface MultipleChoiceQuestion extends AttemptQuestionBase {
  readonly type: 'multiple';
  readonly options: readonly AttemptQuestionOption[];
}

interface TrueFalseQuestion extends AttemptQuestionBase {
  readonly type: 'truefalse';
}

export interface ShortTextQuestion extends AttemptQuestionBase {
  readonly type: 'text';
}

export type AttemptQuestion =
  | SingleChoiceQuestion
  | MultipleChoiceQuestion
  | TrueFalseQuestion
  | ShortTextQuestion;

interface AttemptAnswerFields {
  optionIds?: readonly string[];
  value?: boolean | null;
  text?: string;
  markedForReview?: boolean;
  savedAt?: string;
}

export type AttemptAnswer = Readonly<AttemptAnswerFields>;

export type AttemptAnswerValue =
  | { readonly optionIds: readonly string[] }
  | { readonly value: boolean | null }
  | { readonly text: string };

export type AttemptAnswerUpdate =
  | (AttemptAnswerValue & { readonly markedForReview?: boolean })
  | { readonly markedForReview: boolean };

export function parseAttemptAnswer(value: unknown, question: AttemptQuestion): AttemptAnswer | null {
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
