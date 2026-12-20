import { Service, inject } from '@angular/core';
import {
  HttpClient,
  HttpContext
} from '@angular/common/http';
import { Observable } from 'rxjs';

import { API_BASE_URL } from '../http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../http/notification-context.token';

import {
  AuthUser,
  LoginRequest,
  LoginResponse
} from '../models/auth.models';

@Service()
export class AuthApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  login(credentials: LoginRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(
      `${this.baseUrl}/auth/login`,
      credentials,
      {
        context: new HttpContext().set(
          SKIP_GLOBAL_NOTIFICATIONS,
          true
        )
      }
    );
  }

  getCurrentUser(): Observable<AuthUser> {
    return this.http.get<AuthUser>(
      `${this.baseUrl}/auth/me`,
      {
        context: new HttpContext().set(
          SKIP_GLOBAL_NOTIFICATIONS,
          true
        )
      }
    );
  }
}