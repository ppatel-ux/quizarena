import type { AuthUser } from './auth.models';
import { PersonReference, parsePersonReference } from './person-reference.model';
import { PaginationMeta, parsePageMeta } from './pagination.model';
import { isRecord, isPositiveInteger, isNonNegativeInteger, isDateString } from './api-validation';

export interface ClassSummary {
  readonly id: number;
  readonly name: string;
  readonly teacherIds: readonly number[];
  readonly teachers: readonly PersonReference[];
  readonly studentCount: number;
  readonly createdAt: string;
}

export type Student = Pick<AuthUser, 'id' | 'name' | 'email' | 'active'>;

export interface ClassDetail extends ClassSummary {
  students: Student[];
}

export function hasActiveAssignedTeacher(
  teacherIds: readonly number[],
  teachers: readonly AuthUser[],
): boolean {
  return teachers.some((teacher) => teacher.active && teacherIds.includes(teacher.id));
}

export interface ClassListResponse {
  readonly data: readonly ClassSummary[];
  readonly meta: PaginationMeta;
}

function parseClassSummary(value: unknown): ClassSummary | null {
  if (
    !isRecord(value) ||
    !isPositiveInteger(value['id']) ||
    typeof value['name'] !== 'string' ||
    !Array.isArray(value['teacherIds']) ||
    !value['teacherIds'].every(isPositiveInteger) ||
    !Array.isArray(value['teachers']) ||
    !isNonNegativeInteger(value['studentCount']) ||
    !isDateString(value['createdAt'])
  ) {
    return null;
  }
  const teachers: PersonReference[] = [];
  for (const teacher of value['teachers']) {
    const parsed = parsePersonReference(teacher);
    if (!parsed) {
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

export function parseClassList(value: unknown): ClassListResponse | null {
  if (!isRecord(value) || !Array.isArray(value['data'])) {
    return null;
  }
  const meta = parsePageMeta(value['meta']);
  if (!meta) {
    return null;
  }
  const data: ClassSummary[] = [];
  for (const rawClass of value['data']) {
    const classSummary = parseClassSummary(rawClass);
    if (!classSummary) {
      return null;
    }
    data.push(classSummary);
  }
  return { data, meta };
}
