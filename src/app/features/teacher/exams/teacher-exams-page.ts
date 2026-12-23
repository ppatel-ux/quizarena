import {
  map,
  distinctUntilChanged,
  debounceTime,
  Subject,
  switchMap,
  catchError,
  EMPTY,
  finalize,
  tap,
} from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { PageRequests } from '../../../core/http/page-requests';
import { ClassSummary } from '../../../core/models/class.model';
import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';

import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import {
  listParams,
  PAGE_SIZES,
  queryParamsEqual,
  readListParams,
} from '../../../core/routing/query-params';
import { parsePositiveInteger } from '../../../core/models/api-validation';
import { ActivatedRoute, ParamMap, Router, RouterLink } from '@angular/router';

import { getListErrorMessage } from '../../../core/models/api-error.model';
import { TeacherExamsApiService } from './teacher-exams-api.service';
import {
  TeacherExamListQuery,
  TeacherExamListResponse,
  TeacherExamSortField,
  TeacherExamState,
  TeacherExamStatusFilter,
  TeacherExamSummary,
} from '../../../core/models/teacher-exams.model';

const DEFAULT_QUERY: TeacherExamListQuery = {
  page: 1,
  limit: 10,
  q: '',
  status: 'all',
  state: null,
  classId: null,
  sort: 'createdAt',
  order: 'desc',
};

const STATUSES: readonly TeacherExamStatusFilter[] = ['all', 'draft', 'published'];
const STATES: readonly TeacherExamState[] = ['draft', 'upcoming', 'open', 'closed'];
const SORT_FIELDS: readonly TeacherExamSortField[] = [
  'createdAt',
  'updatedAt',
  'opensAt',
  'closesAt',
  'title',
];

