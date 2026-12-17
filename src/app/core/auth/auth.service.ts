import { DOCUMENT } from '@angular/common';
import {
  DestroyRef,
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

export type SessionExpirationReason =
  | 'local-expiration'
  | 'server-expiration'
  | 'invalid-token'
  | 'account-deactivated';
  
@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly authApi = inject(AuthApiService);
  private readonly authStorage = inject(AuthStorageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);

  private readonly restorationTimeoutMs = 10_000;
  private readonly expirationRetryDelayMs = 60_000;
  private readonly maxTimeoutMs = 2_147_483_647;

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
  private expirationTimer: ReturnType<typeof setTimeout> | null = null;
  private expirationTimerVersion = 0;
  private expirationCheck: {
    session: StoredSession;
    version: number;
    promise: Promise<void>;
  } | null = null;

  // Login submission state
  private readonly _isLoggingIn = signal(false);

  readonly isLoggingIn = this._isLoggingIn.asReadonly();

  // Persistence warning
  private readonly _persistenceWarning =
    signal<string | null>(null);

  readonly persistenceWarning =
    this._persistenceWarning.asReadonly();

  private readonly _expirationReason =
    signal<SessionExpirationReason | null>(null);

  readonly expirationReason =
    this._expirationReason.asReadonly();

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

  private readonly handleVisibilityChange = (): void => {
    if (this.document.visibilityState === 'visible') {
      this.scheduleExpirationCheck();
    }
  };

  private readonly handleWindowFocus = (): void => {
    this.scheduleExpirationCheck();
  };

  constructor() {
    const browserWindow = this.document.defaultView;

    this.document.addEventListener(
      'visibilitychange',
      this.handleVisibilityChange
    );
    browserWindow?.addEventListener('focus', this.handleWindowFocus);

    this.destroyRef.onDestroy(() => {
      this.cancelExpirationTimer();
      this.sessionVersion++;
      this.document.removeEventListener(
        'visibilitychange',
        this.handleVisibilityChange
      );
      browserWindow?.removeEventListener('focus', this.handleWindowFocus);
    });
  }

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
    this.cancelExpirationTimer();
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
      if (!this.isCurrentSession(storedSession, version)) {
        return;
      }

      if (!user.active) {
        this.expireSession(
          storedSession,
          version,
          'account-deactivated'
        );
        return;
      }

      this._expirationReason.set(null);
      this._state.set({
        status: 'authenticated',
        user
      });
      this.scheduleExpirationTimer(storedSession, version);

    } catch (error: unknown) {
      if (!this.isCurrentSession(storedSession, version)) {
        return;
      }

      if (this.isRejectedSession(error)) {
        this.expireSession(
          storedSession,
          version,
          this.getSessionRejectionReason(error, storedSession)
        );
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

  private getSessionRejectionReason(
    error: unknown,
    session: StoredSession
  ): SessionExpirationReason {
    if (error instanceof HttpErrorResponse) {
      const code: unknown = error.error?.code;

      if (code === 'TOKEN_EXPIRED') {
        return 'server-expiration';
      }

      if (code === 'ACCOUNT_DEACTIVATED') {
        return 'account-deactivated';
      }
    }

    return Date.parse(session.expiresAt) <= Date.now()
      ? 'local-expiration'
      : 'invalid-token';
  }

  private isCurrentSession(
    session: StoredSession,
    version: number
  ): boolean {
    return (
      this.sessionVersion === version &&
      this.session === session
    );
  }

  private cancelExpirationTimer(): void {
    this.expirationTimerVersion++;

    if (this.expirationTimer !== null) {
      clearTimeout(this.expirationTimer);
      this.expirationTimer = null;
    }
  }

  private scheduleExpirationTimer(
    session: StoredSession,
    version: number
  ): void {
    this.cancelExpirationTimer();

    if (!this.isCurrentSession(session, version)) {
      return;
    }

    const timerVersion = this.expirationTimerVersion;
    const expiresAt = Date.parse(session.expiresAt);

    if (!Number.isFinite(expiresAt)) {
      this.expireSession(session, version, 'invalid-token');
      return;
    }

    const remainingMs = expiresAt - Date.now();
    const delayMs = remainingMs > 0
      ? Math.min(remainingMs, this.maxTimeoutMs)
      : this.expirationRetryDelayMs;

    this.expirationTimer = setTimeout(() => {
      if (timerVersion !== this.expirationTimerVersion) {
        return;
      }

      this.expirationTimer = null;
      void this.checkSessionExpiration(session, version);
    }, delayMs);
  }

  private scheduleExpirationCheck(): void {
    const status = this.state().status;

    if (status !== 'authenticated' && status !== 'unavailable') {
      return;
    }

    const session = this.session;

    if (session) {
      void this.checkSessionExpiration(session, this.sessionVersion);
    }
  }

  private checkSessionExpiration(
    session: StoredSession,
    version: number
  ): Promise<void> {
    if (!this.isCurrentSession(session, version)) {
      return Promise.resolve();
    }

    if (
      this.expirationCheck?.session === session &&
      this.expirationCheck.version === version
    ) {
      return this.expirationCheck.promise;
    }

    const status = this.state().status;

    if (status !== 'authenticated' && status !== 'unavailable') {
      return Promise.resolve();
    }

    const expiresAt = Date.parse(session.expiresAt);

    if (!Number.isFinite(expiresAt)) {
      this.expireSession(session, version, 'invalid-token');
      return Promise.resolve();
    }

    if (expiresAt > Date.now()) {
      this.scheduleExpirationTimer(session, version);
      return Promise.resolve();
    }

    this.cancelExpirationTimer();
    this._state.set({ status: 'initializing' });

    const operation = firstValueFrom(
      this.authApi
        .getCurrentUser(session.accessToken)
        .pipe(
          timeout({
            first: this.restorationTimeoutMs
          })
        )
    )
      .then(user => {
        if (!this.isCurrentSession(session, version)) {
          return;
        }

        if (!user.active) {
          this.expireSession(
            session,
            version,
            'account-deactivated'
          );
          return;
        }

        this._expirationReason.set(null);
        this._state.set({
          status: 'authenticated',
          user
        });
        this.scheduleExpirationTimer(session, version);
      })
      .catch((error: unknown) => {
        if (!this.isCurrentSession(session, version)) {
          return;
        }

        if (this.isRejectedSession(error)) {
          this.expireSession(
            session,
            version,
            this.getSessionRejectionReason(error, session)
          );
          return;
        }

        this._state.set({
          status: 'unavailable',
          message: this.getRestorationErrorMessage(error)
        });
        this.scheduleExpirationTimer(session, version);
      })
      .finally(() => {
        if (
          this.expirationCheck?.session === session &&
          this.expirationCheck.version === version
        ) {
          this.expirationCheck = null;
        }
      });

    this.expirationCheck = {
      session,
      version,
      promise: operation
    };

    return operation;
  }

  private expireSession(
    session: StoredSession,
    version: number,
    reason: SessionExpirationReason
  ): void {
    if (!this.isCurrentSession(session, version)) {
      return;
    }

    this.cancelExpirationTimer();
    this.sessionVersion++;
    this.session = null;
    this.initialized = true;
    this._expirationReason.set(reason);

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

      this.cancelExpirationTimer();
      this.session = null;
      const version = ++this.sessionVersion;

      return defer(() => this.authApi.login(credentials)).pipe(
        tap(response => {
          if (version !== this.sessionVersion) {
            throw new Error(
              'This login request is no longer current.'
            );
          }

          if (!Number.isFinite(Date.parse(response.expiresAt))) {
            throw new Error(
              'The server returned an invalid session expiration time.'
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
          this._expirationReason.set(null);

          this._state.set({
            status: 'authenticated',
            user: response.user
          });
          this.scheduleExpirationTimer(session, version);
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