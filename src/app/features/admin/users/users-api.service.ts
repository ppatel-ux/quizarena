import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { AuthUser } from '../../../core/models/auth.models';
import { NewUser, UserDetails } from '../../../core/models/user-management.model';
import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { PaginationMeta } from '../../../core/models/pagination.model';

@Service()
export class UsersApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);
  private readonly url = this.base + '/users';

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
    });
  }

  create(user: NewUser) {
    return this.http.post<AuthUser>(this.url, user);
  }

  update(id: number, user: UserDetails) {
    return this.http.patch<AuthUser>(this.url + '/' + id, user);
  }

  changeStatus(user: AuthUser) {
    const action = user.active ? 'deactivate' : 'reactivate';
    return this.http.post<AuthUser>(this.url + '/' + user.id + '/' + action, null);
  }
}
