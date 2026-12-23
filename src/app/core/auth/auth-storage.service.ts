import { Service } from '@angular/core';
import { isRecord, isDateString } from '../models/api-validation';
import type { SessionReadResult, SessionStorageResult, StoredSession } from '../models/auth.models';

const AUTH_SESSION_STORAGE_KEY = 'quizarena:auth:session';

@Service()
export class AuthStorageService {
  constructor() {
    // Clear the old shared login record when upgrading to per-tab authentication.
    try {
      localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    } catch {
      // Access to legacy storage is optional.
    }
  }

  readSession(): SessionReadResult {
    let rawSession: string | null;
    try {
      rawSession = sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    } catch {
      return { status: 'error', message: 'Unable to access stored session.' };
    }
    if (rawSession === null) return { status: 'missing' };

    try {
      const parsed: unknown = JSON.parse(rawSession);
      if (this.isStoredSession(parsed)) {
        const { accessToken, expiresAt } = parsed;
        return { status: 'found', session: { accessToken, expiresAt } };
      }
    } catch {
      // Invalid JSON is handled like any other invalid session data.
    }
    return this.removeInvalidSession();
  }

  writeSession(session: StoredSession): SessionStorageResult {
    if (!this.isStoredSession(session)) {
      return { success: false, message: 'Invalid session data.' };
    }

    const { accessToken, expiresAt } = session;
    try {
      sessionStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify({ accessToken, expiresAt }));
      return { success: true };
    } catch {
      return { success: false, message: 'Unable to persist authentication session.' };
    }
  }

  removeSession(): SessionStorageResult {
    try {
      sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      return { success: true };
    } catch {
      return { success: false, message: 'Unable to remove authentication session.' };
    }
  }

  private isStoredSession(value: unknown): value is StoredSession {
    return isRecord(value) &&
      typeof value['accessToken'] === 'string' &&
      value['accessToken'].trim().length > 0 &&
      isDateString(value['expiresAt']);
  }

  private removeInvalidSession(): SessionReadResult {
    const result = this.removeSession();
    return result.success
      ? { status: 'invalid' }
      : { status: 'error', message: 'Invalid session found, but unable to remove it.' };
  }
}
