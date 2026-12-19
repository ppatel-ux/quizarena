import { PaginationMeta } from '../../models/pagination.model';

export type TeacherExamStatus = 'draft' | 'published';
export type TeacherExamState = 'draft' | 'upcoming' | 'open' | 'closed';
export type TeacherExamStatusFilter = TeacherExamStatus | 'all';
export type TeacherExamSortField = 'createdAt' | 'updatedAt' | 'opensAt' | 'closesAt' | 'title';
export type TeacherExamSortOrder = 'asc' | 'desc';

interface TeacherExamClass {
  readonly id: number;
  readonly name: string;
}

interface TeacherExamCreator {
  readonly id: number;
  readonly name: string;
}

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
  readonly createdBy: TeacherExamCreator | null;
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
  readonly order: TeacherExamSortOrder;
}

export interface TeacherExamListResponse {
  readonly data: readonly TeacherExamSummary[];
  readonly meta: PaginationMeta;
}

export interface TeacherExamSettings {
  readonly shuffleQuestions: boolean;
  readonly shuffleOptions: boolean;
  readonly negativeMarking: {
    readonly enabled: boolean;
    readonly deduction: number;
  };
}

export interface ExamQuestionInfo {
  readonly id: number;
  readonly subjectId: number;
  readonly subject: string | null;
  readonly topic: string;
  readonly difficulty: 'easy' | 'medium' | 'hard';
  readonly type: 'single' | 'multiple' | 'truefalse' | 'text';
  readonly text: string;
  readonly status: 'active' | 'archived' | null;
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

export interface ExamDraftMutation {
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

export interface PublishedExamMutation {
  readonly title: string;
  readonly instructions: string;
  readonly closesAt: string;
}

export type TeacherExamMutation = ExamDraftMutation | PublishedExamMutation;

export interface TeacherClass {
  readonly id: number;
  readonly name: string;
  readonly teacherIds: readonly number[];
  readonly teachers: readonly TeacherExamCreator[];
  readonly studentCount: number;
  readonly createdAt: string;
}

export interface TeacherClassListResponse {
  readonly data: readonly TeacherClass[];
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

function nullableDate(value: unknown): value is string | null {
  return value === null || isDateString(value);
}

function nullableNumber(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isFinite(value));
}

function parsePageMeta(value: unknown): PaginationMeta | null {
  if (!isRecord(value)) {
    return null;
  }
  const { page, limit, total, totalPages } = value;
  if (
    !isPositiveInteger(page) ||
    !isPositiveInteger(limit) ||
    !isNonNegativeInteger(total) ||
    !isPositiveInteger(totalPages)
  ) {
    return null;
  }
  return { page, limit, total, totalPages };
}

function parseCreator(value: unknown): TeacherExamCreator | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value) || !isPositiveInteger(value['id']) || typeof value['name'] !== 'string') {
    return undefined;
  }
  return { id: value['id'], name: value['name'] };
}

function parseExamSummary(value: unknown): TeacherExamSummary | null {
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
  const parsedCreator = parseCreator(createdBy);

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

function parseTeacherClass(value: unknown): TeacherClass | null {
  if (
    !isRecord(value) ||
    !isPositiveInteger(value['id']) ||
    typeof value['name'] !== 'string' ||
    !Array.isArray(value['teacherIds']) ||
    !value['teacherIds'].every(isPositiveInteger) ||
    !Array.isArray(value['teachers']) ||
    !value['teachers'].every((teacher) => parseCreator(teacher) !== undefined && teacher !== null) ||
    !isNonNegativeInteger(value['studentCount']) ||
    !isDateString(value['createdAt'])
  ) {
    return null;
  }
  const teachers: TeacherExamCreator[] = [];
  for (const teacher of value['teachers']) {
    const parsed = parseCreator(teacher);
    if (!parsed || parsed === undefined) {
      return null;
    }
    teachers.push(parsed);
  }
  return {
    id: value['id'],
    name: value['name'],
    teacherIds: value['teacherIds'],
    teachers,
    studentCount: value['studentCount'],
    createdAt: value['createdAt'],
  };
}

export function parseTeacherClassList(value: unknown): TeacherClassListResponse | null {
  if (!isRecord(value) || !Array.isArray(value['data'])) {
    return null;
  }
  const meta = parsePageMeta(value['meta']);
  if (!meta) {
    return null;
  }
  const data: TeacherClass[] = [];
  for (const rawClass of value['data']) {
    const teacherClass = parseTeacherClass(rawClass);
    if (!teacherClass) {
      return null;
    }
    data.push(teacherClass);
  }
  return { data, meta };
}

