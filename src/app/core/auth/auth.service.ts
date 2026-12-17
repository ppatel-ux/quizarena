import {
  Injectable,
  inject,
  signal,
  computed
} from '@angular/core';

import { HttpErrorResponse } from '@angular/common/http';

import {
  Observable,
  defer,
  throwError,
  tap,
  finalize,
  map,
  firstValueFrom,
  timeout,
  TimeoutError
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

  private readonly restorationTimeoutMs = 10_000;

  // Authentication state
  private readonly _state = signal<AuthState>({
    status: 'initializing'
  });

  readonly state = this._state.asReadonly();

  // Private session information
  private session: StoredSession | null = null;

  // Initialization coordination
  private initialized = false;
  private initializationPromise: Promise<void> | null = null;

  // Protect against stale authentication responses
  private sessionVersion = 0;

  // Login submission state
  private readonly _isLoggingIn = signal(false);

  readonly isLoggingIn = this._isLoggingIn.asReadonly();

  // Persistence warning
  private readonly _persistenceWarning =
    signal<string | null>(null);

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

  // Application startup initialization
  initialize(): Promise<void> {
    if (this.initializationPromise) {
      return this.initializationPromise;
    }

    if (this.initialized || this.isAuthenticated()) {
      return Promise.resolve();
    }

    if (this.isLoggingIn()) {
      return Promise.resolve();
    }

    return this.startRestoration();
  }

  // Explicit retry after temporary restoration failure
  retryInitialization(): Promise<void> {
    if (this.initializationPromise) {
      return this.initializationPromise;
    }

    if (
      this.state().status !== 'unavailable' ||
      this.isLoggingIn()
    ) {
      return Promise.resolve();
    }

    return this.startRestoration();
  }

  private startRestoration(): Promise<void> {
    const version = ++this.sessionVersion;

    this._state.set({ status: 'initializing' });
    this._persistenceWarning.set(null);

    const operation = Promise.resolve()
      .then(() => this.restoreSession(version))
      .catch((error: unknown) => {
        if (version !== this.sessionVersion) {
          return;
        }

        this._state.set({
          status: 'unavailable',
          message: this.getRestorationErrorMessage(error)
        });
      })
      .finally(() => {
        this.initialized = true;
        this.initializationPromise = null;
      });

    this.initializationPromise = operation;

    return operation;
  }

  private async restoreSession(
    version: number
  ): Promise<void> {
    const result = this.authStorage.readSession();

    switch (result.status) {
      case 'missing':
      case 'invalid':
        this.session = null;

        this._state.set({
          status: 'unauthenticated'
        });

        return;

      case 'error':
        this.session = null;

        this._state.set({
          status: 'unavailable',
          message: result.message
        });

        return;

      case 'found':
        break;
    }

    const storedSession = result.session;

    // Reject locally expired sessions before making an API call.
    if (Date.parse(storedSession.expiresAt) <= Date.now()) {
      this.clearRejectedSession();
      return;
    }

    this.session = storedSession;

    try {
      const user = await firstValueFrom(
        this.authApi
          .getCurrentUser(storedSession.accessToken)
          .pipe(
            timeout({
              first: this.restorationTimeoutMs
            })
          )
      );

      // Ignore outdated responses.
      if (version !== this.sessionVersion) {
        return;
      }

      if (!user.active) {
        this.clearRejectedSession();
        return;
      }

      this._state.set({
        status: 'authenticated',
        user
      });

    } catch (error: unknown) {
      if (version !== this.sessionVersion) {
        return;
      }

      if (this.isRejectedSession(error)) {
        this.clearRejectedSession();
        return;
      }

      // Preserve the session for an explicit retry.
      this._state.set({
        status: 'unavailable',
        message: this.getRestorationErrorMessage(error)
      });
    }
  }

  private isRejectedSession(error: unknown): boolean {
    return (
      error instanceof HttpErrorResponse &&
      error.status === 401
    );
  }

  private clearRejectedSession(): void {
    this.sessionVersion++;
    this.session = null;

    const result = this.authStorage.removeSession();

    this._persistenceWarning.set(
      result.success ? null : result.message
    );

    this._state.set({
      status: 'unauthenticated'
    });
  }

  private getRestorationErrorMessage(error: unknown): string {
    if (error instanceof TimeoutError) {
      return 'Session verification timed out. Please try again.';
    }

    if (error instanceof HttpErrorResponse) {
      if (error.status === 0) {
        return 'Unable to connect to the server. Check your connection and try again.';
      }

      if (error.status >= 500) {
        return 'The server is temporarily unavailable. Please try again.';
      }
    }

    return 'Unable to verify your session. Please try again.';
  }

  // Login coordination
  login(credentials: LoginRequest): Observable<AuthUser> {
    return defer(() => {
      if (this._isLoggingIn()) {
        return throwError(
          () => new Error(
            'A login request is already in progress.'
          )
        );
      }

      if (this.initializationPromise) {
        return throwError(
          () => new Error(
            'Session verification is in progress.'
          )
        );
      }

      if (this.isAuthenticated()) {
        return throwError(
          () => new Error(
            'A user is already authenticated.'
          )
        );
      }

      this._isLoggingIn.set(true);
      this._persistenceWarning.set(null);

      const version = ++this.sessionVersion;

      return defer(() => this.authApi.login(credentials)).pipe(
        tap(response => {
          if (version !== this.sessionVersion) {
            throw new Error(
              'This login request is no longer current.'
            );
          }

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

          this.initialized = true;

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
    const status = this.state().status;

    if (
      status !== 'authenticated' &&
      status !== 'initializing'
    ) {
      return null;
    }

    return this.session?.accessToken ?? null;
  }
}