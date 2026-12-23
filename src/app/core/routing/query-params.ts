import type { Params } from '@angular/router';

export function queryParamsEqual(left: Params, right: Params): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);

  if (leftKeys.length !== rightKeys.length) return false;

  return leftKeys.every((key) =>
    Object.hasOwn(right, key) && !Array.isArray(left[key]) &&
    String(left[key]) === String(right[key]),
  );
}
