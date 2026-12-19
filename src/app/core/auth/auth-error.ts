import { ApiError } from '../models/api-error.model';

const AUTHENTICATION_ERROR_CODES = [
  'TOKEN_EXPIRED',
  'INVALID_TOKEN',
  'UNAUTHENTICATED',
  'ACCOUNT_DEACTIVATED',
];

export function isAuthenticationFailure(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    AUTHENTICATION_ERROR_CODES.includes(error.code ?? '')
  );
}

export function isAuthenticationOrForbiddenError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (AUTHENTICATION_ERROR_CODES.includes(error.code ?? '') || error.code === 'FORBIDDEN')
  );
}
