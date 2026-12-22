import { ApiError } from '../models/api-error.model';
import type { RejectedSessionReason } from '../models/auth.models';

export function getAuthRejectionReason(error: unknown): RejectedSessionReason | null {
  if (!(error instanceof ApiError)) return null;

  switch (error.code) {
    case 'TOKEN_EXPIRED':
      return 'server-expiration';
    case 'INVALID_TOKEN':
      return 'invalid-token';
    case 'UNAUTHENTICATED':
      return 'missing-authentication';
    case 'ACCOUNT_DEACTIVATED':
      return 'account-deactivated';
    default:
      return null;
  }
}

export function isAuthenticationFailure(error: unknown): error is ApiError {
  return getAuthRejectionReason(error) !== null;
}

export function isAuthenticationOrForbiddenError(error: unknown): boolean {
  return isAuthenticationFailure(error) ||
    (error instanceof ApiError && error.code === 'FORBIDDEN');
}