@Component({
  selector: 'app-teacher-exams-page',
  imports: [
    DatePipe,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    MatSortModule,
    MatTableModule,
    ReactiveFormsModule,
    RouterLink,
    TitleCasePipe,
  ],
  templateUrl: './teacher-exams-page.html',
  styleUrl: './teacher-exams-page.scss',
})
export class TeacherExamsPage {
  private readonly requests = new PageRequests();
  private readonly api = inject(TeacherExamsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly examRequests = new Subject<TeacherExamListQuery>();

  protected readonly searchControl = new FormControl('', { nonNullable: true });
  protected readonly statusControl = new FormControl<TeacherExamStatusFilter>('all', {
    nonNullable: true,
  });
  protected readonly stateControl = new FormControl<TeacherExamState | null>(null);
  protected readonly classControl = new FormControl<number | null>(null);
  protected readonly statuses = STATUSES;
  protected readonly states = STATES;
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly displayedColumns = [
    'title',
    'status',
    'state',
    'classes',
    'questionCount',
    'totalMarks',
    'duration',
    'opensAt',
    'closesAt',
    'passPercentage',
    'attempts',
    'actions',
  ];

  protected readonly query = signal<TeacherExamListQuery>(DEFAULT_QUERY);
  protected readonly exams = signal<readonly TeacherExamSummary[]>([]);
  protected readonly meta = signal<TeacherExamListResponse['meta'] | null>(null);
  protected readonly classes = signal<readonly ClassSummary[]>([]);
  protected readonly isLoading = signal(false);
  protected readonly isLoadingClasses = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly classesError = signal<string | null>(null);

  protected readonly listQueryParams = computed(() => listParams(this.query(), DEFAULT_QUERY));

  constructor() {
    // Changing filters cancels the previous list request.
    this.examRequests
      .pipe(
        switchMap((query) => this.loadExams(query)),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.route.queryParamMap
      .pipe(
        map((params) => this.readQuery(params)),
        distinctUntilChanged<TeacherExamListQuery>(queryParamsEqual),
        takeUntilDestroyed(),
      )
      .subscribe((query) => {
        this.acceptQuery(query);
        this.examRequests.next(query);
      });

    this.searchControl.valueChanges
      .pipe(
        debounceTime(350),
        map((value) => value.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((q) => this.navigateWithQuery({ ...this.query(), q, page: 1 }, true));

    this.statusControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((status) => this.navigateWithQuery({ ...this.query(), status, page: 1 }));

    this.stateControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((state) => this.navigateWithQuery({ ...this.query(), state, page: 1 }));

    this.classControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((classId) => this.navigateWithQuery({ ...this.query(), classId, page: 1 }));

    this.loadClasses();
  }

  protected retry(): void {
    this.examRequests.next(this.query());
  }

  protected retryClasses(): void {
    this.loadClasses();
  }

  protected onPage(event: PageEvent): void {
    this.navigateWithQuery({
      ...this.query(),
      page: event.pageIndex + 1,
      limit: event.pageSize,
    });
  }

  protected onSort(sort: Sort): void {
    const field = SORT_FIELDS.find((field) => field === sort.active);
    if (!field) return;
    this.navigateWithQuery({
      ...this.query(),
      sort: field,
      order: sort.direction || 'desc',
      page: 1,
    });
  }

  protected classNames(exam: TeacherExamSummary): string {
    return exam.classes.length > 0
      ? exam.classes.map((examClass) => examClass.name).join(', ')
      : 'No classes';
  }

  private loadExams(query: TeacherExamListQuery) {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    return this.api.getExams(query).pipe(
      tap((response) => {
        if (response.meta.page > response.meta.totalPages) {
          this.navigateWithQuery({ ...query, page: response.meta.totalPages }, true);
          return;
        }

        this.exams.set(response.data);
        this.meta.set(response.meta);
      }),
      catchError((error: unknown) => {
        this.errorMessage.set(getListErrorMessage(error, 'Unable to load exams. Please retry.'));
        this.exams.set([]);
        this.meta.set(null);
        return EMPTY;
      }),
      finalize(() => this.isLoading.set(false)),
    );
  }

  private readQuery(params: ParamMap): TeacherExamListQuery {
    const rawStatus = params.get('status');
    const rawState = params.get('state');
    return {
      ...readListParams(params),
      status: STATUSES.find((status) => status === rawStatus) ?? DEFAULT_QUERY.status,
      state: STATES.find((state) => state === rawState) ?? null,
      classId: parsePositiveInteger(params.get('classId')),
      sort: SORT_FIELDS.find((sort) => sort === params.get('sort')) ?? DEFAULT_QUERY.sort,
    };
  }

  private acceptQuery(query: TeacherExamListQuery): void {
    this.query.set(query);
    this.searchControl.setValue(query.q, { emitEvent: false });
    this.statusControl.setValue(query.status, { emitEvent: false });
    this.stateControl.setValue(query.state, { emitEvent: false });
    this.classControl.setValue(query.classId, { emitEvent: false });

    if (
      query.classId !== null &&
      this.classes().length > 0 &&
      !this.classes().some((examClass) => examClass.id === query.classId)
    ) {
      this.navigateWithQuery({ ...query, classId: null }, true);
    }
  }

  private navigateWithQuery(query: TeacherExamListQuery, replaceUrl = false): void {
    const queryParams = listParams(query, DEFAULT_QUERY);
    if (queryParamsEqual(this.route.snapshot.queryParams, queryParams)) {
      return;
    }
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      replaceUrl,
    });
  }

  private loadClasses(): void {
    this.isLoadingClasses.set(true);
    this.classesError.set(null);
    this.requests.run(this.api.getClasses(), {
      next: (response) => {
        this.classes.set(response.data);
        const query = this.query();
        if (
          query.classId !== null &&
          !response.data.some((examClass) => examClass.id === query.classId)
        ) {
          this.navigateWithQuery({ ...query, classId: null }, true);
        }
      },
      error: (error) =>
        this.classesError.set(getListErrorMessage(error, 'Unable to load classes. Please retry.')),
      finalize: () => this.isLoadingClasses.set(false),
    });
  }
}
