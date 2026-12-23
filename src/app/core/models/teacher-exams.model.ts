import { isRecord, isPositiveInteger, isNonNegativeInteger, isDateString } from './api-validation';
import { PersonReference, parsePersonReference } from './person-reference.model';
import { PaginationMeta, parsePageMeta } from './pagination.model';
import type { SortOrder } from './pagination.model';
import type { FormArray, FormControl, FormGroup } from '@angular/forms';
import type { ClassSummary } from './class.model';
import type { QuestionDifficulty, QuestionType, QuestionStatus } from './question-bank.model';
import type { ExamAvailabilityState } from './assigned-exams.model';
import type { NegativeMarkingSettings } from './exam-attempt.model';

type TeacherExamStatus = 'draft' | 'published';
export type TeacherExamState = 'draft' | ExamAvailabilityState;
export type TeacherExamStatusFilter = TeacherExamStatus | 'all';
export type TeacherExamSortField = 'createdAt' | 'updatedAt' | 'opensAt' | 'closesAt' | 'title';
type TeacherExamClass = Pick<ClassSummary, 'id' | 'name'>;

export interface TeacherExamSummary {
  readonly id: number;
  readonly title: string;
  readonly status: TeacherExamStatus;
  readonly state: TeacherExamState;
  readonly opensAt: string | null;
  readonly closesAt: string | null;
  readonly durationMinutes: number | null;
  readonly passPercentage: number | null;
  readonly classes: readonly TeacherExamClass[];
  readonly questionCount: number;
  readonly totalMarks: number;
  readonly attempts: {
    readonly inProgress: number;
    readonly submitted: number;
  };
  readonly createdBy: PersonReference | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly publishedAt: string | null;
}

export interface TeacherExamListQuery {
  readonly page: number;
  readonly limit: number;
  readonly q: string;
  readonly status: TeacherExamStatusFilter;
  readonly state: TeacherExamState | null;
  readonly classId: number | null;
  readonly sort: TeacherExamSortField;
  readonly order: SortOrder;
}

export interface TeacherExamListResponse {
  readonly data: readonly TeacherExamSummary[];
  readonly meta: PaginationMeta;
}

export interface TeacherExamSettings {
  readonly shuffleQuestions: boolean;
  readonly shuffleOptions: boolean;
  readonly negativeMarking: NegativeMarkingSettings;
}

export interface ExamQuestionInfo {
  readonly id: number;
  readonly subjectId: number;
  readonly subject: string | null;
  readonly topic: string;
  readonly difficulty: QuestionDifficulty;
  readonly type: QuestionType;
  readonly text: string;
  readonly status: QuestionStatus | null;
}

interface TeacherExamQuestionItem {
  readonly questionId: number;
  readonly marks: number;
  readonly question: ExamQuestionInfo | null;
}

export interface TeacherExamDetail extends TeacherExamSummary {
  readonly instructions: string;
  readonly classIds: readonly number[];
  readonly settings: TeacherExamSettings;
  readonly questions: readonly TeacherExamQuestionItem[];
}

export interface ExamDraftRequest {
  readonly title: string;
  readonly instructions: string;
  readonly durationMinutes: number | null;
  readonly passPercentage: number | null;
  readonly opensAt: string | null;
  readonly closesAt: string | null;
  readonly classIds: readonly number[];
  readonly questions: readonly {
    readonly questionId: number;
    readonly marks: number;
  }[];
  readonly settings: TeacherExamSettings;
}

export interface PublishedExamRequest {
  readonly title: string;
  readonly instructions: string;
  readonly closesAt: string;
}

export type ExamSaveRequest = ExamDraftRequest | PublishedExamRequest;

export type ExamSaveStatus =
  | 'idle'
  | 'confirming'
  | 'saving'
  | 'publishing'
  | 'checking-save'
  | 'checking-publish'
  | 'retry-save'
  | 'retry-publish'
  | 'uncertain-save'
  | 'uncertain-publish'
  | 'conflict';

export interface SelectionControls {
  readonly questionId: FormControl<number>;
  readonly marks: FormControl<number | null>;
}

export interface NegativeMarkingControls {
  readonly enabled: FormControl<boolean>;
  readonly deduction: FormControl<number | null>;
}

export interface SettingsControls {
  readonly shuffleQuestions: FormControl<boolean>;
  readonly shuffleOptions: FormControl<boolean>;
  readonly negativeMarking: FormGroup<NegativeMarkingControls>;
}

export interface ExamBuilderControls {
  readonly title: FormControl<string>;
  readonly instructions: FormControl<string>;
  readonly durationMinutes: FormControl<number | null>;
  readonly passPercentage: FormControl<number | null>;
  readonly opensAt: FormControl<string>;
  readonly closesAt: FormControl<string>;
  readonly classIds: FormControl<number[]>;
  readonly settings: FormGroup<SettingsControls>;
  readonly questions: FormArray<SelectionGroup>;
}

export type SelectionGroup = FormGroup<SelectionControls>;
export type ExamBuilderForm = FormGroup<ExamBuilderControls>;

function nullableDate(value: unknown): value is string | null {
  return value === null || isDateString(value);
}

function nullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function parseExamSummary(value: unknown): TeacherExamSummary | null {
  // value is unknown because we want to validate the structure of the object before asserting its type
  if (!isRecord(value)) {
    return null;
  }
  const {
    id,
    title,
    status,
    state,
    opensAt,
    closesAt,
    durationMinutes,
    passPercentage,
    classes,
    questionCount,
    totalMarks,
    attempts,
    createdBy,
    createdAt,
    updatedAt,
    publishedAt,
  } = value;
  const parsedCreator = parsePersonReference(createdBy);

  if (
    !isPositiveInteger(id) ||
    typeof title !== 'string' ||
    (status !== 'draft' && status !== 'published') ||
    (state !== 'draft' && state !== 'upcoming' && state !== 'open' && state !== 'closed') ||
    !nullableDate(opensAt) ||
    !nullableDate(closesAt) ||
    !nullableNumber(durationMinutes) ||
    !nullableNumber(passPercentage) ||
    !Array.isArray(classes) ||
    !classes.every(
      (item) => isRecord(item) && isPositiveInteger(item['id']) && typeof item['name'] === 'string',
    ) ||
    !isNonNegativeInteger(questionCount) ||
    typeof totalMarks !== 'number' ||
    !Number.isFinite(totalMarks) ||
    !isRecord(attempts) ||
    !isNonNegativeInteger(attempts['inProgress']) ||
    !isNonNegativeInteger(attempts['submitted']) ||
    parsedCreator === undefined ||
    !isDateString(createdAt) ||
    !isDateString(updatedAt) ||
    !nullableDate(publishedAt)
  ) {
    return null;
  }

  return {
    id,
    title,
    status,
    state,
    opensAt,
    closesAt,
    durationMinutes,
    passPercentage,
    classes: classes.map((item) => ({ id: item['id'] as number, name: item['name'] as string })),
    questionCount,
    totalMarks,
    attempts: {
      inProgress: attempts['inProgress'],
      submitted: attempts['submitted'],
    },
    createdBy: parsedCreator,
    createdAt,
    updatedAt,
    publishedAt,
  };
}

function parseExamQuestionInfo(value: unknown, expectedId: number): ExamQuestionInfo | null {
  if (
    !isRecord(value) ||
    value['id'] !== expectedId ||
    !isPositiveInteger(value['subjectId']) ||
    (value['subject'] !== null && typeof value['subject'] !== 'string') ||
    typeof value['topic'] !== 'string' ||
    (value['difficulty'] !== 'easy' && value['difficulty'] !== 'medium' && value['difficulty'] !== 'hard') ||
    (value['type'] !== 'single' &&
      value['type'] !== 'multiple' &&
      value['type'] !== 'truefalse' &&
      value['type'] !== 'text') ||
    typeof value['text'] !== 'string' ||
    (value['status'] !== undefined &&
      value['status'] !== null &&
      value['status'] !== 'active' &&
      value['status'] !== 'archived')
  ) {
    return null;
  }
  return {
    id: expectedId,
    subjectId: value['subjectId'],
    subject: value['subject'],
    topic: value['topic'],
    difficulty: value['difficulty'],
    type: value['type'],
    text: value['text'],
    status:
      value['status'] === 'active' || value['status'] === 'archived'
        ? value['status']
        : null,
  };
}

function parseExamQuestionItems(value: unknown): readonly TeacherExamQuestionItem[] | null {
  if (!Array.isArray(value) || value.length > 100) {
    return null;
  }
  const seen = new Set<number>();
  const items: TeacherExamQuestionItem[] = [];
  for (const rawItem of value) {
    if (
      !isRecord(rawItem) ||
      !isPositiveInteger(rawItem['questionId']) ||
      !isPositiveInteger(rawItem['marks']) ||
      rawItem['marks'] > 20 ||
      seen.has(rawItem['questionId'])
    ) {
      return null;
    }
    seen.add(rawItem['questionId']);
    let question: ExamQuestionInfo | null = null;
    if (rawItem['question'] !== null) {
      question = parseExamQuestionInfo(rawItem['question'], rawItem['questionId']);
      if (!question) {
        return null;
      }
    }
    items.push({
      questionId: rawItem['questionId'],
      marks: rawItem['marks'],
      question,
    });
  }
  return items;
}

export function parseTeacherExamDetail(value: unknown): TeacherExamDetail | null {
  if (!isRecord(value)) {
    return null;
  }
  const summary = parseExamSummary(value);
  const settings = value['settings'];
  const questions = parseExamQuestionItems(value['questions']);
  const classIds = value['classIds'];
  if (
    !summary ||
    typeof value['instructions'] !== 'string' ||
    !Array.isArray(classIds) ||
    !classIds.every(isPositiveInteger) ||
    !isRecord(settings) ||
    typeof settings['shuffleQuestions'] !== 'boolean' ||
    typeof settings['shuffleOptions'] !== 'boolean' ||
    !isRecord(settings['negativeMarking']) ||
    typeof settings['negativeMarking']['enabled'] !== 'boolean' ||
    typeof settings['negativeMarking']['deduction'] !== 'number' ||
    !Number.isFinite(settings['negativeMarking']['deduction']) ||
    !questions
  ) {
    return null;
  }
  return {
    ...summary,
    instructions: value['instructions'],
    classIds,
    settings: {
      shuffleQuestions: settings['shuffleQuestions'],
      shuffleOptions: settings['shuffleOptions'],
      negativeMarking: {
        enabled: settings['negativeMarking']['enabled'],
        deduction: settings['negativeMarking']['deduction'],
      },
    },
    questions,
  };
}

export function parseTeacherExamList(value: unknown): TeacherExamListResponse | null {
  if (!isRecord(value) || !Array.isArray(value['data'])) {
    // The 'data' property must be an array
    return null;
  }
  const meta = parsePageMeta(value['meta']);
  if (!meta) {
    return null;
  }
  const data: TeacherExamSummary[] = [];
  for (const rawExam of value['data']) {
    const exam = parseExamSummary(rawExam);
    if (!exam) {
      return null;
    }
    data.push(exam);
  }
  return { data, meta };
}
