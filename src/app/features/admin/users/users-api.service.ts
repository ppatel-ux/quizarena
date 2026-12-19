import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { AuthUser, UserRole } from '../../../core/auth/models/auth.models';
import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import { PaginationMeta } from '../../teacher/models/pagination.model';

type UserDetails = Pick<AuthUser, 'name' | 'email'>;
type NewUser = UserDetails & {
  role: UserRole.Student | UserRole.Teacher;
  password: string;
  classId: number | null;
};

@Service()
export class UsersApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);
  private readonly url = this.base + '/users';
  private readonly context = new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true);

  list(params: {
    q: string;
    role: string;
    sort: string;
    order: string;
    page: number;
    limit: number;
  }) {
    return this.http.get<{ data: AuthUser[]; meta: PaginationMeta }>(this.url, {
      params,
      context: this.context,
    });
  }

  classes(page: number) {
    return this.http.get<{ data: Pick<AuthUser, 'id' | 'name'>[]; meta: PaginationMeta }>(
      this.base + '/classes',
      {
        params: { page, limit: 100 },
        context: this.context,
      },
    );
  }

  create(user: NewUser) {
    return this.http.post<AuthUser>(this.url, user, { context: this.context });
  }

  update(id: number, user: UserDetails) {
    return this.http.patch<AuthUser>(this.url + '/' + id, user, { context: this.context });
  }

  changeStatus(user: AuthUser) {
    const action = user.active ? 'deactivate' : 'reactivate';
    return this.http.post<AuthUser>(this.url + '/' + user.id + '/' + action, null, {
      context: this.context,
    });
  }
}
