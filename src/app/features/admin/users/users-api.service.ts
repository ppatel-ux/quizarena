import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { AuthUser } from '../../../core/models/auth.models';
import type { NewUser, UserDetails, UserListQuery, UserListResponse } from '../../../core/models/user-management.model';
import { API_BASE_URL } from '../../../core/http/api-base-url.token';

@Service()
export class UsersApiService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);
  private readonly url = this.base + '/users';

  list(params: UserListQuery) {
    return this.http.get<UserListResponse>(this.url, {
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
