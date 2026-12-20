import { DOCUMENT } from '@angular/common';
import {
  DestroyRef,
  Service,
  inject,
  signal,
  computed
} from '@angular/core';

import {
  firstValueFrom,
  timeout,
  TimeoutError,
  Subject,
  takeUntil
} from 'rxjs';

import { AuthApiService } from './auth-api.service';
import { ApiError } from '../models/api-error.model';
import {
  AUTH_SESSION_STORAGE_KEY,
  AuthStorageService
} from './auth-storage.service';

import {
  AuthState,
  AuthUser,
  LoginRequest,
  StoredSession,
  UserRole,
  SessionInvalidationReason,
  SessionInvalidationEvent
} from '../models/auth.models';

@Service()
export class AuthService {
  private readonly authApi = inject(AuthApiService);
  private readonly authStorage = inject(AuthStorageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);

  private readonly restorationTimeoutMs = 10_000;
  private readonly expirationRetryDelayMs = 60_000;
  private readonly maxTimeoutMs = 2_147_483_647;

  private readonly _state = signal<AuthState>({
    status: 'initializing'
  });

  readonly state = this._state.asReadonly();

  private readonly cancelAuthRequests$ =
    new Subject<void>(); 

  private activeLoginVersion: number | null = null;

  private session: StoredSession | null = null;

  private initialized = false;
  private initializationPromise: Promise<void> | null = null;

  private sessionVersion = 0;
  private expirationTimer: ReturnType<typeof setTimeout> | null = null;
  private expirationTimerVersion = 0;
  private expirationCheck: {
    session: StoredSession;
    version: number;
    promise: Promise<void>;
  } | null = null;

  private readonly _isLoggingIn = signal(false);

  readonly isLoggingIn = this._isLoggingIn.asReadonly();
  
  private readonly _persistenceWarning =
    signal<string | null>(null);

  readonly persistenceWarning =
    this._persistenceWarning.asReadonly();

  private readonly _invalidationEvent =
    signal<SessionInvalidationEvent | null>(null);

  readonly invalidationEvent =
    this._invalidationEvent.asReadonly();

  readonly invalidationReason =
    computed<SessionInvalidationReason | null>(
      () => this.invalidationEvent()?.reason ?? null
    );

