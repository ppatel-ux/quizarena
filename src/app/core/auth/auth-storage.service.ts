import { Service } from '@angular/core';
import { isStoredSession, StoredSession } from '../models/auth.models';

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

  readSession(): StoredSession | null {
    let rawSession: string | null;
    try {
      rawSession = sessionStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    } catch {
      throw new Error('Unable to access stored session.');
    }
    if (rawSession === null) return null;

    try {
      const parsed: unknown = JSON.parse(rawSession);
      if (isStoredSession(parsed)) return parsed;
    } catch {
      // Invalid JSON is handled like any other invalid session data.
    }
    if (!this.removeSession()) {
      throw new Error('Invalid session found, but unable to remove it.');
    }
    return null;
  }

  writeSession(session: StoredSession): boolean {
    try {
      sessionStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(session));
      return true;
    } catch {
      return false;
    }
  }

  removeSession(): boolean {
    try {
      sessionStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
      return true;
    } catch {
      return false;
    }
  }
}
