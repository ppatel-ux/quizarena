import { ClassListResponse, parseClassList } from '../../../core/models/class.model';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { map, Observable } from 'rxjs';

import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import type { ExamResult } from '../../../core/models/result.model';
import type { ExamAttemptsPage, ExamStats } from '../../../core/models/exam-results.model';
import {
  TeacherExamDetail,
  TeacherExamListQuery,
  TeacherExamListResponse,
  ExamSaveRequest,
  parseTeacherExamDetail,
  parseTeacherExamList,
} from '../../../core/models/teacher-exams.model';

@Service()
export class TeacherExamsApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL).replace(/\/+$/, '');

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
      .get<unknown>(`${this.apiBaseUrl}/exams`, { params }) // unknown because we want to validate the response before returning it
      // it is validated in the map operator below, and if it is invalid, an error is thrown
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
      .get<unknown>(`${this.apiBaseUrl}/classes`, { params })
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
    );
  }

  getStats(examId: number) {
    return this.http.get<ExamStats>(`${this.apiBaseUrl}/exams/${examId}/stats`);
  }

  getAttempts(examId: number, params: Record<string, string | number>) {
    return this.http.get<ExamAttemptsPage>(`${this.apiBaseUrl}/exams/${examId}/attempts`, {
      params,
    });
  }

  getExam(examId: number): Observable<TeacherExamDetail> {
    return this.http
      .get<unknown>(`${this.apiBaseUrl}/exams/${examId}`)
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

  createExam(request: ExamSaveRequest): Observable<TeacherExamDetail> {
    return this.http
      .post<unknown>(`${this.apiBaseUrl}/exams`, request)
      .pipe(map((response) => this.parseSavedExam(response)));
  }

  updateExam(examId: number, request: ExamSaveRequest): Observable<TeacherExamDetail> {
    return this.http
      .put<unknown>(`${this.apiBaseUrl}/exams/${examId}`, request)
      .pipe(
        map((response) => {
          const exam = this.parseSavedExam(response);
          if (exam.id !== examId) {
            throw new Error('The server returned a different exam after the update.');
          }
          return exam;
        }),
      );
  }

  publishExam(examId: number): Observable<TeacherExamDetail> {
    return this.http
      .post<unknown>(`${this.apiBaseUrl}/exams/${examId}/publish`, null)
      .pipe(
        map((response) => {
          const exam = this.parseSavedExam(response);
          if (exam.id !== examId) {
            throw new Error('The server returned a different exam after publishing.');
          }
          return exam;
        }),
      );
  }

  private parseSavedExam(value: unknown): TeacherExamDetail {
    const exam = parseTeacherExamDetail(value);
    if (!exam) {
      throw new Error('The server returned invalid saved-exam data.');
    }
    return exam;
  }
}
