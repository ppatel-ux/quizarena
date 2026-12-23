import { of, forkJoin } from 'rxjs';

import { PageRequests } from '../../../core/http/page-requests';
import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';

import { MatButtonModule } from '@angular/material/button';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSortModule, Sort } from '@angular/material/sort';
import { RouterLink } from '@angular/router';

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
  private readonly requests = new PageRequests();
  private readonly api = inject(AssignedExamsApiService);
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

  load(refreshAvailability = false) {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set('');

    // The existing assigned-exams response provides the server's closing status.
    const examRequest =
      refreshAvailability || this.assignedExams() === null
        ? this.api.getAssignedExams()
        : of(undefined);
    const historyRequest = this.api.getHistory({
      page: this.pageIndex + 1,
      limit: this.pageSize,
      sort: this.sort.active,
      order: this.sort.direction,
    });
    this.requests.run(forkJoin([examRequest, historyRequest]), {
      next: ([assigned, response]) => {
        if (assigned) this.assignedExams.set(assigned.data);
        if (response) this.history.set(response);
      },
      error: (error) => {
        this.error.set((error instanceof Error && error.message) || 'Could not load exam history.');
      },
      finalize: () => this.loading.set(false),
    });
  }
}
