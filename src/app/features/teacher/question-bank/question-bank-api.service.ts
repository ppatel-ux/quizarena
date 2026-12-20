import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { map, Observable, of, shareReplay, tap } from 'rxjs';

import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import { SKIP_GLOBAL_NOTIFICATIONS } from '../../../core/http/notification-context.token';
import {
  QuestionListQuery,
  QuestionListResponse,
  QuestionMutation,
  QuestionSubject,
  TeacherQuestion,
  parseQuestionListResponse,
  parseQuestionSubjects,
  parseTeacherQuestion,
} from '../../../core/models/question-bank.model';

@Service()
export class QuestionBankApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);
  private readonly context = new HttpContext().set(SKIP_GLOBAL_NOTIFICATIONS, true);

  private subjects: readonly QuestionSubject[] | null = null;
  private readonly subjects$ = this.loadSubjects().pipe(
    tap((subjects) => this.subjects = subjects),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  getSubjects(): Observable<readonly QuestionSubject[]> {
    return this.subjects ? of(this.subjects) : this.subjects$;
  }

  private loadSubjects() {
    return this.http
      .get<unknown>(`${this.apiBaseUrl}/subjects`, { context: this.context })
      .pipe(
        map((response) => {
          const subjects = parseQuestionSubjects(response);
          if (!subjects) {
            throw new Error('The server returned an invalid question-subject list.');
          }
          return subjects;
        }),
      );
  }

  getQuestions(query: QuestionListQuery): Observable<QuestionListResponse> {
    let params = new HttpParams()
      .set('page', query.page)
      .set('limit', query.limit)
      .set('status', query.status)
      .set('sort', query.sort)
      .set('order', query.order);
    if (query.q) {
      params = params.set('q', query.q);
    }
    if (query.subjectId !== null) {
      params = params.set('subjectId', query.subjectId);
    }
    if (query.topic) {
      params = params.set('topic', query.topic);
    }
    if (query.difficulty) {
      params = params.set('difficulty', query.difficulty);
    }
    if (query.type) {
      params = params.set('type', query.type);
    }

    return this.http
      .get<unknown>(`${this.apiBaseUrl}/questions`, {
        params,
        context: this.context,
      })
      .pipe(
        map((response) => {
          const parsed = parseQuestionListResponse(response);
          if (!parsed) {
            throw new Error('The server returned an invalid question-list response.');
          }
          return parsed;
        }),
      );
  }

  getQuestion(questionId: number): Observable<TeacherQuestion> {
    return this.http
      .get<unknown>(`${this.apiBaseUrl}/questions/${questionId}`, { context: this.context })
      .pipe(
        map((response) => {
          const question = parseTeacherQuestion(response);
          if (!question || question.id !== questionId) {
            throw new Error('The server returned invalid question data.');
          }
          return question;
        }),
      );
  }

  createQuestion(request: QuestionMutation): Observable<TeacherQuestion> {
    return this.http
      .post<unknown>(`${this.apiBaseUrl}/questions`, request, { context: this.context })
      .pipe(map((response) => this.parseMutationResponse(response)));
  }

  updateQuestion(questionId: number, request: QuestionMutation): Observable<TeacherQuestion> {
    return this.http
      .put<unknown>(`${this.apiBaseUrl}/questions/${questionId}`, request, {
        context: this.context,
      })
      .pipe(
        map((response) => {
          const question = this.parseMutationResponse(response);
          if (question.id !== questionId) {
            throw new Error('The server returned a different question after the update.');
          }
          return question;
        }),
      );
  }

  archiveQuestion(questionId: number): Observable<TeacherQuestion> {
    return this.http
      .post<unknown>(`${this.apiBaseUrl}/questions/${questionId}/archive`, {}, {
        context: this.context,
      })
      .pipe(
        map((response) => {
          const question = this.parseMutationResponse(response);
          if (question.id !== questionId || question.status !== 'archived') {
            throw new Error('The server did not confirm the question archive.');
          }
          return question;
        }),
      );
  }

  unarchiveQuestion(questionId: number): Observable<TeacherQuestion> {
    return this.http
      .post<unknown>(`${this.apiBaseUrl}/questions/${questionId}/unarchive`, {}, {
        context: this.context,
      })
      .pipe(
        map((response) => {
          const question = this.parseMutationResponse(response);
          if (question.id !== questionId || question.status !== 'active') {
            throw new Error('The server did not confirm the question restoration.');
          }
          return question;
        }),
      );
  }

  deleteQuestion(questionId: number): Observable<void> {
    return this.http.delete<void>(`${this.apiBaseUrl}/questions/${questionId}`, {
      context: this.context,
    });
  }

  private parseMutationResponse(value: unknown): TeacherQuestion {
    const question = parseTeacherQuestion(value);
    if (!question) {
      throw new Error('The server returned invalid saved-question data.');
    }
    return question;
  }
}
