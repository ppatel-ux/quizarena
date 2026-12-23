import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { outputToObservable, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, debounceTime, EMPTY, finalize, Subject, switchMap, takeUntil, tap } from 'rxjs';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { AnswerReviewDialog } from '../../../core/dialogs/answer-review-dialog/answer-review-dialog';
import { ExamAttemptsPage, ExamStats, StudentAttempt } from '../../../core/models/exam-results.model';
import { TeacherExamSummary } from '../../../core/models/teacher-exams.model';
import { TeacherExamsApiService } from './teacher-exams-api.service';
import { parsePositiveInteger } from '../../../core/models/api-validation';

@Component({
  selector: 'app-exam-results-page',
  imports: [
    DatePipe,
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSortModule,
  ],
  templateUrl: './exam-results-page.html',
  styleUrl: './exam-results-page.scss',
})
export class ExamResultsPage {
  private readonly api = inject(TeacherExamsApiService);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly examRequests = new Subject<void>();
  private readonly statsRequests = new Subject<number | null>();
  private readonly rowsRequests = new Subject<number | null>();
  private readonly reviewDialogs = new Subject<MatDialogRef<AnswerReviewDialog, void>>();

  readonly exam = signal<TeacherExamSummary | null>(null);
  readonly stats = signal<ExamStats | null>(null);
  readonly attempts = signal<ExamAttemptsPage | null>(null);
  readonly error = signal('');
  readonly statsError = signal('');
  readonly rowsError = signal('');
  readonly loadingRows = signal(false);

  readonly filters = inject(FormBuilder).nonNullable.group({
    q: '',
    classId: '',
    status: '',
    resultStatus: '',
    passed: '',
  });
  readonly statuses = {
    'not-started': 'Not started',
    'in-progress': 'In progress',
    submitted: 'Submitted',
  };
  sort: Sort = { active: 'name', direction: 'asc' };
  pageIndex = 0;
  pageSize = 10;

  constructor() {
    // Each stream cancels its previous request when a new request arrives.
    this.statsRequests
      .pipe(switchMap((id) => (id === null ? EMPTY : this.fetchStats(id))), takeUntilDestroyed())
      .subscribe((stats) => this.stats.set(stats));
    this.rowsRequests
      .pipe(
        switchMap((pageIndex) => (pageIndex === null ? EMPTY : this.fetchRows(pageIndex))),
        takeUntilDestroyed(),
      )
      .subscribe();
    this.examRequests
      .pipe(switchMap(() => this.fetchExam()), takeUntilDestroyed())
      .subscribe((exam) => {
        if (exam.status !== 'published') {
          this.error.set('Results are available once the exam is published.');
          return;
        }
        this.exam.set(exam);
        this.loadStats();
        this.loadRows(0);
      });
    this.reviewDialogs
      .pipe(
        switchMap((dialog) =>
          outputToObservable(dialog.componentInstance.resultChanged).pipe(takeUntil(dialog.afterClosed())),
        ),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.loadRows();
        this.loadStats();
      });
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(() => this.loadExam());
    this.filters.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.loadRows(0));
  }

  loadExam() {
    this.examRequests.next();
  }

  private fetchExam() {
    // Cancel pending statistics and table requests when the exam changes.
    this.statsRequests.next(null);
    this.rowsRequests.next(null);
    this.exam.set(null);
    this.stats.set(null);
    this.attempts.set(null);
    this.filters.reset({}, { emitEvent: false });
    this.error.set('');
    const examId = parsePositiveInteger(this.route.snapshot.paramMap.get('examId'));
    if (examId === null) {
      this.error.set('Invalid exam link.');
      return EMPTY;
    }
    return this.api
      .getExam(examId)
      .pipe(
        catchError((error: Error) => {
          this.error.set(error.message || 'Could not load this exam.');
          return EMPTY;
        }),
      );
  }

  // Statistics cover the whole exam, independent of the current filters and page.
  loadStats() {
    const exam = this.exam();
    if (!exam) return;
    this.statsRequests.next(exam.id);
  }

  private fetchStats(examId: number) {
    this.statsError.set('');
    return this.api.getStats(examId).pipe(
      catchError((error: Error) => {
        this.statsError.set(error.message || 'Could not load statistics.');
        return EMPTY;
      }),
    );
  }

  changePage(event: PageEvent) {
    this.pageSize = event.pageSize;
    this.loadRows(event.pageIndex);
  }

  loadRows(pageIndex = this.pageIndex) {
    if (this.exam()) this.rowsRequests.next(pageIndex);
  }

  private fetchRows(pageIndex: number) {
    const exam = this.exam();
    if (!exam) return EMPTY;
    this.pageIndex = pageIndex;
    this.rowsError.set('');
    this.loadingRows.set(true);
    const filters = this.filters.getRawValue();
    return this.api
      .getAttempts(exam.id, {
        ...filters,
        q: filters.q.trim(),
        page: pageIndex + 1,
        limit: this.pageSize,
        sort: this.sort.active,
        order: this.sort.direction,
      })
      .pipe(
        tap((response) => {
          this.attempts.set(response);
          // A final grade can remove the last student on a filtered page.
          if (pageIndex > 0 && !response.data.length) {
            this.loadRows(Math.max(0, response.meta.totalPages - 1));
          }
        }),
        catchError((error: Error) => {
          this.rowsError.set(error.message || 'Could not load students.');
          return EMPTY;
        }),
        finalize(() => this.loadingRows.set(false)),
      );
  }

  review(row: StudentAttempt) {
    if (!row.attemptId || row.resultStatus !== 'pending-review') return;
    const dialog = closeDialogOnDestroy(
      this.dialog.open<AnswerReviewDialog, StudentAttempt, void>(AnswerReviewDialog, {
        data: row,
        width: '620px',
        maxWidth: '94vw',
        autoFocus: 'dialog',
      }),
      this.destroyRef,
    );
    this.reviewDialogs.next(dialog);
  }

  duration(seconds: number | null) {
    if (seconds === null) return '—';
    return Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's';
  }
}
