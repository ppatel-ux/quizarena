import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDialog } from '@angular/material/dialog';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, ParamMap, Params, Router, RouterLink } from '@angular/router';
import {
  debounceTime,
  distinctUntilChanged,
  firstValueFrom,
  map,
  Observable,
} from 'rxjs';

import { ApiError } from '../../../core/models/api-error.model';
import {
  ConfirmationDialog,
} from '../../../core/dialogs/confirmation-dialog';
import type { ConfirmationDialogData } from '../../../core/models/confirmation-dialog.model';
import { QuestionBankApiService } from './question-bank-api.service';
import {
  QuestionDifficulty,
  QuestionListQuery,
  QuestionListResponse,
  QuestionListStatus,
  QuestionSortField,
  QuestionSubject,
  QuestionType,
  SortOrder,
  TeacherQuestion,
} from '../../../core/models/question-bank.model';

type QuestionAction = 'archive' | 'unarchive' | 'delete';

interface ActiveQuestionAction {
  readonly question: TeacherQuestion;
  readonly action: QuestionAction;
}

const DEFAULT_QUERY: QuestionListQuery = {
  page: 1,
  limit: 10,
  q: '',
  subjectId: null,
  topic: '',
  difficulty: null,
  type: null,
  status: 'active',
  sort: 'createdAt',
  order: 'desc',
};

const PAGE_SIZES = [10, 25, 50, 100] as const;
const SORT_FIELDS: readonly QuestionSortField[] = [
  'createdAt',
  'updatedAt',
  'difficulty',
  'marks',
  'topic',
];
const DIFFICULTIES: readonly QuestionDifficulty[] = ['easy', 'medium', 'hard'];
const QUESTION_TYPES: readonly QuestionType[] = ['single', 'multiple', 'truefalse', 'text'];

function isQuestionSortField(value: string): value is QuestionSortField {
  return SORT_FIELDS.some((field) => field === value);
}

function sameQuery(left: QuestionListQuery, right: QuestionListQuery): boolean {
  return (
    left.page === right.page &&
    left.limit === right.limit &&
    left.q === right.q &&
    left.subjectId === right.subjectId &&
    left.topic === right.topic &&
    left.difficulty === right.difficulty &&
    left.type === right.type &&
    left.status === right.status &&
    left.sort === right.sort &&
    left.order === right.order
  );
}

function queryParamsEqual(left: Params, right: Params): boolean {
  const leftKeys = Object.keys(left).sort();
  const rightKeys = Object.keys(right).sort();
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key, index) => {
      const actual = left[key];
      return (
        key === rightKeys[index] &&
        !Array.isArray(actual) &&
        String(actual) === String(right[key])
      );
    })
  );
}

