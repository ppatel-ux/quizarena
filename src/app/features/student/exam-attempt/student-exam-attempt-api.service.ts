import { HttpClient, HttpContext } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';

import type { ExamResult } from '../../../core/models/result.model';
import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_LOADING } from '../../../core/http/loading.interceptor';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import {
  AttemptSubmissionResponse,
  AttemptSubmissionRequest,
  StudentAttemptResponse,
  StudentExamDetailResponse,
} from '../../../core/models/exam-attempt.model';

@Service()
export class StudentExamAttemptApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  startExam(examId: number): Observable<StudentAttemptResponse> {
    return this.http.post<StudentAttemptResponse>(
      `${this.apiBaseUrl}/exams/${examId}/start`,
      null,
      { context: this.createRequestContext() },
    );
  }

  getAttempt(
    attemptId: number,
    options: { readonly background?: boolean } = {},
  ): Observable<StudentAttemptResponse> {
    return this.http.get<StudentAttemptResponse>(`${this.apiBaseUrl}/attempts/${attemptId}`, {
      context: this.createRequestContext(options.background === true),
    });
  }

  submitAttempt(
    attemptId: number,
    request: AttemptSubmissionRequest,
  ): Observable<AttemptSubmissionResponse> {
    return this.http.post<AttemptSubmissionResponse>(
      `${this.apiBaseUrl}/attempts/${attemptId}/submit`,
      request,
      { context: this.createRequestContext(true) },
    );
  }

  getResult(attemptId: number): Observable<ExamResult> {
    return this.http.get<ExamResult>(this.apiBaseUrl + '/attempts/' + attemptId + '/result', {
      context: this.createRequestContext(),
    });
  }

  getStudentExam(examId: number): Observable<StudentExamDetailResponse> {
    return this.http.get<StudentExamDetailResponse>(`${this.apiBaseUrl}/me/exams/${examId}`, {
      context: this.createRequestContext(),
    });
  }

  
  private createRequestContext(background = false): HttpContext {
    const context = new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true);
    if (background) {
      context.set(SKIP_GLOBAL_LOADING, true);
    }
    return context;
  }
}
