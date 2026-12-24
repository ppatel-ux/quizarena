import { DOCUMENT } from '@angular/common';
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { getAuthRejectionReason } from '../auth/auth-error';
import { AuthService } from '../auth/auth.service';
import { API_BASE_URL } from './api-base-url.token';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const apiBaseUrl = inject(API_BASE_URL);
  const baseUrl = inject(DOCUMENT).baseURI;

  if (!isProtectedApiRequest(request.url, apiBaseUrl, baseUrl)) {
    return next(request);
  }

  const auth = inject(AuthService);
  const accessToken = auth.getAccessToken();

  if (!accessToken) {
    return next(request);
  }

  // Remember the version that issued this request in case the user signs in again.
  const sessionVersion = auth.getSessionVersion();

  return next(
    request.clone({
      // Restored tabs can share the browser cache while using different accounts.
      cache: 'no-store',
      setHeaders: {
        Authorization: `Bearer ${accessToken}`,
      },
    }),
  ).pipe(
    catchError((error: unknown) => {
      const reason = getAuthRejectionReason(error);

      if (reason) {
        auth.invalidateSession(reason, sessionVersion);
      }

      return throwError(() => error);
    }),
  );
};

function isProtectedApiRequest(requestUrl: string, apiBaseUrl: string, baseUrl: string): boolean {
  const api = new URL(apiBaseUrl, baseUrl);
  const request = new URL(requestUrl, baseUrl);
  const apiPath = api.pathname.replace(/\/+$/, '');
  const requestPath = request.pathname.replace(/\/+$/, '');

  // The token belongs only to the configured API origin and path.
  const belongsToApi =
    request.origin === api.origin &&
    (requestPath === apiPath || requestPath.startsWith(`${apiPath}/`));

  if (!belongsToApi) return false;

  const endpoint = requestPath.slice(apiPath.length).replace(/\/+/g, '/');
  return endpoint !== '/auth/login' && endpoint !== '/health';
}
