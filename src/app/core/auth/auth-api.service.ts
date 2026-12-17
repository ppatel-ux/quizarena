import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { API_BASE_URL } from '../http/api-base-url.token';

import {
  AuthUser,
  LoginRequest,
  LoginResponse
} from './auth.model';

@Injectable({
  providedIn: 'root'
})
export class AuthApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);

  login(credentials: LoginRequest): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(
      `${this.baseUrl}/auth/login`,
      credentials
    );
  }

  getCurrentUser(accessToken: string): Observable<AuthUser> {
    // TODO: Remove explicit token parameter and header
    // when the authentication interceptor is implemented.
    return this.http.get<AuthUser>(
      `${this.baseUrl}/auth/me`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      }
    );
  }
}