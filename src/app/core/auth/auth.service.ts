import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject, signal, computed } from '@angular/core';
import { firstValueFrom, timeout, TimeoutError, Subject, takeUntil } from 'rxjs';

import { AuthApiService } from './auth-api.service';
import { AuthStorageService, AUTH_SESSION_STORAGE_KEY } from './auth-storage.service';
import { getAuthRejectionReason } from './auth-error';
import { ApiError } from '../models/api-error.model';
import type {
  AuthState,
  AuthUser,
  LoginRequest,
  StoredSession,
  UserRole,
  SessionInvalidationReason,
  RejectedSessionReason,
  SessionInvalidationEvent,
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

  private readonly _state = signal<AuthState>({ status: 'initializing' });
  private readonly _isLoggingIn = signal(false);
  private readonly _persistenceWarning = signal<string | null>(null);
  private readonly _invalidationEvent = signal<SessionInvalidationEvent | null>(null);

  readonly state = this._state.asReadonly();
  readonly isLoggingIn = this._isLoggingIn.asReadonly();
  readonly persistenceWarning = this._persistenceWarning.asReadonly();
  readonly invalidationEvent = this._invalidationEvent.asReadonly();

  readonly currentUser = computed<AuthUser | null>(() => {
    const state = this.state();
    return state.status === 'authenticated' ? state.user : null;
  });
  readonly role = computed<UserRole | null>(() => this.currentUser()?.role ?? null);
  readonly isAuthenticated = computed(() => this.state().status === 'authenticated');

  private session: StoredSession | null = null;
  // Changing this version prevents old requests from modifying a newer session.
  private sessionVersion = 0;
  private readonly cancelAuthRequests$ = new Subject<void>();
  private initializationPromise: Promise<void> | null = null;
  private expirationCheck: Promise<void> | null = null;
  private expirationTimer: ReturnType<typeof setTimeout> | null = null;
  private expirationTimerVersion = 0;

  constructor() {
    const browserWindow = this.document.defaultView;

    this.document.addEventListener('visibilitychange', this.handleVisibilityChange);
    browserWindow?.addEventListener('focus', this.handleWindowFocus);
    browserWindow?.addEventListener('storage', this.handleStorageChange);

    this.destroyRef.onDestroy(() => {
      this.sessionVersion++;
      this.cancelExpirationTimer();
      this.cancelAuthRequests$.next();
      this.cancelAuthRequests$.complete();
      this.document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      browserWindow?.removeEventListener('focus', this.handleWindowFocus);
      browserWindow?.removeEventListener('storage', this.handleStorageChange);
    });
  }

  // Session initialization and restoration
  initialize(): Promise<void> {
    if (this.initializationPromise) return this.initializationPromise;
    if (this.expirationCheck) return this.expirationCheck;
    if (this.state().status !== 'initializing' || this.isLoggingIn()) return Promise.resolve();
    return this.startRestoration();
  }

  retryInitialization(): Promise<void> {
    if (this.initializationPromise) return this.initializationPromise;
    if (this.state().status !== 'unavailable' || this.isLoggingIn()) return Promise.resolve();
    return this.startRestoration();
  }

  private startRestoration(): Promise<void> {
    this.resetSession();
    const version = this.sessionVersion;
    this._state.set({ status: 'initializing' });
    this._persistenceWarning.set(null);

    const operation = Promise.resolve()
      .then(() => this.restoreSession(version))
      .catch((error: unknown) => {
        if (version === this.sessionVersion) {
          this._state.set({ status: 'unavailable', message: this.getRestorationErrorMessage(error) });
        }
      })
      .finally(() => {
        if (this.initializationPromise === operation) this.initializationPromise = null;
      });

    this.initializationPromise = operation;
    return operation;
  }

  private async restoreSession(version: number): Promise<void> {
    if (version !== this.sessionVersion) return;
    const result = this.authStorage.readSession();

    if (result.status === 'error') {
      this._state.set({ status: 'unavailable', message: result.message });
    } else if (result.status === 'found') {
      this.session = result.session;
      await this.verifySession(result.session, version);
    } else {
      this._state.set({ status: 'unauthenticated' });
    }
  }

  private async verifySession(
    session: StoredSession,
    version: number,
    retryOnFailure = false,
  ): Promise<void> {
    try {
      const user = await firstValueFrom(
        this.authApi.getCurrentUser().pipe(
          timeout({ first: this.restorationTimeoutMs }),
          takeUntil(this.cancelAuthRequests$),
        ),
      );
      if (!this.isCurrentSession(session, version)) return;
      if (!user.active) {
        this.invalidateSession('account-deactivated', version);
        return;
      }

      this._invalidationEvent.set(null);
      this._state.set({ status: 'authenticated', user });
      this.scheduleExpirationTimer(session, version);
    } catch (error: unknown) {
      if (!this.isCurrentSession(session, version)) return;
      const reason = this.getSessionRejectionReason(error);
      if (reason) {
        this.invalidateSession(reason, version);
        return;
      }

      this._state.set({ status: 'unavailable', message: this.getRestorationErrorMessage(error) });
      if (retryOnFailure) this.scheduleExpirationTimer(session, version);
    }
  }

  // Login and logout
  async login(credentials: LoginRequest): Promise<AuthUser> {
    if (this.isLoggingIn()) throw new Error('A login request is already in progress.');
    if (this.initializationPromise) throw new Error('Session verification is in progress.');
    if (this.isAuthenticated()) throw new Error('A user is already authenticated.');

    this._isLoggingIn.set(true);
    this._persistenceWarning.set(null);
    this.cancelExpirationTimer();
    this.session = null;
    const version = ++this.sessionVersion;

    try {
      const response = await firstValueFrom(
        this.authApi.login(credentials).pipe(takeUntil(this.cancelAuthRequests$)),
      );
      if (version !== this.sessionVersion) throw new Error('This login request is no longer current.');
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

      this._invalidationEvent.set(null);
      this._state.set({ status: 'authenticated', user: response.user });
      await this.checkSessionExpiration();
      if (!this.isAuthenticated()) {
        throw new Error('The session could not be verified. Please sign in again.');
      }
      return response.user;
    } finally {
      if (version === this.sessionVersion) this._isLoggingIn.set(false);
    }
  }

  logout(): void {
    this.invalidateSession('manual-logout', this.sessionVersion);
  }

  getAccessToken(): string | null {
    const status = this.state().status;
    return status === 'authenticated' || status === 'initializing'
      ? this.session?.accessToken ?? null
      : null;
  }

  getSessionVersion(): number {
    return this.sessionVersion;
  }

  invalidateRejectedSession(reason: RejectedSessionReason, expectedVersion: number): void {
    this.invalidateSession(reason, expectedVersion);
  }

  private resetSession(): void {
    this.sessionVersion++;
    this.cancelExpirationTimer();
    this.cancelAuthRequests$.next();
    this.initializationPromise = null;
    this.expirationCheck = null;
    this.session = null;
    this._isLoggingIn.set(false);
  }

  private invalidateSession(reason: SessionInvalidationReason, expectedVersion: number): void {
    if (expectedVersion !== this.sessionVersion) return;
    if (!this.session && this.state().status === 'unauthenticated' && !this.isLoggingIn()) return;

    this.resetSession();
    const result = this.authStorage.removeSession();
    this._persistenceWarning.set(
      result.success ? null : `${result.message} The current session has ended, ` +
        'but its stored authentication record could not be removed.',
    );
    this._invalidationEvent.set({ reason, storageCleared: result.success });
    this._state.set({ status: 'unauthenticated' });
  }

  // Expiration and browser events
  private readonly handleVisibilityChange = (): void => {
    if (this.document.visibilityState === 'visible') void this.checkSessionExpiration();
  };

  private readonly handleWindowFocus = (): void => {
    void this.checkSessionExpiration();
  };

  private readonly handleStorageChange = (event: StorageEvent): void => {
    if (event.key !== AUTH_SESSION_STORAGE_KEY && event.key !== null) return;
    if (event.newValue === null) {
      this.invalidateSession('missing-authentication', this.sessionVersion);
    } else {
      void this.startRestoration();
    }
  };

  private isCurrentSession(session: StoredSession, version: number): boolean {
    return this.sessionVersion === version && this.session === session;
  }

  private cancelExpirationTimer(): void {
    this.expirationTimerVersion++;
    if (this.expirationTimer !== null) clearTimeout(this.expirationTimer);
    this.expirationTimer = null;
  }

  private scheduleExpirationTimer(session: StoredSession, version: number): void {
    this.cancelExpirationTimer();
    if (!this.isCurrentSession(session, version)) return;

    const expiresAt = Date.parse(session.expiresAt);
    if (!Number.isFinite(expiresAt)) {
      this.invalidateSession('invalid-token', version);
      return;
    }

    const remainingMs = expiresAt - Date.now();
    const delayMs = remainingMs > 0
      ? Math.min(remainingMs, this.maxTimeoutMs)
      : this.expirationRetryDelayMs;
    const timerVersion = this.expirationTimerVersion;
    this.expirationTimer = setTimeout(() => {
      if (timerVersion !== this.expirationTimerVersion) return;
      this.expirationTimer = null;
      void this.checkSessionExpiration();
    }, delayMs);
  }

  private checkSessionExpiration(): Promise<void> {
    if (this.expirationCheck) return this.expirationCheck;
    const status = this.state().status;
    const session = this.session;
    if (!session || (status !== 'authenticated' && status !== 'unavailable')) {
      return Promise.resolve();
    }

    const version = this.sessionVersion;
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
    const operation = this.verifySession(session, version, true).finally(() => {
      if (this.expirationCheck === operation) this.expirationCheck = null;
    });
    this.expirationCheck = operation;
    return operation;
  }

  // Authentication errors
  private getSessionRejectionReason(error: unknown): SessionInvalidationReason | null {
    if (!(error instanceof ApiError) || error.status !== 401) return null;
    const reason = getAuthRejectionReason(error);
    if (reason) return reason;

    const expiresAt = this.session?.expiresAt;
    return expiresAt && Date.parse(expiresAt) <= Date.now()
      ? 'local-expiration'
      : 'missing-authentication';
  }

  private getRestorationErrorMessage(error: unknown): string {
    if (error instanceof TimeoutError) return 'Session verification timed out. Please try again.';
    if (error instanceof ApiError) {
      if (error.status === 0) {
        return 'Unable to connect to the server. Check your connection and try again.';
      }
      if (error.status >= 500) return 'The server is temporarily unavailable. Please try again.';
    }
    return 'Unable to verify your session. Please try again.';
  }
}
