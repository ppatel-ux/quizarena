import {
  HttpErrorResponse,
  HttpInterceptorFn
} from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

import { ApiError } from '../models/api-error.model';
import { isRecord } from '../models/api-validation';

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
  const response: unknown = error.error;
  const body = isRecord(response) ? response : null;
  const code = getNonEmptyString(body?.['code']);
  const backendMessage = getNonEmptyString(body?.['message']);
  const fieldErrors = getFieldErrors(body?.['fieldErrors']);
  const details = body?.['details'];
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

function getNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value
    : null;
}

function getFieldErrors(
  value: unknown
): Readonly<Record<string, string>> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const fieldErrors: Record<string, string> = {};

  for (const [field, message] of Object.entries(value)) {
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
