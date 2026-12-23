import { ClassSummary } from '../../../core/models/class.model';
import type { SortOrder } from '../../../core/models/pagination.model';
import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { queryParamsEqual } from '../../../core/routing/query-params';
import { parsePositiveInteger } from '../../../core/models/api-validation';
import { ActivatedRoute, ParamMap, Params, Router, RouterLink } from '@angular/router';
import {
  debounceTime,
  distinctUntilChanged,
  firstValueFrom,
  map,
} from 'rxjs';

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

const PAGE_SIZES = [10, 25, 50, 100] as const;
const STATUSES: readonly TeacherExamStatusFilter[] = ['all', 'draft', 'published'];
const STATES: readonly TeacherExamState[] = ['draft', 'upcoming', 'open', 'closed'];
const SORT_FIELDS: readonly TeacherExamSortField[] = [
  'createdAt',
  'updatedAt',
  'opensAt',
  'closesAt',
  'title',
];

function isExamSortField(value: string): value is TeacherExamSortField {
  return SORT_FIELDS.some((field) => field === value);
}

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
  private readonly api = inject(TeacherExamsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private loadRequestVersion = 0;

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

  protected readonly listQueryParams = computed(() => this.toQueryParams(this.query()));

  constructor() {
    this.route.queryParamMap
      .pipe(
        map((params) => this.readQuery(params)),
        distinctUntilChanged<TeacherExamListQuery>(queryParamsEqual),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((query) => {
        this.acceptQuery(query);
        void this.loadExams(query);
      });

    this.searchControl.valueChanges
      .pipe(
        debounceTime(350),
        map((value) => value.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((q) => this.navigateWithQuery({ ...this.query(), q, page: 1 }, true));

    this.statusControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((status) => this.navigateWithQuery({ ...this.query(), status, page: 1 }));

    this.stateControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((state) => this.navigateWithQuery({ ...this.query(), state, page: 1 }));

    this.classControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((classId) => this.navigateWithQuery({ ...this.query(), classId, page: 1 }));

    this.loadClasses();
  }

  protected retry(): void {
    void this.loadExams(this.query());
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
    if (!isExamSortField(sort.active)) {
      return;
    }
    const order: SortOrder = sort.direction === 'asc' ? 'asc' : 'desc';
    this.navigateWithQuery({
      ...this.query(),
      sort: sort.active,
      order,
      page: 1,
    });
  }

  protected stateLabel(exam: TeacherExamSummary): string {
    if (exam.state === 'draft') {
      return 'Draft';
    }
    return exam.state === 'upcoming' ? 'Upcoming' : exam.state === 'open' ? 'Open' : 'Closed';
  }

  protected classNames(exam: TeacherExamSummary): string {
    return exam.classes.length > 0
      ? exam.classes.map((examClass) => examClass.name).join(', ')
      : 'No classes';
  }

  private async loadExams(query: TeacherExamListQuery): Promise<void> {
    const requestVersion = ++this.loadRequestVersion;
    this.isLoading.set(true);
    this.errorMessage.set(null);

    try {
      const response = await firstValueFrom(
        this.api.getExams(query).pipe(takeUntilDestroyed(this.destroyRef)),
      );
      if (requestVersion !== this.loadRequestVersion) {
        return;
      }
      if (response.meta.page > response.meta.totalPages) {
        this.navigateWithQuery(
          { ...query, page: response.meta.totalPages },
          true,
        );
        return;
      }

      this.exams.set(response.data);
      this.meta.set(response.meta);
    } catch (error: unknown) {
      if (requestVersion !== this.loadRequestVersion) {
        return;
      }
      this.errorMessage.set(getListErrorMessage(error, 'Unable to load exams. Please retry.'));
      this.exams.set([]);
      this.meta.set(null);
    } finally {
      if (requestVersion === this.loadRequestVersion) {
        this.isLoading.set(false);
      }
    }
  }

  private readQuery(params: ParamMap): TeacherExamListQuery {
    const rawPage = parsePositiveInteger(params.get('page'));
    const rawLimit = parsePositiveInteger(params.get('limit'));
    const rawStatus = params.get('status');
    const rawState = params.get('state');
    const rawOrder = params.get('order');
    return {
      page: rawPage ?? DEFAULT_QUERY.page,
      limit: rawLimit && PAGE_SIZES.some((size) => size === rawLimit) ? rawLimit : DEFAULT_QUERY.limit,
      q: params.get('q')?.trim() ?? '',
      status: STATUSES.find((status) => status === rawStatus) ?? DEFAULT_QUERY.status,
      state: STATES.find((state) => state === rawState) ?? null,
      classId: parsePositiveInteger(params.get('classId')),
      sort: SORT_FIELDS.find((sort) => sort === params.get('sort')) ?? DEFAULT_QUERY.sort,
      order: rawOrder === 'asc' || rawOrder === 'desc' ? rawOrder : DEFAULT_QUERY.order,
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
    const queryParams = this.toQueryParams(query);
    if (queryParamsEqual(this.route.snapshot.queryParams, queryParams)) {
      return;
    }
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams,
      replaceUrl,
    });
  }

  private toQueryParams(query: TeacherExamListQuery): Params {
    return {
      ...(query.q ? { q: query.q } : {}), // only include q if it's non-empty
      ...(query.status !== DEFAULT_QUERY.status ? { status: query.status } : {}),
      ...(query.state ? { state: query.state } : {}),
      ...(query.classId !== null ? { classId: query.classId } : {}),
      ...(query.page !== DEFAULT_QUERY.page ? { page: query.page } : {}),
      ...(query.limit !== DEFAULT_QUERY.limit ? { limit: query.limit } : {}),
      ...(query.sort !== DEFAULT_QUERY.sort ? { sort: query.sort } : {}),
      ...(query.order !== DEFAULT_QUERY.order ? { order: query.order } : {}),
    };
  }

  // we have used promise instead of observable because we want to load classes only once when the component is initialized and
  // not on every change detection cycle.
  private async loadClasses(): Promise<void> {
    this.isLoadingClasses.set(true);
    this.classesError.set(null);
    try {
      const response = await firstValueFrom(
        this.api.getClasses().pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (!response) {
        return;
      }

      this.classes.set(response.data);
      const query = this.query();
      if (query.classId !== null && !response.data.some((examClass) => examClass.id === query.classId)) {
        this.navigateWithQuery({ ...query, classId: null }, true);
      }
    } catch (error: unknown) {
      this.classesError.set(getListErrorMessage(error, 'Unable to load exams. Please retry.'));
    } finally {
      this.isLoadingClasses.set(false);
    }
  }

}
