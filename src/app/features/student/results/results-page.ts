import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, EMPTY, Subject, switchMap, tap } from 'rxjs';
import { ApiError } from '../../../core/models/api-error.model';
import { parsePositiveInteger } from '../../../core/models/api-validation';
import { canViewExamResult, findExamForAttempt } from '../../../core/models/assigned-exams.model';
import { AttemptQuestion } from '../../../core/models/question.models';
import { AssignedExamsApiService } from '../assigned-exams/assigned-exams-api.service';
import { QuestionRenderer } from '../exam-attempt/question-renderer/question-renderer';
import { StudentExamAttemptApiService } from '../exam-attempt/student-exam-attempt-api.service';
import { ExamResult, ResultQuestion } from '../../../core/models/result.model';

@Component({
  selector: 'app-results-page',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatExpansionModule,
    MatProgressSpinnerModule,
    QuestionRenderer,
  ],
  templateUrl: './results-page.html',
  styleUrl: './results-page.scss',
})
export class ResultsPage {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(StudentExamAttemptApiService);
  private readonly assignedExamsApi = inject(AssignedExamsApiService);
  private readonly loadRequests = new Subject<void>();

  readonly result = signal<ExamResult | null>(null);
  readonly error = signal('');
  readonly releaseAt = signal<string | null>(null);
  readonly outcomes = {
    correct: 'Correct',
    wrong: 'Incorrect',
    unanswered: 'Unanswered',
    'pending-review': 'Pending review',
    'manually-marked': 'Manually marked',
  };

  constructor() {
    this.loadRequests
      .pipe(switchMap(() => this.fetchResult()), takeUntilDestroyed())
      .subscribe();
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(() => this.load());
  }

  load() {
    this.loadRequests.next();
  }

  private fetchResult() {
    this.result.set(null);
    this.error.set('');
    this.releaseAt.set(null);
    const attemptId = parsePositiveInteger(this.route.snapshot.paramMap.get('attemptId'));
    if (attemptId === null) {
      this.error.set('This result link is invalid.');
      return EMPTY;
    }

    return this.assignedExamsApi
      .getAssignedExams()
      .pipe(
        switchMap((response) => {
          const exam = findExamForAttempt(response.data, attemptId);
          if (!exam) {
            this.error.set('This result was not found or you do not have access to it.');
            return EMPTY;
          }
          if (exam.attempt?.status !== 'submitted') {
            this.error.set('Results are available after you submit the exam and it closes.');
            return EMPTY;
          }
          if (!canViewExamResult(exam)) {
            this.releaseAt.set(exam.closesAt);
            return EMPTY;
          }
          return this.api.getResult(attemptId);
        }),
        tap((result) => {
          if (result?.attemptId !== attemptId || !Array.isArray(result.questions)) {
            this.error.set('The server returned an unexpected result.');
            return;
          }
          this.result.set(result);
        }),
        catchError((error: ApiError) => {
          if (error.status === 403 || error.status === 404) {
            this.error.set('This result was not found or you do not have access to it.');
          } else if (error.code === 'RESULT_NOT_AVAILABLE') {
            this.error.set('Results are available after you submit the exam and it closes.');
          } else {
            this.error.set(error.message || 'Could not load the result.');
          }
          return EMPTY;
        }),
      );
  }

  duration(seconds: number) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return [hours, minutes, seconds % 60].map((value) => String(value).padStart(2, '0')).join(':');
  }

  // The attempt renderer expects id, while the result API uses questionId.
  question(item: ResultQuestion): AttemptQuestion {
    const { questionId: id, number, text, marks, type } = item;
    if (type === 'single' || type === 'multiple') {
      return { id, number, text, marks, type, options: item.options ?? [] };
    }
    return { id, number, text, marks, type };
  }

  answers(item: ResultQuestion, source: 'student' | 'correct'): string[] {
    if (item.type === 'text') {
      if (source === 'correct') return item.correctAnswer.acceptedAnswers ?? [];
      const text = item.yourAnswer?.text;
      return text?.trim() ? [text] : [];
    }

    const answer = source === 'student' ? item.yourAnswer : item.correctAnswer;
    if (!answer) return [];
    if (item.type === 'truefalse') {
      if (answer.value == null) return [];
      return [answer.value ? 'True' : 'False'];
    }
    return (item.options ?? [])
      .filter((option) => answer.optionIds?.includes(option.id))
      .map((option) => option.text);
  }
}
