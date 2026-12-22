import type { AuthUser, UserRole } from './auth.models';
import type { PaginationMeta } from './pagination.model';

export type UserDetails = Pick<AuthUser, 'name' | 'email'>;

export type NewUser = UserDetails & {
  role: UserRole.Student | UserRole.Teacher;
  password: string;
  classId: number | null;
};

export interface UserFormData {
  user: AuthUser | null;
  initialRole: NewUser['role'];
}

export type UserListQuery = {
  q: string;
  role: string;
  classId?: 'none';
  active?: boolean;
  sort: string;
  order: string;
  page: number;
  limit: number;
};

export interface UserListResponse {
  data: AuthUser[];
  meta: PaginationMeta;
}

export interface UserTab {
  label: string;
  role: NewUser['role'] | '';
}
