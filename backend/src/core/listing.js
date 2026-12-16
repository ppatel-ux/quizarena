import { httpErrors } from './errors.js';

// Helpers for list endpoints: query parameters, search, sorting and pagination.

const first = (value) => (Array.isArray(value) ? value[0] : value);

/** "a,b" or ?x=a&x=b  ->  ["a", "b"] */
export function listParam(value) {
  if (value === undefined || value === null) return [];
  const values = Array.isArray(value) ? value : [value];
  return values
    .flatMap((item) => String(item).split(','))
    .map((item) => item.trim())
    .filter(Boolean);
}

export function listOfParam(query, name, allowed) {
  const values = listParam(query[name]);
  const invalid = values.find((value) => !allowed.includes(value));
  if (invalid !== undefined) {
    throw httpErrors.invalidQuery(`"${invalid}" is not a valid value for "${name}". Use: ${allowed.join(', ')}.`);
  }
  return values;
}

export function numberParam(query, name, { min = -Infinity, max = Infinity, integer = false } = {}) {
  const raw = first(query[name]);
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || (integer && !Number.isInteger(value)) || value < min || value > max) {
    const range = [min > -Infinity ? `>= ${min}` : '', max < Infinity ? `<= ${max}` : ''].filter(Boolean).join(' and ');
    throw httpErrors.invalidQuery(
      `Query parameter "${name}" must be a ${integer ? 'whole ' : ''}number${range ? ` ${range}` : ''}.`,
    );
  }
  return value;
}

export function oneOfParam(query, name, allowed, fallback) {
  const raw = first(query[name]);
  if (raw === undefined || raw === '') return fallback;
  if (!allowed.includes(String(raw))) {
    throw httpErrors.invalidQuery(`Query parameter "${name}" must be one of: ${allowed.join(', ')}.`);
  }
  return String(raw);
}

export function booleanParam(query, name) {
  const raw = first(query[name]);
  if (raw === undefined || raw === '') return undefined;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw httpErrors.invalidQuery(`Query parameter "${name}" must be true or false.`);
}

export function textParam(query, name) {
  const raw = first(query[name]);
  return raw === undefined ? '' : String(raw).trim();
}

/** True when every word of the search text appears in at least one of the values. */
export function matchesSearch(search, values) {
  const words = String(search ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = values.filter((value) => value !== null && value !== undefined).join(' ').toLowerCase();
  return words.every((word) => haystack.includes(word));
}

function compareValues(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'en', { sensitivity: 'base', numeric: true });
}

/**
 * Sorts with ?sort=<field>&order=asc|desc. Only the fields listed in `fields` are allowed.
 * Missing values always go last. Ties keep a stable order.
 */
export function sortItems(items, query, { fields, defaultSort, defaultOrder = 'asc' }) {
  const sort = textParam(query, 'sort') || defaultSort;
  const accessor = fields[sort];
  if (!accessor) {
    throw httpErrors.invalidQuery(`Cannot sort by "${sort}". Use one of: ${Object.keys(fields).join(', ')}.`);
  }
  const direction = oneOfParam(query, 'order', ['asc', 'desc'], defaultOrder) === 'asc' ? 1 : -1;
  return items
    .map((item, index) => ({ item, index, value: accessor(item) }))
    .sort((left, right) => {
      const leftMissing = left.value === null || left.value === undefined;
      const rightMissing = right.value === null || right.value === undefined;
      if (leftMissing || rightMissing) {
        return leftMissing === rightMissing ? left.index - right.index : leftMissing ? 1 : -1;
      }
      return compareValues(left.value, right.value) * direction || left.index - right.index;
    })
    .map(({ item }) => item);
}

/** ?page=1&limit=10  ->  { data, meta: { page, limit, total, totalPages } } */
export function paginate(items, query, { defaultLimit = 10, maxLimit = 100 } = {}) {
  const page = numberParam(query, 'page', { min: 1, integer: true }) ?? 1;
  const limit = numberParam(query, 'limit', { min: 1, max: maxLimit, integer: true }) ?? defaultLimit;
  const total = items.length;
  return {
    data: items.slice((page - 1) * limit, page * limit),
    meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

/** Paginates first, then turns only that page into views. */
export function pageOf(items, query, toView, options) {
  const result = paginate(items, query, options);
  return { data: result.data.map(toView), meta: result.meta };
}
