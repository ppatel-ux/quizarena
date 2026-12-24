import { waitUntil } from '../services/deadline';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  defaultIfEmpty,
  fromEvent,
  merge,
  filter,
  EMPTY,
  timeout,
  TimeoutError,
  Subject,
  takeUntil,
  Observable,
  of,
  catchError,
  finalize,
  shareReplay,
  switchMap,
  map,
  defer,
  exhaustMap,
} from 'rxjs';
import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject, signal, computed } from '@angular/core';

import { AuthApiService } from './auth-api.service';
import { AuthStorageService } from './auth-storage.service';
import { ApiError } from '../models/api-error.model';
import { isStoredSession } from '../models/auth.models';
import type {
  AuthState,
  AuthUser,
  LoginRequest,
  LoginResponse,
  StoredSession,
  SessionInvalidationReason,
} from '../models/auth.models';

@Service()
export class AuthService {
  private readonly authApi = inject(AuthApiService);
  private readonly authStorage = inject(AuthStorageService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);

  private readonly _state = signal<AuthState>({ status: 'initializing' });
  private readonly _isLoggingIn = signal(false);
  private readonly _persistenceWarning = signal<string | null>(null);
  private readonly _invalidationReason = signal<SessionInvalidationReason | null>(null);

  readonly state = this._state.asReadonly();
  readonly isLoggingIn = this._isLoggingIn.asReadonly();
  readonly persistenceWarning = this._persistenceWarning.asReadonly();
  readonly invalidationReason = this._invalidationReason.asReadonly();

  readonly currentUser = computed(() => {
    const state = this.state();
    return state.status === 'authenticated' ? state.user : null;
  });

  private session: StoredSession | null = null;
  // Prevent responses from an old session from affecting a new login.
  private sessionVersion = 0;
  private readonly cancelAuthRequests$ = new Subject<void>();
  private verification: Observable<void> | null = null;
  private readonly expirationDeadline = new Subject<number | null>();

