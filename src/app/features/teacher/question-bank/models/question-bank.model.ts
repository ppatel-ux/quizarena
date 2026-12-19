import { PaginationMeta } from '../../models/pagination.model';

export type QuestionType = 'single' | 'multiple' | 'truefalse' | 'text';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard';
type QuestionStatus = 'active' | 'archived';
export type QuestionListStatus = QuestionStatus | 'all';
export type QuestionSortField = 'createdAt' | 'updatedAt' | 'difficulty' | 'marks' | 'topic';
export type SortOrder = 'asc' | 'desc';

export interface QuestionSubject {
  readonly id: number;
  readonly name: string;
  readonly topics: readonly string[];
}

export interface QuestionOption {
  readonly id: string;
  readonly text: string;
  readonly isCorrect: boolean;
}

interface QuestionUsage {
  readonly draftExams: number;
  readonly publishedExams: number;
}

interface QuestionCreator {
  readonly id: number;
  readonly name: string;
}

interface QuestionBase {
  readonly id: number;
  readonly subjectId: number;
  readonly subject: string;
  readonly topic: string;
  readonly difficulty: QuestionDifficulty;
  readonly text: string;
  readonly marks: number;
  readonly status: QuestionStatus;
  readonly createdBy: QuestionCreator | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly usage: QuestionUsage;
}

interface SingleChoiceQuestion extends QuestionBase {
  readonly type: 'single';
  readonly options: readonly QuestionOption[];
}

interface MultipleChoiceQuestion extends QuestionBase {
  readonly type: 'multiple';
  readonly options: readonly QuestionOption[];
}

interface TrueFalseQuestion extends QuestionBase {
  readonly type: 'truefalse';
  readonly correctAnswer: boolean;
}

interface ShortTextQuestion extends QuestionBase {
  readonly type: 'text';
  readonly acceptedAnswers: readonly string[];
  readonly caseSensitive: boolean;
}

export type TeacherQuestion =
  | SingleChoiceQuestion
  | MultipleChoiceQuestion
  | TrueFalseQuestion
  | ShortTextQuestion;

export interface QuestionListQuery {
  readonly page: number;
  readonly limit: number;
  readonly q: string;
  readonly subjectId: number | null;
  readonly topic: string;
  readonly difficulty: QuestionDifficulty | null;
  readonly type: QuestionType | null;
  readonly status: QuestionListStatus;
  readonly sort: QuestionSortField;
  readonly order: SortOrder;
}

interface QuestionMutationBase {
  readonly subjectId: number;
  readonly topic: string;
  readonly difficulty: QuestionDifficulty;
  readonly text: string;
  readonly marks: number;
}

interface SingleQuestionMutation extends QuestionMutationBase {
  readonly type: 'single';
  readonly options: readonly {
    readonly id?: string;
    readonly text: string;
    readonly isCorrect: boolean;
  }[];
}

interface MultipleQuestionMutation extends QuestionMutationBase {
  readonly type: 'multiple';
  readonly options: readonly {
    readonly id?: string;
    readonly text: string;
    readonly isCorrect: boolean;
  }[];
}

interface TrueFalseQuestionMutation extends QuestionMutationBase {
  readonly type: 'truefalse';
  readonly correctAnswer: boolean;
}

interface ShortTextQuestionMutation extends QuestionMutationBase {
  readonly type: 'text';
  readonly acceptedAnswers: readonly string[];
  readonly caseSensitive: boolean;
}

export type QuestionMutation =
  | SingleQuestionMutation
  | MultipleQuestionMutation
  | TrueFalseQuestionMutation
  | ShortTextQuestionMutation;

