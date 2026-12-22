import { isRecord, isPositiveInteger, isNonNegativeInteger } from './api-validation';

export type SortOrder = 'asc' | 'desc';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function parsePageMeta(value: unknown): PaginationMeta | null {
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
