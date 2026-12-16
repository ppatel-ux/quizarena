export const USER_ROLES = [
  'admin',
  'teacher',
  'student'
] as const;

export type UserRole = (typeof USER_ROLES)[number];

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthUserResponse {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  active: boolean;
  classId: number | null;
  className: string | null;
  createdAt: string;
}

export interface LoginResponse {
  accessToken: string;
  tokenType: 'Bearer';
  expiresAt: string;
  user: AuthUserResponse;
}