function positiveInteger(value: string | null): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) {
    return null;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

@Component({
  selector: 'app-question-bank-page',
  imports: [
    DatePipe,
    TitleCasePipe,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    MatSortModule,
    MatTableModule,
    ReactiveFormsModule,
    RouterLink,
  ],
  templateUrl: './question-bank-page.html',
  styleUrl: './question-bank-page.scss',
})
export class QuestionBankPage {
  private readonly api = inject(QuestionBankApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private loadRequestVersion = 0;

  protected readonly searchControl = new FormControl('', { nonNullable: true });
  protected readonly subjectControl = new FormControl<number | null>(null);
  protected readonly topicControl = new FormControl('', { nonNullable: true });
  protected readonly difficultyControl = new FormControl<QuestionDifficulty | null>(null);
  protected readonly typeControl = new FormControl<QuestionType | null>(null);
  protected readonly statusControl = new FormControl<QuestionListStatus>('active', {
    nonNullable: true,
  });
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly difficulties = DIFFICULTIES;
  protected readonly questionTypes = QUESTION_TYPES;
  protected readonly statuses: readonly QuestionListStatus[] = ['active', 'archived', 'all'];
  protected readonly displayedColumns = [
    'text',
    'subject',
    'topic',
    'difficulty',
    'type',
    'marks',
    'createdAt',
    'updatedAt',
    'status',
    'actions',
  ];

  private readonly _query = signal<QuestionListQuery>(DEFAULT_QUERY);
  private readonly _questions = signal<readonly TeacherQuestion[]>([]);
  private readonly _meta = signal<QuestionListResponse['meta'] | null>(null);
  private readonly _subjects = signal<readonly QuestionSubject[]>([]);
  private readonly _isLoading = signal(false);
  private readonly _errorMessage = signal<string | null>(null);
  private readonly _subjectsError = signal<string | null>(null);
  private readonly _activeAction = signal<ActiveQuestionAction | null>(null);
  private readonly _actionMessage = signal<string | null>(null);
  private readonly _actionUncertain = signal<ActiveQuestionAction | null>(null);
  private readonly _retryableAction = signal<ActiveQuestionAction | null>(null);

  protected readonly query = this._query.asReadonly();
  protected readonly questions = this._questions.asReadonly();
  protected readonly meta = this._meta.asReadonly();
  protected readonly subjects = this._subjects.asReadonly();
  protected readonly isLoading = this._isLoading.asReadonly();
  protected readonly errorMessage = this._errorMessage.asReadonly();
  protected readonly subjectsError = this._subjectsError.asReadonly();
  protected readonly activeAction = this._activeAction.asReadonly();
  protected readonly actionMessage = this._actionMessage.asReadonly();
  protected readonly actionUncertain = this._actionUncertain.asReadonly();
  protected readonly retryableAction = this._retryableAction.asReadonly();
  protected readonly topicOptions = computed(() => {
    const subjectId = this._query().subjectId;
    return this._subjects().find((subject) => subject.id === subjectId)?.topics ?? [];
  });
  protected readonly listQueryParams = computed(() => this.toQueryParams(this._query()));

  constructor() {
    this.route.queryParamMap
      .pipe(
        map((params) => this.readQuery(params)),
        distinctUntilChanged(sameQuery),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((query) => {
        this.acceptQuery(query);
        void this.loadQuestions(query);
      });

    this.searchControl.valueChanges
      .pipe(
        debounceTime(350),
        map((value) => value.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((q) => this.navigateWithQuery({ ...this._query(), q, page: 1 }, true));

    this.subjectControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((subjectId) => {
        this.topicControl.setValue('', { emitEvent: false });
        this.navigateWithQuery({ ...this._query(), subjectId, topic: '', page: 1 });
      });

    this.topicControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((topic) =>
        this.navigateWithQuery({ ...this._query(), topic, page: 1 }),
      );

    this.difficultyControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((difficulty) =>
        this.navigateWithQuery({ ...this._query(), difficulty, page: 1 }),
      );

    this.typeControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((type) => this.navigateWithQuery({ ...this._query(), type, page: 1 }));

    this.statusControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((status) => this.navigateWithQuery({ ...this._query(), status, page: 1 }));

    this.loadSubjects();
  }

  protected retry(): void {
    void this.loadQuestions(this._query());
  }

  protected retrySubjects(): void {
    this.loadSubjects();
  }

  protected async confirmQuestionAction(
    action: QuestionAction,
    question: TeacherQuestion,
  ): Promise<void> {
    if (this._activeAction() || this._actionUncertain()) {
      return;
    }
    if (action === 'delete' && question.usage.publishedExams > 0) {
      this._actionMessage.set(
        'This question is used in a published exam and cannot be deleted. Archive it instead.',
      );
      return;
    }

    this._activeAction.set({ action, question });
    const data = this.getConfirmationData(action, question);
    const confirmed = await firstValueFrom(
      closeDialogOnDestroy(
        this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(
          ConfirmationDialog,
          {
            data,
            ariaLabelledBy: 'confirmation-dialog-title',
            autoFocus: 'dialog',
            maxWidth: 'min(480px, calc(100vw - 32px))',
          },
        ), this.destroyRef,
      ).afterClosed()
        .pipe(takeUntilDestroyed(this.destroyRef)),
      { defaultValue: undefined },
    );
    if (this._activeAction()?.question.id !== question.id) {
      return;
    }
    this._activeAction.set(null);
    if (confirmed) {
      void this.executeQuestionAction({ action, question });
    }
  }

  protected retryUncertainAction(): void {
    const action = this._retryableAction();
    if (action && !this._activeAction()) {
      this._retryableAction.set(null);
      this.executeQuestionAction(action);
    }
  }

  protected checkUncertainAction(): void {
    const action = this._actionUncertain();
    if (action && !this._activeAction()) {
      this.reconcileQuestionAction(action);
    }
  }

  protected actionProgressLabel(action: QuestionAction): string {
    switch (action) {
      case 'archive':
        return 'Archiving';
      case 'unarchive':
        return 'Restoring';
      case 'delete':
        return 'Deleting';
    }
  }

  protected onPage(event: PageEvent): void {
    this.navigateWithQuery({
      ...this._query(),
      page: event.pageIndex + 1,
      limit: event.pageSize,
    });
  }

  protected onSort(sort: Sort): void {
    if (!isQuestionSortField(sort.active)) {
      return;
    }
    const order: SortOrder = sort.direction === 'asc' ? 'asc' : 'desc';
    this.navigateWithQuery({
      ...this._query(),
      sort: sort.active,
      order,
      page: 1,
    });
  }

  protected typeLabel(type: QuestionType): string {
    switch (type) {
      case 'single':
        return 'Single choice';
      case 'multiple':
        return 'Multiple choice';
      case 'truefalse':
        return 'True / False';
      case 'text':
        return 'Short text';
    }
  }

  protected editQueryParams(): Params {
    return this.toQueryParams(this._query());
  }

  private async loadQuestions(query: QuestionListQuery): Promise<void> {
    const requestVersion = ++this.loadRequestVersion;
    this._isLoading.set(true);
    this._errorMessage.set(null);

    try {
      const response = await firstValueFrom(
        this.api.getQuestions(query).pipe(takeUntilDestroyed(this.destroyRef)),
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

      this._questions.set(response.data);
      this._meta.set(response.meta);
    } catch (error: unknown) {
      if (requestVersion !== this.loadRequestVersion) {
        return;
      }
      this._errorMessage.set(this.getErrorMessage(error));
      this._questions.set([]);
      this._meta.set(null);
    } finally {
      if (requestVersion === this.loadRequestVersion) {
        this._isLoading.set(false);
      }
    }
  }

  private readQuery(params: ParamMap): QuestionListQuery {
    const rawPage = positiveInteger(params.get('page'));
    const rawLimit = positiveInteger(params.get('limit'));
    const subjectId = positiveInteger(params.get('subjectId'));
    const rawDifficulty = params.get('difficulty');
    const rawType = params.get('type');
    const rawStatus = params.get('status');
    const rawSort = params.get('sort');
    const rawOrder = params.get('order');

    const query: QuestionListQuery = {
      page: rawPage ?? DEFAULT_QUERY.page,
      limit: rawLimit && PAGE_SIZES.some((size) => size === rawLimit) ? rawLimit : DEFAULT_QUERY.limit,
      q: params.get('q')?.trim() ?? '',
      subjectId,
      topic: params.get('topic')?.trim() ?? '',
      difficulty: DIFFICULTIES.find((difficulty) => difficulty === rawDifficulty) ?? null,
      type: QUESTION_TYPES.find((type) => type === rawType) ?? null,
      status:
        rawStatus === 'archived' || rawStatus === 'all' || rawStatus === 'active'
          ? rawStatus
          : DEFAULT_QUERY.status,
      sort: SORT_FIELDS.find((sort) => sort === rawSort) ?? DEFAULT_QUERY.sort,
      order: rawOrder === 'asc' || rawOrder === 'desc' ? rawOrder : DEFAULT_QUERY.order,
    };

    const canonicalParams = this.toQueryParams(query);
    if (!queryParamsEqual(this.route.snapshot.queryParams, canonicalParams)) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: canonicalParams,
        replaceUrl: true,
      });
    }

    return query;
  }

  private acceptQuery(query: QuestionListQuery): void {
    this._query.set(query);
    this.searchControl.setValue(query.q, { emitEvent: false });
    this.subjectControl.setValue(query.subjectId, { emitEvent: false });
    this.topicControl.setValue(query.topic, { emitEvent: false });
    this.difficultyControl.setValue(query.difficulty, { emitEvent: false });
    this.typeControl.setValue(query.type, { emitEvent: false });
    this.statusControl.setValue(query.status, { emitEvent: false });

    const subjectId = query.subjectId;
    if (
      subjectId !== null &&
      this._subjects().length > 0 &&
      !this._subjects().some((subject) => subject.id === subjectId)
    ) {
      this.navigateWithQuery({ ...query, subjectId: null, topic: '' }, true);
    }

    if (query.topic && !this.topicOptions().includes(query.topic)) {
      this.navigateWithQuery({ ...query, topic: '' }, true);
    }
  }

  private navigateWithQuery(query: QuestionListQuery, replaceUrl = false): void {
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

  private toQueryParams(query: QuestionListQuery): Params {
    return {
      ...(query.q ? { q: query.q } : {}),
      ...(query.subjectId !== null ? { subjectId: query.subjectId } : {}),
      ...(query.topic ? { topic: query.topic } : {}),
      ...(query.difficulty ? { difficulty: query.difficulty } : {}),
      ...(query.type ? { type: query.type } : {}),
      ...(query.status !== DEFAULT_QUERY.status ? { status: query.status } : {}),
      ...(query.page !== DEFAULT_QUERY.page ? { page: query.page } : {}),
      ...(query.limit !== DEFAULT_QUERY.limit ? { limit: query.limit } : {}),
      ...(query.sort !== DEFAULT_QUERY.sort ? { sort: query.sort } : {}),
      ...(query.order !== DEFAULT_QUERY.order ? { order: query.order } : {}),
    };
  }

  private async loadSubjects(): Promise<void> {
    this._subjectsError.set(null);
    try {
      const subjects = await firstValueFrom(
        this.api.getSubjects().pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (!subjects) {
        return;
      }

      this._subjects.set(subjects);
      const query = this._query();
      if (query.subjectId !== null && !subjects.some((subject) => subject.id === query.subjectId)) {
        this.navigateWithQuery({ ...query, subjectId: null, topic: '' }, true);
      } else if (query.topic && !this.topicOptions().includes(query.topic)) {
        this.navigateWithQuery({ ...query, topic: '' }, true);
      }
    } catch (error: unknown) {
      this._subjectsError.set(this.getErrorMessage(error));
    }
  }

  private getConfirmationData(
    action: QuestionAction,
    question: TeacherQuestion,
  ): ConfirmationDialogData {
    switch (action) {
      case 'archive':
        return {
          title: 'Archive question?',
          message:
            'Archived questions stay in existing exams but cannot be added to new exams. You can restore this question later.',
          confirmLabel: 'Archive',
          destructive: true,
        };
      case 'unarchive':
        return {
          title: 'Restore question?',
          message: 'This question will be available to add to new exams again.',
          confirmLabel: 'Restore',
        };
      case 'delete':
        return {
          title: 'Delete question?',
          message: `Delete "${question.text}" permanently? Draft exams that reference it will have it removed. This cannot be undone.`,
          confirmLabel: 'Delete',
          destructive: true,
        };
    }
  }

  private async executeQuestionAction(action: ActiveQuestionAction): Promise<void> {
    if (this._activeAction()) {
      return;
    }
    this._activeAction.set(action);
    this._actionMessage.set(null);

    const request$: Observable<unknown> =
      action.action === 'archive'
        ? this.api.archiveQuestion(action.question.id)
        : action.action === 'unarchive'
          ? this.api.unarchiveQuestion(action.question.id)
          : this.api.deleteQuestion(action.question.id);

    const cancelled = Symbol('cancelled');
    try {
      const response = await firstValueFrom(
        request$.pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: cancelled },
      );
      if (response === cancelled) {
        return;
      }
      this.completeQuestionAction(action);
    } catch (error: unknown) {
      this.handleQuestionActionFailure(action, error);
    }
  }

  private handleQuestionActionFailure(action: ActiveQuestionAction, error: unknown): void {
    this._activeAction.set(null);
    if (error instanceof ApiError && error.code === 'QUESTION_IN_USE') {
      this._actionMessage.set(
        'This question is used in a published exam and cannot be deleted. Archive it instead.',
      );
      return;
    }

    if (this.isUncertainFailure(error)) {
      this.reconcileQuestionAction(action);
      return;
    }

    this._actionMessage.set(
      error instanceof ApiError || error instanceof Error
        ? error.message
        : 'The question action failed. Try again.',
    );
  }

  private async reconcileQuestionAction(action: ActiveQuestionAction): Promise<void> {
    this._activeAction.set(action);
    try {
      const current = await firstValueFrom(
        this.api.getQuestion(action.question.id).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (!current) {
        return;
      }

      if (action.action === 'delete') {
        this._actionUncertain.set(null);
        this._retryableAction.set(action);
        this._actionMessage.set(
          'The server confirms the question still exists. You can retry the confirmed deletion.',
        );
        return;
      }

      const targetStatus = action.action === 'archive' ? 'archived' : 'active';
      if (current.status === targetStatus) {
        this.completeQuestionAction(action);
        return;
      }

      if (current.status === action.question.status) {
        this._actionUncertain.set(null);
        this._retryableAction.set(action);
        this._actionMessage.set(
          'The server confirms the question is unchanged. You can retry the confirmed action.',
        );
        return;
      }

      this._actionUncertain.set(action);
      this._retryableAction.set(null);
      this._actionMessage.set(
        'The question status changed while this action was being checked. Refresh the list before taking another action.',
      );
    } catch (error: unknown) {
      if (
        action.action === 'delete' &&
        error instanceof ApiError &&
        error.status === 404
      ) {
        this.completeQuestionAction(action);
        return;
      }
      this._actionUncertain.set(action);
      this._retryableAction.set(null);
      this._actionMessage.set(
        'The action outcome could not be verified. Check the connection and verify the question status before retrying.',
      );
    } finally {
      this._activeAction.set(null);
    }
  }

  private completeQuestionAction(action: ActiveQuestionAction): void {
    this._activeAction.set(null);
    this._actionUncertain.set(null);
    this._retryableAction.set(null);
    this._actionMessage.set(
      action.action === 'delete'
        ? 'Question deleted.'
        : action.action === 'archive'
          ? 'Question archived.'
          : 'Question restored.',
    );
    void this.loadQuestions(this._query());
  }

  private isUncertainFailure(error: unknown): boolean {
    return !(error instanceof ApiError) || error.kind === 'network' || error.status >= 500;
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof ApiError && error.kind === 'network') {
      return 'Unable to connect to the server. Check your connection and retry.';
    }
    if (error instanceof ApiError && error.status >= 500) {
      return 'The server is temporarily unavailable. Retry in a moment.';
    }
    if (error instanceof Error) {
      return error.message;
    }
    return 'Unable to load questions. Please retry.';
  }
}
