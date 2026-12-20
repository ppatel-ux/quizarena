import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSortModule, Sort } from '@angular/material/sort';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { ApiError } from '../../../core/models/api-error.model';
import { ExamHistoryResponse } from '../../../core/models/assigned-exams.model';
import { AssignedExamsApiService } from '../assigned-exams/assigned-exams-api.service';

@Component({
  selector: 'app-history-page',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSortModule,
  ],
  templateUrl: './history-page.html',
  styleUrl: './history-page.scss',
})
export class HistoryPage {
  private readonly api = inject(AssignedExamsApiService);
  private readonly destroyRef = inject(DestroyRef);
  readonly history = signal<ExamHistoryResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');

  sort: Sort = { active: 'submittedAt', direction: 'desc' };
  pageIndex = 0;
  pageSize = 10;

  constructor() {
    this.load();
  }

  changeSort(sort: Sort) {
    this.sort = sort;
    this.pageIndex = 0;
    this.load();
  }

  changePage(event: PageEvent) {
    this.pageIndex = event.pageIndex;
    this.pageSize = event.pageSize;
    this.load();
  }

  load() {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    this.api
      .getHistory({
        page: this.pageIndex + 1,
        limit: this.pageSize,
        sort: this.sort.active,
        order: this.sort.direction,
      })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (response) => this.history.set(response),
        error: (error: ApiError) => this.error.set(error.message || 'Could not load exam history.'),
      });
  }
}