export interface QuestionListResponse {
  readonly data: readonly TeacherQuestion[];
  readonly meta: PaginationMeta;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function parseQuestionBase(value: Record<string, unknown>): QuestionBase | null {
  const { id, subjectId, subject, topic, difficulty, text, marks, status, createdBy, createdAt, updatedAt, usage } =
    value;

  if (
    !isPositiveInteger(id) ||
    !isPositiveInteger(subjectId) ||
    typeof subject !== 'string' ||
    typeof topic !== 'string' ||
    (difficulty !== 'easy' && difficulty !== 'medium' && difficulty !== 'hard') ||
    typeof text !== 'string' ||
    !isPositiveInteger(marks) ||
    (status !== 'active' && status !== 'archived') ||
    !isDateString(createdAt) ||
    !isDateString(updatedAt) ||
    !isRecord(usage) ||
    !isNonNegativeInteger(usage['draftExams']) ||
    !isNonNegativeInteger(usage['publishedExams']) ||
    (createdBy !== null &&
      (!isRecord(createdBy) ||
        !isPositiveInteger(createdBy['id']) ||
        typeof createdBy['name'] !== 'string'))
  ) {
    return null;
  }

  return {
    id,
    subjectId,
    subject,
    topic,
    difficulty,
    text,
    marks,
    status,
    createdBy:
      createdBy === null
        ? null
        : { id: createdBy['id'] as number, name: createdBy['name'] as string },
    createdAt,
    updatedAt,
    usage: {
      draftExams: usage['draftExams'],
      publishedExams: usage['publishedExams'],
    },
  };
}

export function parseTeacherQuestion(value: unknown): TeacherQuestion | null {
  if (!isRecord(value)) {
    return null;
  }
  const base = parseQuestionBase(value);
  if (!base) {
    return null;
  }

  switch (value['type']) {
    case 'single':
    case 'multiple': {
      const rawOptions = value['options'];
      if (!Array.isArray(rawOptions) || rawOptions.length < 2 || rawOptions.length > 6) {
        return null;
      }
      const options: QuestionOption[] = [];
      const ids = new Set<string>();
      for (const rawOption of rawOptions) {
        if (
          !isRecord(rawOption) ||
          typeof rawOption['id'] !== 'string' ||
          typeof rawOption['text'] !== 'string' ||
          typeof rawOption['isCorrect'] !== 'boolean' ||
          ids.has(rawOption['id'])
        ) {
          return null;
        }
        ids.add(rawOption['id']);
        options.push({
          id: rawOption['id'],
          text: rawOption['text'],
          isCorrect: rawOption['isCorrect'],
        });
      }
      return value['type'] === 'single'
        ? { ...base, type: 'single', options }
        : { ...base, type: 'multiple', options };
    }
    case 'truefalse':
      return typeof value['correctAnswer'] === 'boolean'
        ? { ...base, type: 'truefalse', correctAnswer: value['correctAnswer'] }
        : null;
    case 'text': {
      const answers = value['acceptedAnswers'];
      if (
        !Array.isArray(answers) ||
        answers.length < 1 ||
        answers.length > 10 ||
        !answers.every((answer) => typeof answer === 'string') ||
        typeof value['caseSensitive'] !== 'boolean'
      ) {
        return null;
      }
      return {
        ...base,
        type: 'text',
        acceptedAnswers: answers,
        caseSensitive: value['caseSensitive'],
      };
    }
    default:
      return null;
  }
}

export function parseQuestionListResponse(value: unknown): QuestionListResponse | null {
  if (!isRecord(value) || !Array.isArray(value['data']) || !isRecord(value['meta'])) {
    return null;
  }
  const { page, limit, total, totalPages } = value['meta'];
  if (
    !isPositiveInteger(page) ||
    !isPositiveInteger(limit) ||
    !isNonNegativeInteger(total) ||
    !isPositiveInteger(totalPages)
  ) {
    return null;
  }
  const data = value['data'].map(parseTeacherQuestion);
  if (data.some((question) => question === null)) {
    return null;
  }
  return {
    data: data as TeacherQuestion[],
    meta: { page, limit, total, totalPages },
  };
}

export function parseQuestionSubjects(value: unknown): readonly QuestionSubject[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const subjects: QuestionSubject[] = [];
  const ids = new Set<number>();
  for (const subject of value) {
    if (
      !isRecord(subject) ||
      !isPositiveInteger(subject['id']) ||
      typeof subject['name'] !== 'string' ||
      !Array.isArray(subject['topics']) ||
      !subject['topics'].every((topic) => typeof topic === 'string') ||
      ids.has(subject['id'])
    ) {
      return null;
    }
    ids.add(subject['id']);
    subjects.push({
      id: subject['id'],
      name: subject['name'],
      topics: subject['topics'],
    });
  }
  return subjects;
}