  readonly currentUser = computed<AuthUser | null>(() => {
    const state = this.state();
    // if the current state is 'authenticated', return the user object, otherwise return null
    //login page, guards and routes can use this to determine if user is logged in and what role they have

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

  private readonly handleStorageChange = (
    event: StorageEvent
  ): void => {
    if (
      event.key !== AUTH_SESSION_STORAGE_KEY &&
      event.key !== null
    ) {
      return;
    }

    if (event.newValue === null) {
      this.invalidateSession(
        'missing-authentication',
        this.sessionVersion
      );
      return;
    }

    void this.startRestoration();
  };

  constructor() {
    const browserWindow = this.document.defaultView;

    this.document.addEventListener(
      'visibilitychange',
      this.handleVisibilityChange
    );
    browserWindow?.addEventListener('focus', this.handleWindowFocus);
    browserWindow?.addEventListener('storage', this.handleStorageChange);

    this.destroyRef.onDestroy(() => {
      this.sessionVersion++;
      this.cancelExpirationTimer();

      this.cancelAuthRequests$.next();
      this.cancelAuthRequests$.complete();

      this.document.removeEventListener(
        'visibilitychange',
        this.handleVisibilityChange
      );
      browserWindow?.removeEventListener('focus', this.handleWindowFocus);
      browserWindow?.removeEventListener(
        'storage',
        this.handleStorageChange
      );
    });
  }

  initialize(): Promise<void> {
    if (this.initializationPromise) {
      return this.initializationPromise;
    }

    if (this.expirationCheck) {
      return this.expirationCheck.promise;
    }

    if (this.initialized || this.isAuthenticated()) {
      return Promise.resolve();
    }

    if (this.isLoggingIn()) {
      return Promise.resolve();
    }

    return this.startRestoration();
  }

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

    this.cancelAuthRequests$.next();
    this.activeLoginVersion = null;
    this._isLoggingIn.set(false);
    this.session = null;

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
        if (this.initializationPromise === operation) {
          this.initialized = true;
          this.initializationPromise = null;
        }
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
          .getCurrentUser()
          .pipe(
            timeout({
              first: this.restorationTimeoutMs
            }),
            takeUntil(this.cancelAuthRequests$)
          )
      );

      if (!this.isCurrentSession(storedSession, version)) {
        return;
      }

      if (!user.active) {
        this.invalidateSession(
          'account-deactivated',
          version
        );
        return;
      }

      this._invalidationEvent.set(null);
      this._state.set({
        status: 'authenticated',
        user
      });
      this.scheduleExpirationTimer(storedSession, version);

    } catch (error: unknown) {
      if (!this.isCurrentSession(storedSession, version)) {
        return;
      }

      const reason = this.getSessionRejectionReason(error);

      if (reason !== null) {
        this.invalidateSession(
          reason,
          version
        );
        return;
      }

      this._state.set({
        status: 'unavailable',
        message: this.getRestorationErrorMessage(error)
      });
    }
  }

  private getSessionRejectionReason(
    error: unknown
  ): SessionInvalidationReason | null {
    if (!(error instanceof ApiError) || error.status !== 401) {
      return null;
    }

    switch (error.code) {
      case 'TOKEN_EXPIRED':
        return 'server-expiration';
      case 'ACCOUNT_DEACTIVATED':
        return 'account-deactivated';
      case 'INVALID_TOKEN':
        return 'invalid-token';
      case 'UNAUTHENTICATED':
        return 'missing-authentication';
    }

    const expiresAt = this.session?.expiresAt;

    return expiresAt && Date.parse(expiresAt) <= Date.now()
      ? 'local-expiration'
      : 'missing-authentication';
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
      this.invalidateSession('invalid-token', version);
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

  private scheduleExpirationCheck(): Promise<void> {
    const status = this.state().status;

    if (status !== 'authenticated' && status !== 'unavailable') {
      return Promise.resolve();
    }

    const session = this.session;

    return session
      ? this.checkSessionExpiration(session, this.sessionVersion)
      : Promise.resolve();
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
      this.invalidateSession('invalid-token', version);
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
        .getCurrentUser()
        .pipe(
          timeout({
            first: this.restorationTimeoutMs
          }),
          takeUntil(this.cancelAuthRequests$)
        )
    )
      .then(user => {
        if (!this.isCurrentSession(session, version)) {
          return;
        }

        if (!user.active) {
          this.invalidateSession(
            'account-deactivated',
            version
          );
          return;
        }

        this._invalidationEvent.set(null);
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

        const reason = this.getSessionRejectionReason(error);

        if (reason !== null) {
          this.invalidateSession(
            reason,
            version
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

  private invalidateSession(
    reason: SessionInvalidationReason,
    expectedVersion: number
  ): void {
    if (expectedVersion !== this.sessionVersion) {
      return;
    }

    if (
      this.session === null &&
      this.state().status === 'unauthenticated' &&
      !this.isLoggingIn()
    ) {
      return;
    }

    this.sessionVersion++;

    this.cancelExpirationTimer();

    this.cancelAuthRequests$.next();

    this.activeLoginVersion = null;
    this._isLoggingIn.set(false);

    this.session = null;
    this.initialized = true;
    this.initializationPromise = null;

    const result = this.authStorage.removeSession();

    this._persistenceWarning.set(
      result.success
        ? null
        : `${result.message} The current session has ended, ` +
          'but its stored authentication record could not be removed.'
    );

    this._invalidationEvent.set({
      reason,
      storageCleared: result.success
    });

    this._state.set({
      status: 'unauthenticated'
    });
  }

  logout(): void {
    this.invalidateSession(
      'manual-logout',
      this.sessionVersion
    );
  }

  getSessionVersion(): number {
    return this.sessionVersion;
  }

  invalidateRejectedSession(
    reason: Exclude<
      SessionInvalidationReason,
      'manual-logout' | 'local-expiration'
    >,
    expectedVersion: number
  ): void {
    this.invalidateSession(
      reason,
      expectedVersion
    );
  }

  private getRestorationErrorMessage(error: unknown): string {
    if (error instanceof TimeoutError) {
      return 'Session verification timed out. Please try again.';
    }

    if (error instanceof ApiError) {
      if (error.status === 0) {
        return 'Unable to connect to the server. Check your connection and try again.';
      }

      if (error.status >= 500) {
        return 'The server is temporarily unavailable. Please try again.';
      }
    }

    return 'Unable to verify your session. Please try again.';
  }

  async login(credentials: LoginRequest): Promise<AuthUser> {
    if (this._isLoggingIn()) {
      throw new Error('A login request is already in progress.');
    }
    if (this.initializationPromise) {
      throw new Error('Session verification is in progress.');
    }
    if (this.isAuthenticated()) {
      throw new Error('A user is already authenticated.');
    }

    this._isLoggingIn.set(true);
    this._persistenceWarning.set(null);
    this.cancelExpirationTimer();
    this.session = null;

    const version = ++this.sessionVersion;
    this.activeLoginVersion = version;

    try {
      const response = await firstValueFrom(
        this.authApi.login(credentials).pipe(
          takeUntil(this.cancelAuthRequests$),
        ),
      );

      if (version !== this.sessionVersion) {
        throw new Error('This login request is no longer current.');
      }
      if (!Number.isFinite(Date.parse(response.expiresAt))) {
        throw new Error('The server returned an invalid session expiration time.');
      }

      const session: StoredSession = {
        accessToken: response.accessToken,
        expiresAt: response.expiresAt,
      };
      this.session = session;

      const storageResult = this.authStorage.writeSession(session);
      if (!storageResult.success) {
        this._persistenceWarning.set(
          `${storageResult.message} You are logged in, but your session may not survive a refresh.`,
        );
      }

      this.initialized = true;
      this._invalidationEvent.set(null);
      this._state.set({
        status: 'authenticated',
        user: response.user,
      });

      await this.scheduleExpirationCheck();
      if (!this.isAuthenticated()) {
        throw new Error('The session could not be verified. Please sign in again.');
      }
      return response.user;
    } finally {
      if (this.activeLoginVersion === version) {
        this.activeLoginVersion = null;
        this._isLoggingIn.set(false);
      }
    }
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