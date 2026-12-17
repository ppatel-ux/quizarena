import {
  Injectable,
  inject,
  signal,
  computed
} from '@angular/core';

import {
  Observable,
  defer,
  throwError,
  tap,
  finalize,
  map
} from 'rxjs';

import { AuthApiService } from './auth-api.service';
import { AuthStorageService } from './auth-storage.service';

import {
  AuthState,
  AuthUser,
  LoginRequest,
  StoredSession,
  UserRole
} from './auth.model';

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly authApi = inject(AuthApiService);
  private readonly authStorage = inject(AuthStorageService);

  // Authentication state
  private readonly _state = signal<AuthState>({
    status: 'unauthenticated'
  });

  readonly state = this._state.asReadonly();

  // Private session information
  private session: StoredSession | null = null;

  // Login submission state
  private readonly _isLoggingIn = signal(false);

  readonly isLoggingIn = this._isLoggingIn.asReadonly();

  // Session persistence warning
  private readonly _persistenceWarning = signal<string | null>(null);

  readonly persistenceWarning =
    this._persistenceWarning.asReadonly();

  // Derived authentication state
  readonly currentUser = computed<AuthUser | null>(() => {
    const state = this.state();

    return state.status === 'authenticated'
      ? state.user
      : null;
  });

  readonly role = computed<UserRole | null>(
    () => this.currentUser()?.role ?? null
  );

  readonly isAuthenticated = computed<boolean>(
    () => this.state().status === 'authenticated'
  );

  login(credentials: LoginRequest): Observable<AuthUser> {
    return defer(() => {
      if (this._isLoggingIn()) {
        return throwError(
          () => new Error('A login request is already in progress.')
        );
      }

      if (this.isAuthenticated()) {
        return throwError(
          () => new Error('A user is already authenticated.')
        );
      }

      this._isLoggingIn.set(true);
      this._persistenceWarning.set(null);

      return defer(() => this.authApi.login(credentials)).pipe(
        tap(response => {
          const session: StoredSession = {
            accessToken: response.accessToken,
            expiresAt: response.expiresAt
          };

          this.session = session;

          const storageResult =
            this.authStorage.writeSession(session);

          if (!storageResult.success) {
            this._persistenceWarning.set(
              `${storageResult.message} ` +
              'You are logged in, but your session may not survive a refresh.'
            );
          }

          this._state.set({
            status: 'authenticated',
            user: response.user
          });
        }),

        map(response => response.user),

        finalize(() => {
          this._isLoggingIn.set(false);
        })
      );
    });
  }

  getAccessToken(): string | null {
    return this.session?.accessToken ?? null;
  }
}