import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { AuthUser } from '../../../core/models/auth.models';
import { NewUser, UserDetails } from '../../../core/models/user-management.model';
import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import { PaginationMeta } from '../../../core/models/pagination.model';

@Service()
export class UsersApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);
  private readonly url = this.base + '/users';
  private readonly context = new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true);

  list(params: {
    q: string;
    role: string;
    classId?: 'none';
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
