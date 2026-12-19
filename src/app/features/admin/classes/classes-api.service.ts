import { HttpClient, HttpContext } from '@angular/common/http';
import { DestroyRef, inject, Service } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, map, Observable, of, retry, throwError } from 'rxjs';
import { ApiError } from '../../../core/models/api-error.model';
import { AuthUser } from '../../../core/auth/models/auth.models';
import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import {
  ClassSummary,
  parseClassList,
} from '../../../shared/models/class.model';
import { PaginationMeta } from '../../../shared/models/pagination.model';
import { UsersApiService } from '../users/users-api.service';

export type Student = Pick<AuthUser, 'id' | 'name' | 'email' | 'active'>;
export interface ClassDetail extends ClassSummary {
  students: Student[];
}

@Service()
export class ClassesApiService {
  private readonly http = inject(HttpClient);
  private readonly users = inject(UsersApiService);
  private readonly url = inject(API_BASE_URL) + '/classes';
  private readonly context = new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true);

  list(destroyRef: DestroyRef): Promise<ClassSummary[]> {
    return this.loadPages(destroyRef, (page) =>
      this.http.get<unknown>(this.url, {
        params: { page, limit: 100 },
        context: this.context,
      }).pipe(
        map((response) => {
          const parsed = parseClassList(response);
          if (!parsed) throw new Error('The server returned an invalid class list.');
          return parsed;
        }),
      ),
    );
  }

  people(role: 'teacher' | 'student', destroyRef: DestroyRef): Promise<AuthUser[]> {
    return this.loadPages(destroyRef, (page) =>
      this.users.list({
        role,
        q: '',
        sort: 'name',
        order: 'asc',
        page,
        limit: 100,
        ...(role === 'student' ? { classId: 'none' as const } : {}),
      }),
    );
  }

  private async loadPages<T>(
    destroyRef: DestroyRef,
    getPage: (page: number) => Observable<{ data: readonly T[]; meta: PaginationMeta }>,
  ): Promise<T[]> {
    const items: T[] = [];
    let page = 1;
    while (true) {
      const response = await firstValueFrom(
        getPage(page).pipe(this.retryRead(), takeUntilDestroyed(destroyRef)),
      );
      items.push(...response.data);
      if (page >= response.meta.totalPages) return items;
      page++;
    }
  }

  get(id: number) {
    return this.http.get<ClassDetail>(this.url + '/' + id, { context: this.context }).pipe(this.retryRead());
  }

  // Retry a temporary failure on the individual read, never a mutation.
  private retryRead<T>() {
    return retry<T>({
      count: 1,
      delay: (error: unknown) => error instanceof ApiError && error.status >= 500
        ? of(null)
        : throwError(() => error),
    });
  }

  create(name: string) {
    return this.http.post<ClassDetail>(this.url, { name }, { context: this.context });
  }

  assignTeachers(id: number, teacherIds: number[]) {
    return this.http.patch<ClassDetail>(
      this.url + '/' + id,
      { teacherIds },
      { context: this.context },
    );
  }

  addStudent(id: number, studentId: number) {
    return this.http.post<ClassDetail>(
      this.url + '/' + id + '/students',
      { studentId },
      { context: this.context },
    );
  }

  removeStudent(id: number, studentId: number) {
    return this.http.delete<ClassDetail>(this.url + '/' + id + '/students/' + studentId, {
      context: this.context,
    });
  }
}
