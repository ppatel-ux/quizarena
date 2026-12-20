import { Service } from '@angular/core';
import { StoredSession } from '../models/auth.models';

export const AUTH_SESSION_STORAGE_KEY = 'quizarena:auth:session';

type SessionReadResult =
  | { status: 'found'; session: StoredSession }
  | { status: 'missing' }
  | { status: 'invalid' }
  | { status: 'error'; message: string };

type SessionStorageResult =
  | { success: true }
  | { success: false; message: string };

@Service()
export class AuthStorageService {
  private readonly storageKey = AUTH_SESSION_STORAGE_KEY;

  readSession(): SessionReadResult {
    let rawSession: string | null;

    try {
      rawSession = localStorage.getItem(this.storageKey);
    } catch {
      return {
        status: 'error',
        message: 'Unable to access stored session.'
      };
    }

    if (rawSession === null) {
      return { status: 'missing' };
    }

    let parsedSession: unknown;
    try {
      parsedSession = JSON.parse(rawSession);
    } catch {
      return this.removeInvalidSession();
    }

    if (!this.isStoredSession(parsedSession)) {
      return this.removeInvalidSession();
    }

    return {
      status: 'found',
      session: {
        accessToken: parsedSession.accessToken,
        expiresAt: parsedSession.expiresAt
      }
    };
  }

  writeSession(session: StoredSession): SessionStorageResult {
    if (!this.isStoredSession(session)) {
      return {
        success: false,
        message: 'Invalid session data.'
      };
    }

    const storedSession: StoredSession = {
      accessToken: session.accessToken,
      expiresAt: session.expiresAt
    };

    try {
      localStorage.setItem(
        this.storageKey,
        JSON.stringify(storedSession)
      );

      return { success: true };
    } catch {
      return {
        success: false,
        message: 'Unable to persist authentication session.'
      };
    }
  }

  removeSession(): SessionStorageResult {
    try {
      // Preserve unrelated local-storage entries.
      localStorage.removeItem(this.storageKey);

      return { success: true };
    } catch {
      return {
        success: false,
        message: 'Unable to remove authentication session.'
      };
    }
  }

  private isStoredSession(value: unknown): value is StoredSession {
    return (
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      'accessToken' in value &&
      typeof value.accessToken === 'string' &&
      value.accessToken.trim().length > 0 &&
      'expiresAt' in value &&
      typeof value.expiresAt === 'string' &&
      Number.isFinite(Date.parse(value.expiresAt))
    );
  }

  private removeInvalidSession(): SessionReadResult {
    const result = this.removeSession();

    if (!result.success) {
      return {
        status: 'error',
        message: 'Invalid session found, but unable to remove it.'
      };
    }

    return { status: 'invalid' };
  }
}