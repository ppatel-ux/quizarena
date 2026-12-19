import { HttpClient, HttpContext } from '@angular/common/http';
import { inject, Service } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AuthUser } from '../../../core/auth/models/auth.models';
import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import {
  TeacherClass,
  TeacherClassListResponse,
} from '../../teacher/exams/models/teacher-exams.model';
import { UsersApiService } from '../users/users-api.service';

export type Student = Pick<AuthUser, 'id' | 'name' | 'email' | 'active'>;
export interface ClassDetail extends TeacherClass {
  students: Student[];
}

@Service()
export class ClassesApiService {
  private readonly http = inject(HttpClient);
  private readonly users = inject(UsersApiService);
  private readonly url = inject(API_BASE_URL) + '/classes';
  private readonly context = new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true);

  async list() {
    const classes: TeacherClass[] = [];
    let page = 1;
    while (true) {
      const { data, meta } = await firstValueFrom(
        this.http.get<TeacherClassListResponse>(this.url, {
          params: { page, limit: 100 },
          context: this.context,
        }),
      );
      classes.push(...data);
      if (page >= meta.totalPages) return classes;
      page++;
    }
  }

  async people(role: 'teacher' | 'student') {
    const users: AuthUser[] = [];
    let page = 1;
    while (true) {
      const { data, meta } = await firstValueFrom(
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
      users.push(...data);
      if (page >= meta.totalPages) return users;
      page++;
    }
  }

  get(id: number) {
    return this.http.get<ClassDetail>(this.url + '/' + id, { context: this.context });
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
