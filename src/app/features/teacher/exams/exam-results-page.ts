import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { debounceTime, finalize, Subscription } from 'rxjs';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { AnswerReviewDialog } from '../../../core/dialogs/answer-review-dialog/answer-review-dialog';
import { ExamAttemptsPage, ExamStats, StudentAttempt } from '../../../core/models/exam-results.model';
import { TeacherExamSummary } from '../../../core/models/teacher-exams.model';
import { TeacherExamsApiService } from './teacher-exams-api.service';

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
  private examRequest?: Subscription;
  private statsRequest?: Subscription;
  private rowsRequest?: Subscription;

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
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe(() => this.loadExam());
    this.filters.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.loadRows(0));
  }

  loadExam() {
    this.examRequest?.unsubscribe();
    this.statsRequest?.unsubscribe();
    this.rowsRequest?.unsubscribe();
    this.exam.set(null);
    this.stats.set(null);
    this.attempts.set(null);
    this.filters.reset({}, { emitEvent: false });
    this.error.set('');
    const id = this.route.snapshot.paramMap.get('examId') ?? '';
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) {
      this.error.set('Invalid exam link.');
      return;
    }
    this.examRequest = this.api
      .getExam(Number(id))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (exam) => {
          if (exam.status !== 'published') {
            this.error.set('Results are available once the exam is published.');
            return;
          }
          this.exam.set(exam);
          this.loadStats();
          this.loadRows(0);
        },
        error: (error: Error) => this.error.set(error.message || 'Could not load this exam.'),
      });
  }

  // Statistics cover the whole exam, independent of the current filters and page.
  loadStats() {
    const exam = this.exam();
    if (!exam) return;
    this.statsRequest?.unsubscribe();
    this.statsError.set('');
    this.statsRequest = this.api
      .getStats(exam.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (stats) => this.stats.set(stats),
        error: (error: Error) => this.statsError.set(error.message || 'Could not load statistics.'),
      });
  }

  changePage(event: PageEvent) {
    this.pageSize = event.pageSize;
    this.loadRows(event.pageIndex);
  }

  loadRows(pageIndex = this.pageIndex) {
    const exam = this.exam();
    if (!exam) return;
    this.rowsRequest?.unsubscribe();
    this.pageIndex = pageIndex;
    this.rowsError.set('');
    this.loadingRows.set(true);
    const filters = this.filters.getRawValue();
    this.rowsRequest = this.api
      .getAttempts(exam.id, {
        ...filters,
        q: filters.q.trim(),
        page: pageIndex + 1,
        limit: this.pageSize,
        sort: this.sort.active,
        order: this.sort.direction,
      })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loadingRows.set(false)),
      )
      .subscribe({
        next: (response) => {
          this.attempts.set(response);
          // A final grade can remove the last student on a filtered page.
          if (pageIndex > 0 && !response.data.length) {
            this.loadRows(Math.max(0, response.meta.totalPages - 1));
          }
        },
        error: (error: Error) => this.rowsError.set(error.message || 'Could not load students.'),
      });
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
    const reviewSubscription = dialog.componentInstance.resultChanged.subscribe(() => {
      this.loadRows();
      this.loadStats();
    });
    const unregister = this.destroyRef.onDestroy(() => reviewSubscription.unsubscribe());
    dialog.afterClosed().subscribe(() => {
      reviewSubscription.unsubscribe();
      unregister();
    });
  }

  duration(seconds: number | null) {
    if (seconds === null) return '—';
    return Math.floor(seconds / 60) + 'm ' + (seconds % 60) + 's';
  }
}
