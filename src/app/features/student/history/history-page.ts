import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSortModule, Sort } from '@angular/material/sort';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  AssignedExam,
  ExamHistoryResponse,
  canViewExamResult,
  findExamForAttempt,
} from '../../../core/models/assigned-exams.model';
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
  private readonly assignedExams = signal<readonly AssignedExam[] | null>(null);
  readonly history = signal<ExamHistoryResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly canViewExamResult = canViewExamResult;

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

  examForAttempt(attemptId: number) {
    return findExamForAttempt(this.assignedExams() ?? [], attemptId);
  }

  async load(refreshAvailability = false) {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');
    try {
      // The existing assigned-exams response provides the server's closing status.
      const examRequest = refreshAvailability || this.assignedExams() === null
        ? firstValueFrom(
            this.api.getAssignedExams().pipe(takeUntilDestroyed(this.destroyRef)),
            { defaultValue: undefined },
          )
        : Promise.resolve(undefined);
      const historyRequest = firstValueFrom(
        this.api.getHistory({
          page: this.pageIndex + 1, // material paginator uses 0-based index, but the API expects 1-based index
          limit: this.pageSize, // the number of items per page
          sort: this.sort.active, // the field to sort by
          order: this.sort.direction, // the sort direction (asc or desc), default is desc
        }).pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      const [assigned, response] = await Promise.all([examRequest, historyRequest]);
      if (this.destroyRef.destroyed) return;
      if (assigned) this.assignedExams.set(assigned.data);
      if (response) this.history.set(response);
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        this.error.set((error instanceof Error && error.message) || 'Could not load exam history.');
      }
    } finally {
      this.loading.set(false);
    }
  }
}
