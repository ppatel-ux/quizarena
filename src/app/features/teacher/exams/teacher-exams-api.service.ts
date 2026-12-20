import { ClassListResponse, parseClassList } from '../../../core/models/class.model';
import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { map, Observable } from 'rxjs';

import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import type { ExamResult } from '../../../core/models/result.model';
import type { ExamAttemptsPage, ExamStats } from '../../../core/models/exam-results.model';
import {
  TeacherExamDetail,
  TeacherExamListQuery,
  TeacherExamListResponse,
  TeacherExamMutation,
  parseTeacherExamDetail,
  parseTeacherExamList,
} from '../../../core/models/teacher-exams.model';

@Service()
export class TeacherExamsApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL).replace(/\/+$/, '');
  private readonly context = new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true);

  getExams(query: TeacherExamListQuery): Observable<TeacherExamListResponse> {
    let params = new HttpParams()
      .set('page', query.page)
      .set('limit', query.limit)
      .set('status', query.status)
      .set('sort', query.sort)
      .set('order', query.order);
    if (query.q) {
      params = params.set('q', query.q);
    }
    if (query.state) {
      params = params.set('state', query.state);
    }
    if (query.classId !== null) {
      params = params.set('classId', query.classId);
    }

    return this.http
      .get<unknown>(`${this.apiBaseUrl}/exams`, { params, context: this.context })
      .pipe(
        map((response) => {
          const parsed = parseTeacherExamList(response);
          if (!parsed) {
            throw new Error('The server returned an invalid exam-list response.');
          }
          return parsed;
        }),
      );
  }

  getClasses(): Observable<ClassListResponse> {
    const params = new HttpParams().set('page', 1).set('limit', 100).set('sort', 'name').set('order', 'asc');
    return this.http
      .get<unknown>(`${this.apiBaseUrl}/classes`, { params, context: this.context })
      .pipe(
        map((response) => {
          const parsed = parseClassList(response);
          if (!parsed) {
            throw new Error('The server returned an invalid class-list response.');
          }
          return parsed;
        }),
      );
  }

  awardMarks(attemptId: number, questionId: number, marksAwarded: number) {
    return this.http.patch<ExamResult>(
      `${this.apiBaseUrl}/attempts/${attemptId}/answers/${questionId}/marks`,
      { marksAwarded },
      { context: this.context },
    );
  }

  getStats(examId: number) {
    return this.http.get<ExamStats>(`${this.apiBaseUrl}/exams/${examId}/stats`, {
      context: this.context,
    });
  }

  getAttempts(examId: number, params: Record<string, string | number>) {
    return this.http.get<ExamAttemptsPage>(`${this.apiBaseUrl}/exams/${examId}/attempts`, {
      params,
      context: this.context,
    });
  }

  getExam(examId: number): Observable<TeacherExamDetail> {
    return this.http
      .get<unknown>(`${this.apiBaseUrl}/exams/${examId}`, { context: this.context })
      .pipe(
        map((response) => {
          const exam = parseTeacherExamDetail(response);
          if (!exam || exam.id !== examId) {
            throw new Error('The server returned invalid exam details.');
          }
          return exam;
        }),
      );
  }

  createExam(request: TeacherExamMutation): Observable<TeacherExamDetail> {
    return this.http
      .post<unknown>(`${this.apiBaseUrl}/exams`, request, { context: this.context })
      .pipe(map((response) => this.parseExamMutationResponse(response)));
  }

  updateExam(examId: number, request: TeacherExamMutation): Observable<TeacherExamDetail> {
    return this.http
      .put<unknown>(`${this.apiBaseUrl}/exams/${examId}`, request, { context: this.context })
      .pipe(
        map((response) => {
          const exam = this.parseExamMutationResponse(response);
          if (exam.id !== examId) {
            throw new Error('The server returned a different exam after the update.');
          }
          return exam;
        }),
      );
  }

  publishExam(examId: number): Observable<TeacherExamDetail> {
    return this.http
      .post<unknown>(`${this.apiBaseUrl}/exams/${examId}/publish`, null, {
        context: this.context,
      })
      .pipe(
        map((response) => {
          const exam = this.parseExamMutationResponse(response);
          if (exam.id !== examId) {
            throw new Error('The server returned a different exam after publishing.');
          }
          return exam;
        }),
      );
  }

  private parseExamMutationResponse(value: unknown): TeacherExamDetail {
    const exam = parseTeacherExamDetail(value);
    if (!exam) {
      throw new Error('The server returned invalid saved-exam data.');
    }
    return exam;
  }
}
