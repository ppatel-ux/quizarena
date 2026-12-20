import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import { AssignedExamsResponse, ExamHistoryResponse } from '../../../core/models/assigned-exams.model';

@Service()
export class AssignedExamsApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);
  private readonly context = new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true);

  getAssignedExams(): Observable<AssignedExamsResponse> {
    return this.http.get<AssignedExamsResponse>(`${this.apiBaseUrl}/me/exams`, {
      context: this.context,
    });
  }

  getHistory(params: { page: number; limit: number; sort: string; order: string }) {
    return this.http.get<ExamHistoryResponse>(`${this.apiBaseUrl}/me/attempts`, {
      params,
      context: this.context,
    });
  }
}
