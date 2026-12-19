import {
  HttpErrorResponse,
  HttpInterceptorFn
} from '@angular/common/http';
import {
  inject,
  Injector
} from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { ApiError } from '../models/api-error.model';
import { NotificationService } from '../services/notification.service';
import { AUTH_REQUEST_CONTEXT } from './auth.interceptor';
import { SKIP_GLOBAL_NOTIFICATIONS } from './notification-context.token';

export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  const injector = inject(Injector);

  return next(request).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }

      const apiError = normalizeError(error);
      const invalidationReason =
        getInvalidationReason(apiError.code);
      const authContext =
        request.context.get(AUTH_REQUEST_CONTEXT);
      const shouldNotify =
        !request.context.get(SKIP_GLOBAL_NOTIFICATIONS);

      if (
        invalidationReason &&
        authContext
      ) {
        const auth = injector.get(AuthService);

        if (auth.getSessionVersion() === authContext.sessionVersion) {
          auth.invalidateRejectedSession(
            invalidationReason,
            authContext.sessionVersion
          );
        }
      }

      if (
        shouldNotify &&
        !invalidationReason &&
        (apiError.kind === 'network' || apiError.status >= 500)
      ) {
        const notifications = injector.get(NotificationService);

        if (apiError.kind === 'network') {
          notifications.error(
            'Unable to reach QuizArena. Check your connection and try again.'
          );
        } else {
          notifications.error(
            'The server is temporarily unavailable. Please try again.'
          );
        }
      }

      return throwError(() => apiError);
    })
  );
};

function normalizeError(error: HttpErrorResponse): ApiError {
  const body = asRecord(error.error);
  const code = getNonEmptyString(body?.['code']);
  const backendMessage = getNonEmptyString(body?.['message']);
  const fieldErrors = getFieldErrors(body?.['fieldErrors']);
  const details = body && 'details' in body
    ? body['details']
    : undefined;
  const message = backendMessage ?? getFallbackMessage(error.status);

  return new ApiError(
    error.status,
    code,
    message,
    error.status === 0 ? 'network' : 'http',
    fieldErrors,
    details
  );
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  )
    ? value as Record<string, unknown>
    : null;
}

function getNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : null;
}

function getFieldErrors(
  value: unknown
): Readonly<Record<string, string>> | undefined {
  const record = asRecord(value);

  if (!record) {
    return undefined;
  }

  const fieldErrors: Record<string, string> = {};

  for (const [field, message] of Object.entries(record)) {
    if (typeof message === 'string') {
      fieldErrors[field] = message;
    }
  }

  return Object.keys(fieldErrors).length > 0
    ? fieldErrors
    : undefined;
}

function getFallbackMessage(status: number): string {
  if (status === 0) {
    return 'Unable to connect to the server. Check your connection and try again.';
  }

  if (status >= 500) {
    return 'The server is temporarily unavailable. Please try again.';
  }

  return `The request failed with status ${status}.`;
}

function getInvalidationReason(
  code: string | null
):
  | 'server-expiration'
  | 'invalid-token'
  | 'missing-authentication'
  | 'account-deactivated'
  | null {
  switch (code) {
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
