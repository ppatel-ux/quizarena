import type { AuthUser, UserRole } from './auth.models';

export type UserDetails = Pick<AuthUser, 'name' | 'email'>;

export type NewUser = UserDetails & {
  role: UserRole.Student | UserRole.Teacher;
  password: string;
  classId: number | null;
};