  constructor() {
    const windowRef = this.document.defaultView;
    const focus$ = merge(
      fromEvent(this.document, 'visibilitychange'),
      windowRef ? fromEvent(windowRef, 'focus') : EMPTY,
    ).pipe(filter(() => this.document.visibilityState === 'visible'));
    const deadline$ = this.expirationDeadline.pipe(
      switchMap((time) => (time === null ? EMPTY : waitUntil(time))),
    );
    merge(deadline$, focus$)
      .pipe(
        filter(() => this.isSessionExpired()),
        exhaustMap(() => this.verifySession()),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.destroyRef.onDestroy(() => {
      this.sessionVersion++;
      this.cancelAuthRequests$.next();
      this.cancelAuthRequests$.complete();
    });
  }

  initialize(): Observable<void> {
    if (this.verification) return this.verification; // Already initializing.
    if (this.state().status === 'initializing') return this.restoreSession(); // Already initialized then restore session
    return of(undefined); // returns an observable that emits undefined if the state is not initializing
  }

  refreshCurrentUser(): Observable<void> {
    return this.session ? this.verifySession() : of(undefined);
  }

  retryInitialization(): Observable<void> {
    if (this.verification) return this.verification;
    if (this.state().status !== 'unavailable') return of(undefined);
    return this.session ? this.verifySession() : this.restoreSession();
  }

  private restoreSession(): Observable<void> {
    try {
      this.session = this.authStorage.readSession();
    } catch (error) {
      this._state.set({
        status: 'unavailable',
        message: error instanceof Error ? error.message : 'Unable to access stored session.',
      });
      return of(undefined);
    }

    if (this.session) return this.verifySession(); // Attempt to verify the restored session.

    this._state.set({ status: 'unauthenticated' });
    return of(undefined);
  }

  // Startup, retry and expiration all share the same verification request.
  private verifySession(): Observable<void> {
    if (this.verification) return this.verification;

    this.expirationDeadline.next(null);
    this._state.set({ status: 'initializing' });
    const version = this.sessionVersion;
    const request = this.authApi.getCurrentUser().pipe(
      timeout({ first: 10000 }),
      takeUntil(this.cancelAuthRequests$),
      map((user) => {
        if (version !== this.sessionVersion) return;
        this._invalidationReason.set(null);
        this._state.set({ status: 'authenticated', user });
        this.scheduleExpirationTimer();
      }),
      catchError((error: unknown) => {
        if (version !== this.sessionVersion) return of(undefined);

        // The interceptor handles known token rejection codes. Handle an unlabeled 401 too.
        if (error instanceof ApiError && error.status === 401) {
          const reason = this.isSessionExpired() ? 'local-expiration' : 'missing-authentication';
          this.invalidateSession(reason, version);
          return of(undefined);
        }

        this._state.set({ status: 'unavailable', message: this.getRestorationErrorMessage(error) });
        if (this.isSessionExpired()) this.scheduleExpirationTimer();
        return of(undefined);
      }),
      defaultIfEmpty(undefined),
      finalize(() => {
        if (this.verification === request) this.verification = null;
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.verification = request;
    return request;
  }

  login(credentials: LoginRequest): Observable<AuthUser> {
    return defer(() => {
      if (this.isLoggingIn() || this.state().status !== 'unauthenticated') {
        throw new Error('Sign-in is not available.');
      }

      this._isLoggingIn.set(true);
      this._persistenceWarning.set(null);
      const version = ++this.sessionVersion;

      return this.authApi.login(credentials).pipe(
        takeUntil(this.cancelAuthRequests$),
        switchMap((response) => {
          if (version !== this.sessionVersion)
            throw new Error('This login request is no longer current.');
          return this.acceptLogin(response);
        }),
        finalize(() => {
          if (version === this.sessionVersion) this._isLoggingIn.set(false);
        }),
      );
    });
  }

  private acceptLogin(response: LoginResponse): Observable<AuthUser> {
    if (!isStoredSession(response)) throw new Error('The server returned invalid session data.');

    this.session = {
      accessToken: response.accessToken,
      expiresAt: response.expiresAt,
    };

    if (!this.authStorage.writeSession(this.session)) {
      this._persistenceWarning.set(
        'Unable to save your session. You may need to sign in after a refresh.',
      );
    }

    this._invalidationReason.set(null);
    this._state.set({ status: 'authenticated', user: response.user });

    if (this.isSessionExpired()) {
      // Ask the server if the browser's clock says a newly issued token has expired.
      return this.verifySession().pipe(
        map(() => {
          if (this.state().status !== 'authenticated')
            throw new Error('The session could not be verified. Please sign in again.');
          return response.user;
        }),
      );
    }
    this.scheduleExpirationTimer();
    return of(response.user);
  }

  logout(): void {
    this.invalidateSession('manual-logout', this.sessionVersion);
  }

  getAccessToken(): string | null {
    const status = this.state().status;
    return status === 'authenticated' || status === 'initializing'
      ? (this.session?.accessToken ?? null)
      : null;
  }

  getSessionVersion(): number {
    return this.sessionVersion;
  }

  invalidateSession(reason: SessionInvalidationReason, expectedVersion: number): void {
    if (expectedVersion !== this.sessionVersion) return;

    this.sessionVersion++;
    this.expirationDeadline.next(null);
    this.cancelAuthRequests$.next();
    this.verification = null;
    this.session = null;
    this._isLoggingIn.set(false);

    const removed = this.authStorage.removeSession();
    this._persistenceWarning.set(
      removed ? null : 'Your session has ended, but the stored session could not be removed.',
    );
    this._state.set({ status: 'unauthenticated' });
    this._invalidationReason.set(reason);
  }

  private isSessionExpired(): boolean {
    return this.session !== null && Date.parse(this.session.expiresAt) <= Date.now();
  }

  private scheduleExpirationTimer(): void {
    if (!this.session) return;
    // Recheck in one minute if the server still accepts a locally expired token.
    const expiresAt = Date.parse(this.session.expiresAt);
    this.expirationDeadline.next(expiresAt > Date.now() ? expiresAt : Date.now() + 60_000);
  }

  private getRestorationErrorMessage(error: unknown): string {
    if (error instanceof TimeoutError) return 'Session verification timed out. Please try again.';
    return error instanceof ApiError
      ? error.message
      : 'Unable to verify your session. Please try again.';
  }
}
