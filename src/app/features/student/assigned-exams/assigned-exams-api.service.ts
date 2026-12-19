import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import { AssignedExamsResponse } from './models/assigned-exams.model';

@Service()
export class AssignedExamsApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  getAssignedExams(): Observable<AssignedExamsResponse> {
    return this.http.get<AssignedExamsResponse>(`${this.apiBaseUrl}/me/exams`, {
      context: new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true),
    });
  }
}
