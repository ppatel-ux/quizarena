import {
  HttpErrorResponse,
  HttpInterceptorFn
} from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

import { ApiError } from '../models/api-error.model';

export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  return next(request).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }

      return throwError(() => normalizeError(error));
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
