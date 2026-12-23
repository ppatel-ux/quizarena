import { isDateString, isRecord } from './api-validation';

export enum UserRole {
  Admin = 'admin',
  Teacher = 'teacher',
  Student = 'student',
}

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  classId: number | null;
  className: string | null;
  createdAt: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse extends StoredSession {
  user: AuthUser;
}

export interface StoredSession {
  accessToken: string;
  expiresAt: string;
}

export function isStoredSession(value: unknown): value is StoredSession {
  return (
    isRecord(value) &&
    typeof value['accessToken'] === 'string' &&
    value['accessToken'].trim().length > 0 &&
    isDateString(value['expiresAt'])
  );
}

export type SessionInvalidationReason =
  | 'manual-logout' // intentional logout
  | 'local-expiration' // expired token in session storage
  | 'server-expiration' // expired token detected by server
  | 'invalid-token' // invalid token detected by server
  | 'account-deactivated' // account deactivated by admin
  | 'missing-authentication'; // no authentication token provided to server

export type RejectedSessionReason = Exclude<
  SessionInvalidationReason,
  'manual-logout' | 'local-expiration'
>;

export type AuthState =
  | { status: 'initializing' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; user: AuthUser }
  | { status: 'unavailable'; message: string };
