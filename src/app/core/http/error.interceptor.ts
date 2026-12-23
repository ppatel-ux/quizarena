import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

import { ApiError } from '../models/api-error.model';
import { isRecord } from '../models/api-validation';

export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  return next(request).pipe(
    catchError((error: unknown) => {
      const responseError = error instanceof HttpErrorResponse ? normalizeError(error) : error;
      return throwError(() => responseError);
    })
  );
};

// Convert HTTP failures into the standard error used throughout QuizArena.
function normalizeError(error: HttpErrorResponse): ApiError {
  const response: unknown = error.error;
  const body = isRecord(response) ? response : null;

  return new ApiError(
    error.status,
    getNonEmptyString(body?.['code']),
    getNonEmptyString(body?.['message']) ?? getFallbackMessage(error.status),
    error.status === 0 ? 'network' : 'http',
    getFieldErrors(body?.['fieldErrors']),
    body?.['details']
  );
}

function getNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function getFieldErrors(value: unknown): Readonly<Record<string, string>> | undefined {
  if (!isRecord(value)) return undefined;

  const fieldErrors: Record<string, string> = {};

  for (const [field, message] of Object.entries(value)) {
    if (typeof message === 'string') {
      fieldErrors[field] = message;
    }
  }

  return Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined;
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
