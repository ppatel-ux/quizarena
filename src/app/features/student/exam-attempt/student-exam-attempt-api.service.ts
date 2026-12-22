import { HttpClient } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { Observable } from 'rxjs';

import type { ExamResult } from '../../../core/models/result.model';
import type { AssignedExamDetailResponse } from '../../../core/models/assigned-exams.model';
import { API_BASE_URL } from '../../../core/http/api-base-url.token';
import {
  AttemptSubmissionResponse,
  AttemptSubmissionRequest,
  StudentAttemptResponse,
} from '../../../core/models/exam-attempt.model';

@Service()
export class StudentExamAttemptApiService {
  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = inject(API_BASE_URL);

  startExam(examId: number): Observable<StudentAttemptResponse> {
    return this.http.post<StudentAttemptResponse>(
      `${this.apiBaseUrl}/exams/${examId}/start`,
      null,
    );
  }

  getAttempt(attemptId: number): Observable<StudentAttemptResponse> {
    return this.http.get<StudentAttemptResponse>(`${this.apiBaseUrl}/attempts/${attemptId}`);
  }

  submitAttempt(
    attemptId: number,
    request: AttemptSubmissionRequest,
  ): Observable<AttemptSubmissionResponse> {
    return this.http.post<AttemptSubmissionResponse>(
      `${this.apiBaseUrl}/attempts/${attemptId}/submit`,
      request,
    );
  }

  getResult(attemptId: number): Observable<ExamResult> {
    return this.http.get<ExamResult>(this.apiBaseUrl + '/attempts/' + attemptId + '/result');
  }

  getStudentExam(examId: number): Observable<AssignedExamDetailResponse> {
    return this.http.get<AssignedExamDetailResponse>(`${this.apiBaseUrl}/me/exams/${examId}`);
  }
}
