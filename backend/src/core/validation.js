import { httpErrors } from './errors.js';

// Collects field errors so one response can report every invalid field at once.
export function createValidator() {
  const fieldErrors = {};
  const validator = {
    fieldErrors,
    fail(field, message) {
      if (!(field in fieldErrors)) fieldErrors[field] = message;
      return false;
    },
    check(field, condition, message) {
      return condition ? true : validator.fail(field, message);
    },
    has(field) {
      return field in fieldErrors;
    },
    get valid() {
      return Object.keys(fieldErrors).length === 0;
    },
    throwIfInvalid(message) {
      if (!validator.valid) throw httpErrors.validation(fieldErrors, message);
    },
  };
  return validator;
}

export function isBlank(value) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function rangeMessage(label, min, max) {
  if (min > -Infinity && max < Infinity) return `${label} must be between ${min} and ${max}.`;
  if (min > -Infinity) return `${label} must be at least ${min}.`;
  return `${label} must be at most ${max}.`;
}

export function checkText(v, field, value, { label, required = false, min = 0, max = Infinity }) {
  if (isBlank(value)) return required ? v.fail(field, `${label} is required.`) : true;
  if (typeof value !== 'string') return v.fail(field, `${label} must be text.`);
  const length = value.trim().length;
  if (length < min) return v.fail(field, `${label} must be at least ${min} characters.`);
  if (length > max) return v.fail(field, `${label} must be at most ${max} characters.`);
  return true;
}

export function checkInteger(v, field, value, { label, required = false, min = -Infinity, max = Infinity }) {
  if (value === undefined || value === null || value === '') {
    return required ? v.fail(field, `${label} is required.`) : true;
  }
  if (!Number.isInteger(value)) return v.fail(field, `${label} must be a whole number.`);
  if (value < min || value > max) return v.fail(field, rangeMessage(label, min, max));
  return true;
}

export function checkNumber(v, field, value, { label, required = false, min = -Infinity, max = Infinity }) {
  if (value === undefined || value === null || value === '') {
    return required ? v.fail(field, `${label} is required.`) : true;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) return v.fail(field, `${label} must be a number.`);
  if (value < min || value > max) return v.fail(field, rangeMessage(label, min, max));
  return true;
}

export function checkOneOf(v, field, value, allowed, { label, required = true }) {
  if (value === undefined || value === null || value === '') {
    return required ? v.fail(field, `${label} is required.`) : true;
  }
  return v.check(field, allowed.includes(value), `${label} must be one of: ${allowed.join(', ')}.`);
}

export function checkBoolean(v, field, value, { label }) {
  if (value === undefined) return true;
  return v.check(field, typeof value === 'boolean', `${label} must be true or false.`);
}

export function isValidEmail(value) {
  return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function checkEmail(v, field, value) {
  if (isBlank(value)) return v.fail(field, 'Email is required.');
  return v.check(field, isValidEmail(value) && value.trim().length <= 100, 'Enter a valid email address.');
}

export function checkPassword(v, field, value) {
  if (typeof value !== 'string' || value.length === 0) return v.fail(field, 'Password is required.');
  if (value.length < 8) return v.fail(field, 'Password must be at least 8 characters.');
  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return v.fail(field, 'Password must contain at least one letter and one number.');
  }
  return true;
}

/** Strict YYYY-MM-DD check. Returns the same string when valid, otherwise null. */
export function parseDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  const valid = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return valid ? value : null;
}

/** Accepts YYYY-MM-DD or YYYY-MM (treated as the first day of that month). */
export function parseMonthOrDate(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}$/.test(value)) return parseDateOnly(`${value}-01`);
  return parseDateOnly(value);
}

/** Accepts an ISO 8601 date-time such as 2026-12-16T10:00:00.000Z or 2026-12-16T15:30 (local time). */
export function parseDateTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}
