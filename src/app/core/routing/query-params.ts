import { parsePositiveInteger } from '../models/api-validation';
import type { ParamMap, Params } from '@angular/router';

export function queryParamsEqual(left: Params, right: Params): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);

  if (leftKeys.length !== rightKeys.length) return false;

  return leftKeys.every(
    (key) =>
      Object.hasOwn(right, key) &&
      !Array.isArray(left[key]) &&
      String(left[key]) === String(right[key]),
  );
}

export const PAGE_SIZES = [10, 25, 50, 100] as const;

export function readListParams(params: ParamMap) {
  const limit = parsePositiveInteger(params.get('limit'));
  const order = params.get('order') === 'asc' ? 'asc' : 'desc';
  return {
    page: parsePositiveInteger(params.get('page')) ?? 1,
    limit: PAGE_SIZES.find((size) => size === limit) ?? 10,
    q: params.get('q')?.trim() ?? '',
    order,
  } as const;
}

// Keep only filters that differ from the initial list.
export function listParams<T extends object>(query: T, defaults: T): Params {
  const params: Params = {};
  for (const key in defaults) {
    if (query[key] !== defaults[key]) params[key] = query[key];
  }
  return params;
}
