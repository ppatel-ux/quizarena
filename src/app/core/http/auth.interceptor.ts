import { DOCUMENT } from '@angular/common';
import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';

import { getAuthRejectionReason } from '../auth/auth-error';
import { AuthService } from '../auth/auth.service';
import { API_BASE_URL } from './api-base-url.token';

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const apiBaseUrl = inject(API_BASE_URL);
  const document = inject(DOCUMENT);
  const endpoint = getApiEndpointPath(
    request.url,
    apiBaseUrl,
    document.baseURI
  );

  if (endpoint === null || isPublicEndpoint(endpoint)) {
    return next(request);
  }

  const auth = inject(AuthService);
  const accessToken = auth.getAccessToken();

  if (!accessToken) {
    return next(request);
  }

  // Remember the version that issued this request in case the user signs in again.
  const sessionVersion = auth.getSessionVersion();

  return next(request.clone({
    setHeaders: {
      Authorization: `Bearer ${accessToken}`
    }
  })).pipe(
    catchError((error: unknown) => {
      const reason = getAuthRejectionReason(error);

      if (reason) {
        auth.invalidateRejectedSession(reason, sessionVersion);
      }

      return throwError(() => error);
    })
  );
};

function getApiEndpointPath(
  requestUrl: string,
  apiBaseUrl: string,
  documentBaseUrl: string
): string | null {
  const apiUrl = new URL(apiBaseUrl, documentBaseUrl);
  const request = new URL(requestUrl, documentBaseUrl);

  if (request.origin !== apiUrl.origin) {
    return null;
  }

  const apiPath = normalizePath(apiUrl.pathname);
  const requestPath = normalizePath(request.pathname);

  if (apiPath === '/') {
    return requestPath.slice(1);
  }

  if (requestPath === apiPath) {
    return '';
  }

  return requestPath.startsWith(`${apiPath}/`)
    ? requestPath.slice(apiPath.length + 1)
    : null;
}

function normalizePath(path: string): string {
  const withoutTrailingSlashes = path.replace(/\/+$/, '');

  return withoutTrailingSlashes || '/';
}

function isPublicEndpoint(endpoint: string): boolean {
  const segments = endpoint.split('/').filter(Boolean);

  return (
    (segments.length === 1 && segments[0] === 'health') ||
    (
      segments.length === 2 &&
      segments[0] === 'auth' &&
      segments[1] === 'login'
    )
  );
}
