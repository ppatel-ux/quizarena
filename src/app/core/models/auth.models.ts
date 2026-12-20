export enum UserRole {
  Admin = 'admin',
  Teacher = 'teacher',
  Student = 'student'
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

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresAt: string;
  user: AuthUser;
}

export interface StoredSession {
  accessToken: string;
  expiresAt: string;
}

export type SessionInvalidationReason =
  | 'manual-logout' // intentional logout
  | 'local-expiration' // expired token in local storage
  | 'server-expiration' // expired token detected by server
  | 'invalid-token' // invalid token detected by server
  | 'account-deactivated' // account deactivated by admin
  | 'missing-authentication'; // no authentication token provided to server

export interface SessionInvalidationEvent {
  readonly reason: SessionInvalidationReason;
  readonly storageCleared: boolean;
}

export type AuthState =
  | { status: 'initializing' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; user: AuthUser }
  | { status: 'unavailable'; message: string };
