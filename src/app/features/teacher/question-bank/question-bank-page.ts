import {
  map,
  distinctUntilChanged,
  debounceTime,
  Observable,
  Subject,
  switchMap,
  catchError,
  EMPTY,
  finalize,
  tap,
} from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { PageRequests } from '../../../core/http/page-requests';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';

import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDialog } from '@angular/material/dialog';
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

import {
  ApiError,
  getListErrorMessage,
  isUncertainApiFailure,
} from '../../../core/models/api-error.model';
import { ConfirmationDialog } from '../../../core/dialogs/confirmation-dialog';
import type { ConfirmationDialogData } from '../../../core/models/confirmation-dialog.model';
import { QuestionBankApiService } from './question-bank-api.service';
import {
  QuestionDifficulty,
  QUESTION_DIFFICULTIES,
  QUESTION_TYPES,
  questionTypeLabel,
  QuestionListQuery,
  QuestionListResponse,
  QuestionListStatus,
  QuestionSortField,
  QuestionSubject,
  QuestionType,
  TeacherQuestion,
  QuestionAction,
  ActiveQuestionAction,
  QuestionActionState,
} from '../../../core/models/question-bank.model';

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

const SORT_FIELDS: readonly QuestionSortField[] = [
  'createdAt',
  'updatedAt',
  'difficulty',
  'marks',
  'topic',
];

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
  private readonly requests = new PageRequests();
  private readonly api = inject(QuestionBankApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly questionRequests = new Subject<QuestionListQuery>();

  protected readonly searchControl = new FormControl('', { nonNullable: true });
  protected readonly subjectControl = new FormControl<number | null>(null);
  protected readonly topicControl = new FormControl('', { nonNullable: true });
  protected readonly difficultyControl = new FormControl<QuestionDifficulty | null>(null);
  protected readonly typeControl = new FormControl<QuestionType | null>(null);
  protected readonly statusControl = new FormControl<QuestionListStatus>('active', {
    nonNullable: true,
  });
  protected readonly pageSizes = PAGE_SIZES;
  protected readonly difficulties = QUESTION_DIFFICULTIES;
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

  protected readonly query = signal<QuestionListQuery>(DEFAULT_QUERY);
  protected readonly questions = signal<readonly TeacherQuestion[]>([]);
  protected readonly meta = signal<QuestionListResponse['meta'] | null>(null);
  protected readonly subjects = signal<readonly QuestionSubject[]>([]);
  protected readonly isLoading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly subjectsError = signal<string | null>(null);
  protected readonly actionState = signal<QuestionActionState | null>(null);
  protected readonly actionMessage = signal<string | null>(null);
  protected readonly activeAction = computed(() => {
    const state = this.actionState();
    return state?.status === 'working' ? state : null;
  });
  protected readonly actionBlocked = computed(() => {
    const status = this.actionState()?.status;
    return status === 'working' || status === 'uncertain';
  });

  protected readonly topicOptions = computed(() => {
    const subjectId = this.query().subjectId;
    return this.subjects().find((subject) => subject.id === subjectId)?.topics ?? [];
  });
  protected readonly listQueryParams = computed(() => listParams(this.query(), DEFAULT_QUERY));

  constructor() {
    // Changing filters cancels the previous list request.
    this.questionRequests
      .pipe(
        switchMap((query) => this.loadQuestions(query)),
        takeUntilDestroyed(),
      )
      .subscribe();

    this.route.queryParamMap
      .pipe(
        map((params) => this.readQuery(params)),
        distinctUntilChanged<QuestionListQuery>(queryParamsEqual),
        takeUntilDestroyed(),
      )
      .subscribe((query) => {
        this.acceptQuery(query);
        this.questionRequests.next(query);
      });

    this.searchControl.valueChanges
      .pipe(
        debounceTime(350),
        map((value) => value.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((q) => this.navigateWithQuery({ ...this.query(), q, page: 1 }, true));

    this.subjectControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((subjectId) => {
        this.topicControl.setValue('', { emitEvent: false });
        this.navigateWithQuery({ ...this.query(), subjectId, topic: '', page: 1 });
      });

    this.topicControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((topic) => this.navigateWithQuery({ ...this.query(), topic, page: 1 }));

    this.difficultyControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((difficulty) => this.navigateWithQuery({ ...this.query(), difficulty, page: 1 }));

    this.typeControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((type) => this.navigateWithQuery({ ...this.query(), type, page: 1 }));

    this.statusControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((status) => this.navigateWithQuery({ ...this.query(), status, page: 1 }));

    this.loadSubjects();
  }

  protected retry(): void {
    this.questionRequests.next(this.query());
  }

  protected retrySubjects(): void {
    this.loadSubjects();
  }

  protected confirmQuestionAction(action: QuestionAction, question: TeacherQuestion): void {
    if (this.actionBlocked()) {
      return;
    }
    if (action === 'delete' && question.usage.publishedExams > 0) {
      this.actionMessage.set(
        'This question is used in a published exam and cannot be deleted. Archive it instead.',
      );
      return;
    }

    const previousAction = this.actionState();
    this.actionState.set({ action, question, status: 'working' });
    const data = this.getConfirmationData(action, question);
    this.requests.run(
      closeDialogOnDestroy(
        this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(ConfirmationDialog, {
          data,
          ariaLabelledBy: 'confirmation-dialog-title',
          autoFocus: 'dialog',
          maxWidth: 'min(480px, calc(100vw - 32px))',
        }),
        this.destroyRef,
      ).afterClosed(),
      {
        next: (confirmed) => {
          if (this.activeAction()?.question.id !== question.id) {
            return;
          }
          this.actionState.set(confirmed ? null : previousAction);
          if (confirmed) this.executeQuestionAction({ action, question });
        },
      },
    );
  }

  protected retryAction(): void {
    const state = this.actionState();
    if (state?.status === 'retry') this.executeQuestionAction(state);
  }

  protected checkActionOutcome(): void {
    const state = this.actionState();
    if (state?.status === 'uncertain') this.verifyQuestionAction(state);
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

  protected readonly typeLabel = questionTypeLabel;

  private loadQuestions(query: QuestionListQuery) {
    this.isLoading.set(true);
    this.errorMessage.set(null);

    return this.api.getQuestions(query).pipe(
      tap((response) => {
        if (response.meta.page > response.meta.totalPages) {
          this.navigateWithQuery({ ...query, page: response.meta.totalPages }, true);
          return;
        }

        this.questions.set(response.data);
        this.meta.set(response.meta);
      }),
      catchError((error: unknown) => {
        this.errorMessage.set(
          getListErrorMessage(error, 'Unable to load questions. Please retry.'),
        );
        this.questions.set([]);
        this.meta.set(null);
        return EMPTY;
      }),
      finalize(() => this.isLoading.set(false)),
    );
  }

  private readQuery(params: ParamMap): QuestionListQuery {
    const subjectId = parsePositiveInteger(params.get('subjectId'));
    const rawDifficulty = params.get('difficulty');
    const rawType = params.get('type');
    const rawStatus = params.get('status');
    const rawSort = params.get('sort');

    return {
      ...readListParams(params),
      subjectId,
      topic: params.get('topic')?.trim() ?? '',
      difficulty: QUESTION_DIFFICULTIES.find((difficulty) => difficulty === rawDifficulty) ?? null,
      type: QUESTION_TYPES.find((type) => type === rawType) ?? null,
      status: this.statuses.find((status) => status === rawStatus) ?? DEFAULT_QUERY.status,
      sort: SORT_FIELDS.find((sort) => sort === rawSort) ?? DEFAULT_QUERY.sort,
    };
  }

  private acceptQuery(query: QuestionListQuery): void {
    this.query.set(query);
    this.searchControl.setValue(query.q, { emitEvent: false });
    this.subjectControl.setValue(query.subjectId, { emitEvent: false });
    this.topicControl.setValue(query.topic, { emitEvent: false });
    this.difficultyControl.setValue(query.difficulty, { emitEvent: false });
    this.typeControl.setValue(query.type, { emitEvent: false });
    this.statusControl.setValue(query.status, { emitEvent: false });

    if (this.subjects().length > 0) this.validateQueryTopics(query);
  }

  private validateQueryTopics(query: QuestionListQuery): void {
    const subjectId = query.subjectId;
    if (subjectId !== null && !this.subjects().some((subject) => subject.id === subjectId)) {
      this.navigateWithQuery({ ...query, subjectId: null, topic: '' }, true);
    } else if (query.topic && !this.topicOptions().includes(query.topic)) {
      this.navigateWithQuery({ ...query, topic: '' }, true);
    }
  }

  private navigateWithQuery(query: QuestionListQuery, replaceUrl = false): void {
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

  private loadSubjects(): void {
    this.subjectsError.set(null);
    this.requests.run(this.api.getSubjects(), {
      next: (subjects) => {
        this.subjects.set(subjects);
        this.validateQueryTopics(this.query());
      },
      error: (error) => {
        this.subjectsError.set(
          getListErrorMessage(error, 'Unable to load subjects. Please retry.'),
        );
      },
    });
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

  private executeQuestionAction(action: ActiveQuestionAction): void {
    if (this.activeAction()) {
      return;
    }
    this.actionState.set({ ...action, status: 'working' });
    this.actionMessage.set(null);

    const request$: Observable<unknown> =
      action.action === 'archive'
        ? this.api.archiveQuestion(action.question.id)
        : action.action === 'unarchive'
          ? this.api.unarchiveQuestion(action.question.id)
          : this.api.deleteQuestion(action.question.id);

    this.requests.run(request$, {
      next: () => this.completeQuestionAction(action),
      error: (error) => this.handleQuestionActionFailure(action, error),
    });
  }
  private handleQuestionActionFailure(action: ActiveQuestionAction, error: unknown): void {
    this.actionState.set(null);
    if (error instanceof ApiError && error.code === 'QUESTION_IN_USE') {
      this.actionMessage.set(
        'This question is used in a published exam and cannot be deleted. Archive it instead.',
      );
      return;
    }

    if (isUncertainApiFailure(error)) {
      this.verifyQuestionAction(action);
      return;
    }

    this.actionMessage.set(
      error instanceof ApiError || error instanceof Error
        ? error.message
        : 'The question action failed. Try again.',
    );
  }

  private verifyQuestionAction(action: ActiveQuestionAction): void {
    this.actionState.set({ ...action, status: 'working' });
    this.requests.run(this.api.getQuestion(action.question.id), {
      next: (current) => {
        if (!current) {
          return;
        }

        if (action.action === 'delete') {
          this.actionState.set({ ...action, status: 'retry' });
          this.actionMessage.set(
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
          this.actionState.set({ ...action, status: 'retry' });
          this.actionMessage.set(
            'The server confirms the question is unchanged. You can retry the confirmed action.',
          );
          return;
        }

        this.actionState.set({ ...action, status: 'uncertain' });
        this.actionMessage.set(
          'The question status changed while this action was being checked. Refresh the list before taking another action.',
        );
      },
      error: (error) => {
        if (action.action === 'delete' && error instanceof ApiError && error.status === 404) {
          this.completeQuestionAction(action);
          return;
        }
        this.actionState.set({ ...action, status: 'uncertain' });
        this.actionMessage.set(
          'The action outcome could not be verified. Check the connection and verify the question status before retrying.',
        );
      },
      finalize: () => {
        if (this.actionState()?.status === 'working') this.actionState.set(null);
      },
    });
  }

  private completeQuestionAction(action: ActiveQuestionAction): void {
    this.actionState.set(null);
    this.actionMessage.set(
      // Show a success message based on the action performed
      action.action === 'delete'
        ? 'Question deleted.'
        : action.action === 'archive'
          ? 'Question archived.'
          : 'Question restored.',
    );
    this.questionRequests.next(this.query()); // Refresh the question list to reflect the changes made by the action
  }
}
