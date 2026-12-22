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

export interface SingleChoiceQuestion extends AttemptQuestionBase {
  readonly type: 'single';
  readonly options: readonly AttemptQuestionOption[];
}

export interface MultipleChoiceQuestion extends AttemptQuestionBase {
  readonly type: 'multiple';
  readonly options: readonly AttemptQuestionOption[];
}

export interface TrueFalseQuestion extends AttemptQuestionBase {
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

export interface AttemptAnswerFields {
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
