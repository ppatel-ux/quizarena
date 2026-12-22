import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { TitleCasePipe } from '@angular/common';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import {
  debounceTime,
  distinctUntilChanged,
  firstValueFrom,
  map,
  take,
} from 'rxjs';

import type { CanDeactivateAware } from '../../../core/models/routing.model';
import {
  ConfirmationDialog,
} from '../../../core/dialogs/confirmation-dialog';
import type { ConfirmationDialogData } from '../../../core/models/confirmation-dialog.model';
import { ApiError, ApiFieldError } from '../../../core/models/api-error.model';
import { UnsavedChangesProtectionService } from '../routing/unsaved-changes-protection.service';
import { QuestionBankApiService } from '../question-bank/question-bank-api.service';
import {
  QuestionDifficulty,
  QuestionListQuery,
  QuestionListResponse,
  QuestionSubject,
  QuestionType,
  TeacherQuestion,
} from '../../../core/models/question-bank.model';
import { TeacherExamsApiService } from './teacher-exams-api.service';
import {
  ExamDraftMutation,
  ExamQuestionInfo,
  PublishedExamMutation,
  TeacherExamDetail,
  TeacherExamMutation,
  TeacherExamSettings,
  ExamBuilderControls,
  ExamBuilderForm,
  NegativeMarkingControls,
  SelectionControls,
  SelectionGroup,
  SettingsControls,
} from '../../../core/models/teacher-exams.model';

const DEFAULT_PICKER_QUERY: QuestionListQuery = {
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

const PICKER_PAGE_SIZES = [10, 25, 50] as const;
const MAX_EXAM_QUESTIONS = 100;
const MAX_EXAM_QUESTION_MARKS = 20;

function isNonBlank(control: AbstractControl): ValidationErrors | null {
  return typeof control.value === 'string' && control.value.trim().length > 0
    ? null
    : { required: true };
}

function trimmedLength(
  min: number,
  max: number,
): (control: AbstractControl) => ValidationErrors | null {
  return (control) => {
    if (typeof control.value !== 'string') {
      return null;
    }
    const actualLength = control.value.trim().length;
    if (actualLength < min) {
      return { minlength: { requiredLength: min, actualLength } };
    }
    return actualLength > max ? { maxlength: { requiredLength: max, actualLength } } : null;
  };
}

function boundedOptionalNumber(
  min: number,
  max: number,
  integer: boolean,
): (control: AbstractControl) => ValidationErrors | null {
  return (control) => {
    const value = control.value;
    if (value === null || value === '') {
      return null;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { number: true };
    }
    if (integer && !Number.isInteger(value)) {
      return { integer: true };
    }
    return value < min || value > max ? { range: { min, max } } : null;
  };
}

function parseLocalDate(value: string): number | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function optionalLocalDate(control: AbstractControl): ValidationErrors | null {
  return !control.value || parseLocalDate(control.value) !== null ? null : { invalidDateTime: true };
}

function examBuilderValidator(control: AbstractControl): ValidationErrors | null {
  const form = control as ExamBuilderForm;
  const values = form.getRawValue();
  const errors: ValidationErrors = {};

  const questionIds = values.questions.map((question) => question.questionId);
  if (questionIds.length > MAX_EXAM_QUESTIONS) {
    errors['questionLimit'] = true;
  }
  if (new Set(questionIds).size !== questionIds.length) {
    errors['duplicateQuestions'] = true;
  }

  if (
    values.settings.negativeMarking.enabled &&
    (values.settings.negativeMarking.deduction === null ||
      values.settings.negativeMarking.deduction < 0.25 ||
      values.settings.negativeMarking.deduction > 10)
  ) {
    errors['negativeMarkingDeduction'] = true;
  }

  return Object.keys(errors).length ? errors : null;
}

function samePickerQuery(left: QuestionListQuery, right: QuestionListQuery): boolean {
  return (
    left.page === right.page &&
    left.limit === right.limit &&
    left.q === right.q &&
    left.subjectId === right.subjectId &&
    left.topic === right.topic &&
    left.difficulty === right.difficulty &&
    left.type === right.type
  );
}

function toLocalDateTime(value: string | null): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return '';
  }
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 19);
}

function fromLocalDateTime(value: string): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function questionInfo(question: TeacherQuestion): ExamQuestionInfo {
  return {
    id: question.id,
    subjectId: question.subjectId,
    subject: question.subject,
    topic: question.topic,
    difficulty: question.difficulty,
    type: question.type,
    text: question.text,
    status: question.status,
  };
}

function questionTypeLabel(type: QuestionType): string {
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

function toDraftMutation(exam: TeacherExamDetail): ExamDraftMutation {
  return {
    title: exam.title,
    instructions: exam.instructions,
    durationMinutes: exam.durationMinutes,
    passPercentage: exam.passPercentage,
    opensAt: exam.opensAt,
    closesAt: exam.closesAt,
    classIds: exam.classIds,
    questions: exam.questions.map(({ questionId, marks }) => ({ questionId, marks })),
    settings: exam.settings,
  };
}

function toPublishedMutation(exam: TeacherExamDetail): PublishedExamMutation {
  return {
    title: exam.title,
    instructions: exam.instructions,
    closesAt: exam.closesAt ?? '',
  };
}

function sameMutation(left: TeacherExamMutation, right: TeacherExamMutation): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

@Component({
  selector: 'app-exam-builder-page',
  imports: [
    DragDropModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    ReactiveFormsModule,
    RouterLink,
    TitleCasePipe,
  ],
  providers: [UnsavedChangesProtectionService],
  templateUrl: './exam-builder-page.html',
  styleUrl: './exam-builder-page.scss',
})
export class ExamBuilderPage implements CanDeactivateAware {
  private readonly examsApi = inject(TeacherExamsApiService);
  private readonly questionsApi = inject(QuestionBankApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly leaveProtection = inject(UnsavedChangesProtectionService);
  private pickerRequestVersion = 0;

  protected readonly form: ExamBuilderForm = new FormGroup<ExamBuilderControls>(
    {
      title: new FormControl('', {
        nonNullable: true,
        validators: [isNonBlank, trimmedLength(3, 120)],
      }),
      instructions: new FormControl('', {
        nonNullable: true,
        validators: [trimmedLength(0, 2000)],
      }),
      durationMinutes: new FormControl<number | null>(null, boundedOptionalNumber(1, 300, true)),
      passPercentage: new FormControl<number | null>(null, boundedOptionalNumber(0, 100, false)),
      opensAt: new FormControl('', { nonNullable: true, validators: [optionalLocalDate] }),
      closesAt: new FormControl('', { nonNullable: true, validators: [optionalLocalDate] }),
      classIds: new FormControl<number[]>([], { nonNullable: true }),
      settings: new FormGroup<SettingsControls>({
        shuffleQuestions: new FormControl(false, { nonNullable: true }),
        shuffleOptions: new FormControl(false, { nonNullable: true }),
        negativeMarking: new FormGroup<NegativeMarkingControls>({
          enabled: new FormControl(false, { nonNullable: true }),
          deduction: new FormControl<number | null>(null, boundedOptionalNumber(0.25, 10, false)),
        }),
      }),
      questions: new FormArray<SelectionGroup>([]),
    },
    { validators: examBuilderValidator },
  );

  protected readonly difficultyOptions: readonly QuestionDifficulty[] = ['easy', 'medium', 'hard'];
  protected readonly typeOptions: readonly QuestionType[] = ['single', 'multiple', 'truefalse', 'text'];
  protected readonly pageSizes = PICKER_PAGE_SIZES;
  protected readonly localTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';

  protected readonly pickerSearchControl = new FormControl('', { nonNullable: true });
  protected readonly pickerSubjectControl = new FormControl<number | null>(null);
  protected readonly pickerTopicControl = new FormControl('', { nonNullable: true });
  protected readonly pickerDifficultyControl = new FormControl<QuestionDifficulty | null>(null);
  protected readonly pickerTypeControl = new FormControl<QuestionType | null>(null);

  private readonly _examId = signal<number | null>(null);
  private readonly _editRoute = signal(false);
  private readonly _validRoute = signal(true);
  private readonly _exam = signal<TeacherExamDetail | null>(null);
  private readonly _classes = signal<readonly TeacherExamDetail['classes'][number][]>([]);
  private readonly _subjects = signal<readonly QuestionSubject[]>([]);
  private readonly _questionDetails = signal<ReadonlyMap<number, ExamQuestionInfo>>(new Map());
  private readonly _pickerQuery = signal<QuestionListQuery>(DEFAULT_PICKER_QUERY);
  private readonly _availableQuestions = signal<readonly TeacherQuestion[]>([]);
  private readonly _pickerMeta = signal<QuestionListResponse['meta'] | null>(null);
  private readonly _isLoading = signal(false);
  private readonly _isLoadingClasses = signal(false);
  private readonly _isLoadingSubjects = signal(false);
  private readonly _isLoadingQuestions = signal(false);
  private readonly _isSaving = signal(false);
  private readonly _isPublishing = signal(false);
  private readonly _isConfirmingPublish = signal(false);
  private readonly _isReconciling = signal(false);
  private readonly _errorMessage = signal<string | null>(null);
  private readonly _classesError = signal<string | null>(null);
  private readonly _subjectsError = signal<string | null>(null);
  private readonly _pickerError = signal<string | null>(null);
  private readonly _domainError = signal<string | null>(null);
  private readonly _serverFieldErrors = signal<Readonly<Record<string, string>>>({});
  private readonly _mutationUncertain = signal(false);
  private readonly _retryableMutation = signal(false);
  private readonly _retryablePublish = signal(false);
  private readonly _pendingSaveForPublish = signal(false);
  private readonly _publishOutcomeUncertain = signal(false);
  private readonly _serverConflict = signal(false);
  private readonly _initialFormValue = signal<string | null>(null);
  private readonly _formRevision = signal(0);
  private readonly _publishValidationRevision = signal(0);

  protected readonly examId = this._examId.asReadonly();
  protected readonly exam = this._exam.asReadonly();
  protected readonly classes = this._classes.asReadonly();
  protected readonly subjects = this._subjects.asReadonly();
  protected readonly pickerQuery = this._pickerQuery.asReadonly();
  protected readonly availableQuestions = this._availableQuestions.asReadonly();
  protected readonly pickerMeta = this._pickerMeta.asReadonly();
  protected readonly isLoading = this._isLoading.asReadonly();
  protected readonly isLoadingClasses = this._isLoadingClasses.asReadonly();
  protected readonly isLoadingSubjects = this._isLoadingSubjects.asReadonly();
  protected readonly isLoadingQuestions = this._isLoadingQuestions.asReadonly();
  protected readonly isSaving = this._isSaving.asReadonly();
  protected readonly isPublishing = this._isPublishing.asReadonly();
  protected readonly isConfirmingPublish = this._isConfirmingPublish.asReadonly();
  protected readonly isReconciling = this._isReconciling.asReadonly();
  protected readonly errorMessage = this._errorMessage.asReadonly();
  protected readonly classesError = this._classesError.asReadonly();
  protected readonly subjectsError = this._subjectsError.asReadonly();
  protected readonly pickerError = this._pickerError.asReadonly();
  protected readonly domainError = this._domainError.asReadonly();
  protected readonly mutationUncertain = this._mutationUncertain.asReadonly();
  protected readonly retryableMutation = this._retryableMutation.asReadonly();
  protected readonly retryablePublish = this._retryablePublish.asReadonly();
  protected readonly publishOutcomeUncertain = this._publishOutcomeUncertain.asReadonly();
  protected readonly pendingSaveForPublish = this._pendingSaveForPublish.asReadonly();
  protected readonly serverConflict = this._serverConflict.asReadonly();
  protected readonly isEditing = computed(() => this._editRoute());
  protected readonly isPublished = computed(() => this._exam()?.status === 'published');
  protected readonly closingTimeLocked = signal(false);
  protected readonly selectedQuestions = this.form.controls.questions;
  protected readonly topics = computed(() => {
    const subjectId = this._pickerQuery().subjectId;
    return this._subjects().find((subject) => subject.id === subjectId)?.topics ?? [];
  });
  protected readonly questionCount = computed(() => {
    this._formRevision();
    return this.selectedQuestions.length;
  });
  protected readonly totalMarks = computed(() => {
    this._formRevision();
    return this.selectedQuestions.controls.reduce(
      (total, question) => total + (question.controls.marks.value ?? 0),
      0,
    );
  });
  protected readonly hasUnsavedChanges = computed(() => {
    this._formRevision();
    const requestInFlight =
      this._isSaving() ||
      this._isPublishing() ||
      this._isConfirmingPublish() ||
      this._isReconciling() ||
      this._serverConflict() ||
      this._mutationUncertain() ||
      this._publishOutcomeUncertain();
    const initial = this._initialFormValue();
    return (
      requestInFlight ||
      (initial !== null && JSON.stringify(this.form.getRawValue()) !== initial)
    );
  });
  protected readonly isMutating = computed(
    () =>
      this._isSaving() ||
      this._isPublishing() ||
      this._isConfirmingPublish() ||
      this._isReconciling() ||
      this._serverConflict() ||
      this._mutationUncertain() ||
      this._publishOutcomeUncertain(),
  );
  protected readonly fieldErrors = computed<readonly ApiFieldError[]>(() =>
    Object.entries(this._serverFieldErrors()).map(([field, message]) => ({ field, message })),
  );
  protected readonly publishReadiness = computed(() => {
    this._formRevision();
    this._publishValidationRevision();
    const values = this.form.getRawValue();
    const errors: string[] = [];
    if (this.form.controls.title.invalid) {
      errors.push('A valid title (3–120 characters)');
    }
    if (!values.instructions.trim()) {
      errors.push('Instructions');
    } else if (this.form.controls.instructions.invalid) {
      errors.push('Instructions of at most 2,000 characters');
    }
    if (values.durationMinutes === null) {
      errors.push('Duration');
    } else if (this.form.controls.durationMinutes.invalid) {
      errors.push('A whole-number duration from 1 to 300 minutes');
    }
    if (values.passPercentage === null) {
      errors.push('Pass percentage');
    } else if (this.form.controls.passPercentage.invalid) {
      errors.push('A pass percentage from 0 to 100');
    }
    const opensAt = parseLocalDate(values.opensAt);
    const closesAt = parseLocalDate(values.closesAt);
    if (!values.opensAt) errors.push('Opening time');
    else if (opensAt === null || this.form.controls.opensAt.invalid) {
      errors.push('A valid opening time');
    }
    if (!values.closesAt) errors.push('Closing time');
    else if (closesAt === null || this.form.controls.closesAt.invalid) {
      errors.push('A valid closing time');
    }
    if (closesAt !== null && closesAt <= Date.now()) {
      errors.push('A future closing time');
    }
    if (opensAt !== null && closesAt !== null) {
      if (closesAt <= opensAt) {
        errors.push('Closing time after opening time');
      } else if (
        values.durationMinutes !== null &&
        closesAt - opensAt < values.durationMinutes * 60_000
      ) {
        errors.push('An exam window at least as long as the duration');
      }
    }
    if (values.classIds.length === 0) {
      errors.push('At least one class');
    }
    if (values.questions.length === 0) {
      errors.push('At least one question');
    }
    if (values.questions.length > MAX_EXAM_QUESTIONS) {
      errors.push('At most 100 questions');
    }
    if (this.form.errors?.['duplicateQuestions']) errors.push('No duplicate questions');
    if (this.selectedQuestions.controls.some((question) => question.controls.marks.invalid)) {
      errors.push('Valid question marks (whole numbers from 1 to 20)');
    }
    if (this.form.errors?.['negativeMarkingDeduction']) {
      errors.push('A valid negative-mark deduction (0.25 to 10)');
    }
    if (
      this.selectedQuestions.controls.some(
        (question) => this._questionDetails().get(question.controls.questionId.value)?.status !== 'active',
      )
    ) {
      errors.push('Active questions only; remove unavailable or archived questions');
    }
    return errors;
  });

  protected readonly listQueryParams: Params = { ...this.route.snapshot.queryParams };

  constructor() {
    const rawId = this.route.snapshot.paramMap.get('examId');
    if (rawId !== null) {
      this._editRoute.set(true);
      const examId = /^[1-9]\d*$/.test(rawId) ? Number(rawId) : Number.NaN;
      if (!Number.isSafeInteger(examId)) {
        this._validRoute.set(false);
        this._errorMessage.set('The exam ID is invalid.');
      } else {
        this._examId.set(examId);
        this.loadExam(examId);
      }
    }

    this.leaveProtection.configure(() => this.hasUnsavedChanges(), {
      title: 'Leave without saving?',
      message:
        'Your exam has unsaved changes or a save/publish request is still in progress. Leaving may leave its result uncertain. Leave this page?',
      confirmLabel: 'Leave page',
      destructive: true,
    });
    effect(() => {
      this.hasUnsavedChanges();
      this.leaveProtection.syncBeforeUnload();
    });
    effect((onCleanup) => {
      const exam = this._exam();
      this.closingTimeLocked.set(false);
      if (exam?.status !== 'published' || !exam.closesAt) return;

      const closesAt = Date.parse(exam.closesAt);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const checkClosingTime = () => {
        if (this.hasExamClosed(exam)) {
          this.lockClosingTime(exam);
        } else {
          timer = setTimeout(checkClosingTime, Math.min(closesAt - Date.now(), 2_147_483_647));
        }
      };
      checkClosingTime();
      onCleanup(() => clearTimeout(timer));
    });

    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this._formRevision.update((revision) => revision + 1);
      this._domainError.set(null);
      if (Object.keys(this._serverFieldErrors()).length > 0) {
        this._serverFieldErrors.set({});
        this._errorMessage.set(null);
      }
    });

    this.pickerSearchControl.valueChanges
      .pipe(
        debounceTime(350),
        map((value) => value.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((q) => this.updatePickerQuery({ q, page: 1 }));
    this.pickerSubjectControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((subjectId) => {
        this.pickerTopicControl.setValue('', { emitEvent: false });
        this.updatePickerQuery({ subjectId, topic: '', page: 1 });
      });
    this.pickerTopicControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((topic) => this.updatePickerQuery({ topic, page: 1 }));
    this.pickerDifficultyControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((difficulty) => this.updatePickerQuery({ difficulty, page: 1 }));
    this.pickerTypeControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((type) => this.updatePickerQuery({ type, page: 1 }));

    this.loadClasses();
    this.loadSubjects();
    void this.loadPickerQuestions(DEFAULT_PICKER_QUERY);
    this.captureInitialFormValue();
  }

  canDeactivate(): boolean | Promise<boolean> {
    return this.leaveProtection.canDeactivate();
  }

  protected retryExam(): void {
    const examId = this._examId();
    if (examId !== null) {
      this.loadExam(examId);
    }
  }

  protected retryClasses(): void {
    this.loadClasses();
  }

  protected retrySubjects(): void {
    this.loadSubjects();
  }

  protected retryQuestions(): void {
    void this.loadPickerQuestions(this._pickerQuery());
  }

  protected onPickerPage(event: PageEvent): void {
    this.updatePickerQuery({ page: event.pageIndex + 1, limit: event.pageSize });
  }

  protected questionTypeLabel(type: QuestionType): string {
    return questionTypeLabel(type);
  }

  protected className(classId: number): string {
    return this._classes().find((teacherClass) => teacherClass.id === classId)?.name ?? `Class ${classId}`;
  }

  protected assignedClasses(): string {
    const classIds = this.form.controls.classIds.value;
    return classIds.length ? classIds.map((classId) => this.className(classId)).join(', ') : 'No classes';
  }

  protected questionInfo(id: number): ExamQuestionInfo | null {
    return this._questionDetails().get(id) ?? null;
  }

  protected isQuestionSelected(id: number): boolean {
    return this.selectedQuestions.controls.some(
      (selection) => selection.controls.questionId.value === id,
    );
  }

  protected addQuestion(question: TeacherQuestion): void {
    if (
      this.isPublished() ||
      this._serverConflict() ||
      this.isMutating() ||
      question.status !== 'active' ||
      this.isQuestionSelected(question.id) ||
      this.selectedQuestions.length >= MAX_EXAM_QUESTIONS
    ) {
      return;
    }
    this.cacheQuestion(questionInfo(question));
    this.selectedQuestions.push(this.createSelection(question.id, question.marks));
    this.form.markAsDirty();
    this._formRevision.update((revision) => revision + 1);
  }

  protected removeQuestion(index: number): void {
    if (this.isPublished() || this.isMutating()) {
      return;
    }
    this.selectedQuestions.removeAt(index);
    this.form.markAsDirty();
    this._formRevision.update((revision) => revision + 1);
  }

  protected reorderQuestion(event: CdkDragDrop<SelectionGroup[]>): void {
    if (this.isPublished() || this.isMutating()) {
      return;
    }
    moveItemInArray(this.selectedQuestions.controls, event.previousIndex, event.currentIndex);
    this.selectedQuestions.updateValueAndValidity();
    this.form.markAsDirty();
    this._formRevision.update((revision) => revision + 1);
  }

  protected moveQuestion(index: number, offset: -1 | 1): void {
    if (this.isPublished() || this.isMutating()) {
      return;
    }
    const target = index + offset;
    if (target < 0 || target >= this.selectedQuestions.length) {
      return;
    }
    moveItemInArray(this.selectedQuestions.controls, index, target);
    this.selectedQuestions.updateValueAndValidity();
    this.form.markAsDirty();
    this._formRevision.update((revision) => revision + 1);
  }

  protected saveDraft(): void {
    this.persistCurrentDraft(false);
  }

  protected async publish(): Promise<void> {
    if (
      !this._validRoute() ||
      this._serverConflict() ||
      this._mutationUncertain() ||
      this._publishOutcomeUncertain() ||
      this.isPublished() ||
      this._isSaving() ||
      this._isPublishing() ||
      this._isConfirmingPublish() ||
      this._isLoading() ||
      this._isReconciling() ||
      (this.isEditing() && this._exam() === null)
    ) {
      return;
    }

    this.form.markAllAsTouched();
    this._publishValidationRevision.update((revision) => revision + 1);
    const errors = this.publishReadiness();
    if (this.form.invalid || errors.length > 0) {
      const requirements = errors.length ? errors.join('; ') : 'correct the invalid form fields';
      this._domainError.set(`Complete the publishing requirements: ${requirements}.`);
      return;
    }

    const questionCount = this.selectedQuestions.length;
    const totalMarks = this.totalMarks();
    const classes = this.form.controls.classIds.value.length;
    const message =
      `Publish "${this.form.controls.title.value.trim()}"? The latest draft will be saved first. ` +
      `This publishes ${questionCount} question${questionCount === 1 ? '' : 's'} ` +
      `(${totalMarks} marks) to ${classes} ` +
      `class${classes === 1 ? '' : 'es'}; assigned students can access it during its scheduled availability. ` +
      'After publication, duration, pass percentage, opening time, classes, questions, and settings are locked.';

    this._isConfirmingPublish.set(true);
    this.syncFormDisabledState();
    const confirmed = await firstValueFrom(
      closeDialogOnDestroy(
        this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(ConfirmationDialog, {
          data: {
            title: 'Publish exam?',
            message,
            confirmLabel: 'Publish exam',
          } satisfies ConfirmationDialogData,
          ariaLabelledBy: 'confirmation-dialog-title',
          autoFocus: 'dialog',
          maxWidth: 'min(480px, calc(100vw - 32px))',
        }), this.destroyRef,
      ).afterClosed()
        .pipe(take(1), takeUntilDestroyed(this.destroyRef)),
      { defaultValue: undefined },
    );
    this._isConfirmingPublish.set(false);
    this.syncFormDisabledState();
    if (confirmed) {
      void this.persistCurrentDraft(true);
    }
  }

  private async persistCurrentDraft(publishAfterSave: boolean): Promise<void> {
    this.clearServerErrors();
    this.form.markAllAsTouched();
    if (
      !this._validRoute() ||
      this._serverConflict() ||
      this._mutationUncertain() ||
      this._publishOutcomeUncertain() ||
      this._isSaving() ||
      this._isPublishing() ||
      this._isConfirmingPublish() ||
      this._isLoading() ||
      this._isReconciling() ||
      (this.isEditing() && this._exam() === null)
    ) {
      return;
    }

    this._pendingSaveForPublish.set(publishAfterSave);
    this._pendingPublishExamId = null;
    this._publishFailureCause = null;
    this._retryableMutation.set(false);
    this._retryablePublish.set(false);
    this._publishOutcomeUncertain.set(false);
    this._mutationUncertain.set(false);
    this._publishValidationRevision.update((revision) => revision + 1);
    if (this.form.invalid) {
      if (publishAfterSave) {
        const errors = this.publishReadiness();
        const requirements = errors.length ? errors.join('; ') : 'correct the invalid form fields';
        this._domainError.set(`Complete the publishing requirements: ${requirements}.`);
      }
      return;
    }

    if (publishAfterSave) {
      const publishErrors = this.publishReadiness();
      if (publishErrors.length > 0) {
        this._domainError.set(
          `Complete the publishing requirements: ${publishErrors.join('; ')}.`,
        );
        return;
      }
    }

    if (
      this.selectedQuestions.controls.some(
        (selection) => !this._questionDetails().has(selection.controls.questionId.value),
      )
    ) {
      this._domainError.set('Remove unavailable questions before saving this draft.');
      return;
    }

    const mutation = this.toMutation();
    if (!mutation) {
      if (!this._domainError()) this._domainError.set('Enter valid opening and closing times before saving.');
      return;
    }

    this._isSaving.set(true);
    this._errorMessage.set(null);
    const examId = this._examId();
    const request$ =
      examId === null
        ? this.examsApi.createExam(mutation)
        : this.examsApi.updateExam(examId, mutation);

    this.syncFormDisabledState();
    try {
      const current = this._exam();
      if (current?.status === 'published' && mutation.closesAt !== current.closesAt) {
        let latest: TeacherExamDetail | undefined;
        try {
          latest = await firstValueFrom(
            this.examsApi.getExam(current.id).pipe(takeUntilDestroyed(this.destroyRef)),
            { defaultValue: undefined },
          );
        } catch {
          if (!this.destroyRef.destroyed) this._errorMessage.set('Could not verify whether the exam is still open. Try again.');
          return;
        }
        if (!latest) return;
        if (this.hasExamClosed(latest)) {
          this._exam.set(latest);
          this.lockClosingTime(latest);
          this._domainError.set('The exam has closed. Its closing time cannot be changed.');
          return;
        }
        if (latest.closesAt !== current.closesAt) {
          this._serverConflict.set(true);
          return;
        }
      }

      this._pendingMutation = mutation;
      const saved = await firstValueFrom(
        request$.pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (!saved) {
        return;
      }

      if (publishAfterSave) {
        this._isSaving.set(false);
        this.saveBeforePublishSucceeded(saved, mutation);
      } else {
        this.finishSave(saved);
      }
    } catch (error: unknown) {
      this.handleMutationFailure(error, mutation, publishAfterSave);
    } finally {
      this._isSaving.set(false);
      this.syncFormDisabledState();
    }
  }

  protected retryMutation(): void {
    if (this._retryablePublish()) {
      const examId = this._pendingPublishExamId;
      this._retryablePublish.set(false);
      if (this.hasUnsavedChanges()) {
        this.persistCurrentDraft(true);
      } else if (examId !== null) {
        this.publishPersistedExam(examId);
      }
      return;
    }
    if (this._retryableMutation()) {
      const publishAfterSave = this._pendingSaveForPublish();
      this._retryableMutation.set(false);
      this.persistCurrentDraft(publishAfterSave);
    }
  }

  protected checkMutationOutcome(): void {
    if (this._publishOutcomeUncertain() && this._pendingPublishExamId !== null) {
      this.reconcilePublishStatus(this._pendingPublishExamId, this._publishFailureCause);
      return;
    }
    const examId = this._examId();
    if (examId !== null && this._pendingMutation && !this._isReconciling()) {
      this.reconcileUpdate(examId, this._pendingMutation, this._pendingSaveForPublish());
    }
  }

  protected reloadServerExam(): void {
    const examId = this._examId();
    if (examId !== null && !this._isReconciling()) {
      this.loadExam(examId);
    }
  }

  protected cancel(): void {
    this.returnToExamList();
  }

  private _pendingMutation: TeacherExamMutation | null = null;
  private _pendingPublishExamId: number | null = null;
  private _publishFailureCause: unknown | null = null;

  private createSelection(questionId: number, marks: number): SelectionGroup {
    return new FormGroup<SelectionControls>({
      questionId: new FormControl(questionId, { nonNullable: true }),
      marks: new FormControl<number | null>(marks, [
        Validators.required,
        boundedOptionalNumber(1, MAX_EXAM_QUESTION_MARKS, true),
      ]),
    });
  }

  private async loadExam(examId: number): Promise<void> {
    this._isLoading.set(true);
    this._errorMessage.set(null);
    try {
      const exam = await firstValueFrom(
        this.examsApi.getExam(examId).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (exam) {
        this.acceptExam(exam);
      }
    } catch (error: unknown) {
      this._errorMessage.set(
        this.getErrorMessage(error, 'Unable to load this exam.'),
      );
    } finally {
      this._isLoading.set(false);
    }
  }

  private acceptExam(exam: TeacherExamDetail): void {
    this._exam.set(exam);
    this.form.controls.questions.clear({ emitEvent: false });
    this._questionDetails.set(new Map());
    for (const item of exam.questions) {
      this.form.controls.questions.push(this.createSelection(item.questionId, item.marks), {
        emitEvent: false,
      });
      if (item.question) {
        this.cacheQuestion(item.question);
      }
    }
    this.form.patchValue(
      {
        title: exam.title,
        instructions: exam.instructions,
        durationMinutes: exam.durationMinutes,
        passPercentage: exam.passPercentage,
        opensAt: toLocalDateTime(exam.opensAt),
        closesAt: toLocalDateTime(exam.closesAt),
        classIds: [...exam.classIds],
        settings: {
          shuffleQuestions: exam.settings.shuffleQuestions,
          shuffleOptions: exam.settings.shuffleOptions,
          negativeMarking: {
            enabled: exam.settings.negativeMarking.enabled,
            deduction: exam.settings.negativeMarking.enabled
              ? exam.settings.negativeMarking.deduction
              : null,
          },
        },
      },
      { emitEvent: false },
    );
    if (exam.status === 'published') {
      this.disablePublishedFields();
    }
    this.form.markAsPristine();
    this.form.updateValueAndValidity({ emitEvent: false });
    this._formRevision.update((revision) => revision + 1);
    this.captureInitialFormValue();
    this.leaveProtection.reset();
    this._serverConflict.set(false);
    this._mutationUncertain.set(false);
    this._pendingMutation = null;
    this._pendingSaveForPublish.set(false);
    this._pendingPublishExamId = null;
    this._publishFailureCause = null;
    this._retryableMutation.set(false);
    this._retryablePublish.set(false);
    this._publishOutcomeUncertain.set(false);
    this._serverFieldErrors.set({});
    this._domainError.set(null);
    this._errorMessage.set(null);
    this.syncFormDisabledState();
  }

  private disablePublishedFields(): void {
    this.form.controls.durationMinutes.disable({ emitEvent: false });
    this.form.controls.passPercentage.disable({ emitEvent: false });
    this.form.controls.opensAt.disable({ emitEvent: false });
    this.form.controls.classIds.disable({ emitEvent: false });
    this.form.controls.questions.disable({ emitEvent: false });
    this.form.controls.settings.disable({ emitEvent: false });
    const exam = this._exam();
    if (this.closingTimeLocked() || (exam && this.hasExamClosed(exam))) {
      this.form.controls.closesAt.disable({ emitEvent: false });
    }
  }

  private hasExamClosed(exam: TeacherExamDetail): boolean {
    return exam.status === 'published' && (
      exam.state === 'closed' || (!!exam.closesAt && Date.parse(exam.closesAt) <= Date.now())
    );
  }

  private lockClosingTime(exam: TeacherExamDetail): void {
    this.closingTimeLocked.set(true);
    const control = this.form.controls.closesAt;
    const original = toLocalDateTime(exam.closesAt);
    if (control.value !== original) {
      control.setValue(original, { emitEvent: false });
      this._formRevision.update(revision => revision + 1);
      this._domainError.set('The exam has closed. Its closing time cannot be changed.');
    }
    control.disable({ emitEvent: false });
  }

  private async loadClasses(): Promise<void> {
    this._isLoadingClasses.set(true);
    this._classesError.set(null);
    try {
      const response = await firstValueFrom(
        this.examsApi.getClasses().pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (response) {
        this._classes.set(response.data);
      }
    } catch (error: unknown) {
      this._classesError.set(
        this.getErrorMessage(error, 'Unable to load classes.'),
      );
    } finally {
      this._isLoadingClasses.set(false);
    }
  }

  private async loadSubjects(): Promise<void> {
    this._isLoadingSubjects.set(true);
    this._subjectsError.set(null);
    try {
      const subjects = await firstValueFrom(
        this.questionsApi.getSubjects().pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (subjects) {
        this._subjects.set(subjects);
      }
    } catch (error: unknown) {
      this._subjectsError.set(
        this.getErrorMessage(error, 'Unable to load subjects.'),
      );
    } finally {
      this._isLoadingSubjects.set(false);
    }
  }

  private updatePickerQuery(update: Partial<QuestionListQuery>): void {
    const query = { ...this._pickerQuery(), ...update, status: 'active' as const };
    if (samePickerQuery(query, this._pickerQuery())) {
      return;
    }
    this._pickerQuery.set(query);
    this.pickerSearchControl.setValue(query.q, { emitEvent: false });
    this.pickerSubjectControl.setValue(query.subjectId, { emitEvent: false });
    this.pickerTopicControl.setValue(query.topic, { emitEvent: false });
    this.pickerDifficultyControl.setValue(query.difficulty, { emitEvent: false });
    this.pickerTypeControl.setValue(query.type, { emitEvent: false });
    void this.loadPickerQuestions(query);
  }

  private async loadPickerQuestions(query: QuestionListQuery): Promise<void> {
    const requestVersion = ++this.pickerRequestVersion;
    this._isLoadingQuestions.set(true);
    this._pickerError.set(null);

    try {
      const response = await firstValueFrom(
        this.questionsApi.getQuestions(query).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
      );
      if (requestVersion !== this.pickerRequestVersion) {
        return;
      }
      if (response.meta.page > response.meta.totalPages) {
        this.updatePickerQuery({ page: response.meta.totalPages });
        return;
      }

      this._availableQuestions.set(response.data);
      this._pickerMeta.set(response.meta);
      for (const question of response.data) {
        this.cacheQuestion(questionInfo(question));
      }
    } catch (error: unknown) {
      if (requestVersion !== this.pickerRequestVersion) {
        return;
      }
      this._pickerError.set(
        this.getErrorMessage(error, 'Unable to load available questions.'),
      );
      this._availableQuestions.set([]);
      this._pickerMeta.set(null);
    } finally {
      if (requestVersion === this.pickerRequestVersion) {
        this._isLoadingQuestions.set(false);
      }
    }
  }

  private cacheQuestion(question: ExamQuestionInfo): void {
    this._questionDetails.update((details) => {
      const updated = new Map(details);
      updated.set(question.id, question);
      return updated;
    });
  }

  private toMutation(): TeacherExamMutation | null {
    const values = this.form.getRawValue();
    const current = this._exam();
    if (current?.status === 'published' && current.closesAt &&
      (this.closingTimeLocked() || this.hasExamClosed(current))) {
      const changed = values.closesAt !== toLocalDateTime(current.closesAt);
      this.lockClosingTime(current);
      if (changed) return null;
      return {
        title: values.title.trim(),
        instructions: values.instructions.trim(),
        closesAt: current.closesAt,
      };
    }
    const opensAt = fromLocalDateTime(values.opensAt);
    const closesAt = fromLocalDateTime(values.closesAt);
    if ((values.opensAt && !opensAt) || (values.closesAt && !closesAt)) {
      return null;
    }

    if (this.isPublished()) {
      if (!current || !closesAt) {
        return null;
      }
      if (
        closesAt !== current.closesAt &&
        new Date(closesAt).getTime() <= Date.now()
      ) {
        this._domainError.set('A changed closing time must be in the future.');
        return null;
      }
      return {
        title: values.title.trim(),
        instructions: values.instructions.trim(),
        closesAt,
      };
    }

    const settings: TeacherExamSettings = {
      shuffleQuestions: values.settings.shuffleQuestions,
      shuffleOptions: values.settings.shuffleOptions,
      negativeMarking: {
        enabled: values.settings.negativeMarking.enabled,
        deduction: values.settings.negativeMarking.enabled
          ? values.settings.negativeMarking.deduction ?? 0
          : 0,
      },
    };

    return {
      title: values.title.trim(),
      instructions: values.instructions.trim(),
      durationMinutes: values.durationMinutes,
      passPercentage: values.passPercentage,
      opensAt,
      closesAt,
      classIds: [...values.classIds].sort((left, right) => left - right),
      questions: values.questions.map(({ questionId, marks }) => ({
        questionId,
        marks: marks ?? 0,
      })),
      settings,
    };
  }

  private saveBeforePublishSucceeded(
    saved: TeacherExamDetail,
    mutation: TeacherExamMutation,
  ): void {
    const expectedId = this._examId();
    if (expectedId !== null && saved.id !== expectedId) {
      this._mutationUncertain.set(true);
      this._errorMessage.set(
        'The server returned a different exam after saving. Check the exam list before publishing.',
      );
      return;
    }

    this._examId.set(saved.id);
    this._pendingMutation = null;
    this._pendingSaveForPublish.set(false);
    if (saved.status === 'published') {
      this.acceptExam(saved);
      this.reconcilePublishStatus(saved.id, null);
      return;
    }

    if (!sameMutation(toDraftMutation(saved), mutation)) {
      this._exam.set(saved);
      this._serverConflict.set(true);
      this._errorMessage.set(
        'The saved exam differs from the configuration you confirmed. Review the saved draft before publishing.',
      );
      return;
    }

    this.acceptExam(saved);
    this.publishPersistedExam(saved.id);
  }

  private async publishPersistedExam(examId: number): Promise<void> {
    this._pendingPublishExamId = examId;
    this._publishFailureCause = null;
    if (
      this._isSaving() ||
      this._isPublishing() ||
      this._isConfirmingPublish() ||
      this._isReconciling() ||
      this._mutationUncertain() ||
      this._publishOutcomeUncertain()
    ) {
      return;
    }

    const exam = this._exam();
    if (!exam || exam.id !== examId || exam.status !== 'draft') {
      this._publishOutcomeUncertain.set(true);
      this._mutationUncertain.set(true);
      this._errorMessage.set(
        'The current server exam is not a confirmed draft. Check its status before publishing.',
      );
      return;
    }

    this._publishValidationRevision.update((revision) => revision + 1);
    const readinessErrors = this.publishReadiness();
    if (this.form.invalid || readinessErrors.length > 0) {
      const requirements = readinessErrors.length
        ? readinessErrors.join('; ')
        : 'correct the invalid form fields';
      this._pendingPublishExamId = null;
      this._errorMessage.set(null);
      this._domainError.set(`Complete the publishing requirements: ${requirements}.`);
      return;
    }

    this._retryablePublish.set(false);
    this._publishOutcomeUncertain.set(false);
    this._mutationUncertain.set(false);
    this._isPublishing.set(true);
    this._errorMessage.set(null);
    this.syncFormDisabledState();

    try {
      const published = await firstValueFrom(
        this.examsApi.publishExam(examId).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (!published) {
        return;
      }

      if (published.id !== examId || published.status !== 'published') {
        void this.reconcilePublishStatus(
          examId,
          new Error('The server did not confirm the published exam response.'),
        );
        return;
      }
      void this.reconcilePublishStatus(examId, null);
    } catch (error: unknown) {
      if (error instanceof ApiError && error.fieldErrors) {
        this._serverFieldErrors.set(error.fieldErrors);
      }
      void this.reconcilePublishStatus(examId, error);
    } finally {
      this._isPublishing.set(false);
      this.syncFormDisabledState();
    }
  }

  private async reconcilePublishStatus(
    examId: number,
    cause: unknown | null,
  ): Promise<void> {
    if (this._isReconciling()) {
      return;
    }

    if (cause !== null) {
      this._publishFailureCause = cause;
    }
    this._pendingPublishExamId = examId;
    this._publishOutcomeUncertain.set(true);
    this._retryablePublish.set(false);
    this._isReconciling.set(true);
    this.syncFormDisabledState();
    try {
      const serverExam = await firstValueFrom(
        this.examsApi.getExam(examId).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (!serverExam) {
        return;
      }

      if (serverExam.status === 'published') {
        this.finishPublish(serverExam);
        return;
      }

      const baseline = this._exam();
      if (
        !baseline ||
        baseline.status !== 'draft' ||
        !sameMutation(toDraftMutation(serverExam), toDraftMutation(baseline))
      ) {
        this._publishOutcomeUncertain.set(false);
        this._mutationUncertain.set(false);
        this._serverConflict.set(true);
        this._errorMessage.set(
          'The server confirms this exam is still a draft, but its saved configuration changed. Reload and review it before publishing.',
        );
        return;
      }

      this._exam.set(serverExam);
      this.refreshQuestionDetails(serverExam);
      if (cause === null) {
        this._publishOutcomeUncertain.set(true);
        this._mutationUncertain.set(true);
        this._errorMessage.set(
          'The publish response and current exam status disagree. Check the publish status again before retrying.',
        );
        return;
      }

      this._publishOutcomeUncertain.set(false);
      this._mutationUncertain.set(false);
      if (cause instanceof ApiError && cause.fieldErrors) {
        this._serverFieldErrors.set(cause.fieldErrors);
      }

      if (
        cause instanceof ApiError &&
        (cause.code === 'SIMULATED_ERROR' || cause.code === 'SERVER_ERROR')
      ) {
        this._retryablePublish.set(true);
        this._errorMessage.set(
          `${cause.message} The server confirms the exam remains a draft; you can safely retry publishing.`,
        );
      } else if (cause instanceof ApiError && cause.fieldErrors) {
        this._errorMessage.set(
          `${cause.message} Correct the listed fields before trying again.`,
        );
      } else if (this.isUncertainFailure(cause)) {
        this._retryablePublish.set(true);
        this._errorMessage.set(
          `${this.getErrorMessage(cause, 'The publish outcome was uncertain.')} The server confirms the exam remains an unchanged draft; you can safely retry.`,
        );
      } else {
        this._errorMessage.set(
          this.getErrorMessage(cause, 'The exam was not published. Review the server response.'),
        );
      }
    } catch {
      this._publishOutcomeUncertain.set(true);
      this._mutationUncertain.set(true);
      this._retryablePublish.set(false);
      this._errorMessage.set(
        'The publish outcome could not be verified. Do not retry until the exam status can be checked.',
      );
    } finally {
      this._isReconciling.set(false);
      this.syncFormDisabledState();
    }
  }

  private finishPublish(published: TeacherExamDetail): void {
    const examId = this._pendingPublishExamId;
    if (examId === null || published.id !== examId || published.status !== 'published') {
      this._publishOutcomeUncertain.set(true);
      this._mutationUncertain.set(true);
      this._errorMessage.set(
        'The server did not confirm the expected published exam. Check its status before continuing.',
      );
      return;
    }

    this.acceptExam(published);
    this._pendingPublishExamId = null;
    this._pendingSaveForPublish.set(false);
    this._retryablePublish.set(false);
    this._publishOutcomeUncertain.set(false);
    this._retryableMutation.set(false);
    this._serverFieldErrors.set({});
    this.leaveProtection.allowLeaving();
    this.returnToExamList();
  }

  private syncFormDisabledState(): void {
    if (this.isMutating()) {
      this.form.disable({ emitEvent: false });
      return;
    }

    this.form.enable({ emitEvent: false });
    if (this.isPublished()) {
      this.disablePublishedFields();
    }
  }

  private refreshQuestionDetails(exam: TeacherExamDetail): void {
    const details = new Map(this._questionDetails());
    for (const item of exam.questions) {
      if (item.question) {
        details.set(item.questionId, item.question);
      } else {
        details.delete(item.questionId);
      }
    }
    this._questionDetails.set(details);
  }

  private handleMutationFailure(
    error: unknown,
    mutation: TeacherExamMutation,
    publishAfterSave: boolean,
  ): void {
    this._pendingSaveForPublish.set(publishAfterSave);
    if (error instanceof ApiError && error.fieldErrors) {
      this._serverFieldErrors.set(error.fieldErrors);
    }

    if (error instanceof ApiError && (error.code === 'SERVER_ERROR' || error.code === 'SIMULATED_ERROR')) {
      this._retryableMutation.set(true);
      this._errorMessage.set(
        `${error.message} The backend confirms this simulated failure happened before the exam was changed.`,
      );
      return;
    }

    const examId = this._examId();
    if (examId !== null && this.isUncertainFailure(error)) {
      this._pendingMutation = mutation;
      this.reconcileUpdate(examId, mutation, publishAfterSave);
      return;
    }
    if (examId === null && this.isUncertainFailure(error)) {
      this._mutationUncertain.set(true);
      this._errorMessage.set(
        publishAfterSave
          ? 'The draft create may have completed, but its response was not confirmed, so publication was not attempted. Return to the exam list and refresh before creating or publishing again.'
          : 'The create request may have completed, but its response was not confirmed. Return to the exam list and refresh before creating again.',
      );
      return;
    }
    this._errorMessage.set(this.getErrorMessage(error, 'Unable to save the exam.'));
  }

  private async reconcileUpdate(
    examId: number,
    mutation: TeacherExamMutation,
    publishAfterSave: boolean,
  ): Promise<void> {
    this._isReconciling.set(true);
    this.syncFormDisabledState();
    this._errorMessage.set(null);
    try {
      const serverExam = await firstValueFrom(
        this.examsApi.getExam(examId).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (!serverExam) {
        return;
      }

      if (publishAfterSave) {
        const serverDraftMutation = toDraftMutation(serverExam);
        if (sameMutation(serverDraftMutation, mutation)) {
          this._examId.set(serverExam.id);
          if (serverExam.status === 'published') {
            this._pendingPublishExamId = serverExam.id;
            this.finishPublish(serverExam);
          } else {
            this._isReconciling.set(false);
            this.syncFormDisabledState();
            this.saveBeforePublishSucceeded(serverExam, mutation);
          }
          return;
        }

        const baseline = this._exam();
        if (
          serverExam.status === 'draft' &&
          baseline?.status === 'draft' &&
          sameMutation(serverDraftMutation, toDraftMutation(baseline))
        ) {
          this._retryableMutation.set(true);
          this._pendingSaveForPublish.set(true);
          this._mutationUncertain.set(false);
          this._errorMessage.set(
            'The server confirms the draft is unchanged. You may safely retry saving and publishing.',
          );
          return;
        }

        this._mutationUncertain.set(true);
        this._serverConflict.set(true);
        this._retryableMutation.set(false);
        this._errorMessage.set(
          'The server exam differs from your publish request and the loaded draft. Reload before trying to publish.',
        );
        return;
      }

      const currentMutation =
        serverExam.status === 'published'
          ? toPublishedMutation(serverExam)
          : toDraftMutation(serverExam);
      if (sameMutation(currentMutation, mutation)) {
        this.finishSave(serverExam);
        return;
      }

      const baseline = this._exam();
      const baselineMutation = baseline
        ? baseline.status === 'published'
          ? toPublishedMutation(baseline)
          : toDraftMutation(baseline)
        : null;
      if (baselineMutation && sameMutation(currentMutation, baselineMutation)) {
        this._retryableMutation.set(true);
        this._mutationUncertain.set(false);
        this._errorMessage.set(
          'The server confirms the exam is unchanged. You may safely retry this save.',
        );
        return;
      }

      this._mutationUncertain.set(true);
      this._serverConflict.set(true);
      this._retryableMutation.set(false);
      this._errorMessage.set(
        'The server exam differs from both your request and the loaded version. Reload the server version before making another change.',
      );
    } catch {
      this._mutationUncertain.set(true);
      this._retryableMutation.set(false);
      this._errorMessage.set(
        'The save outcome could not be verified. Do not retry until the exam status can be checked.',
      );
    } finally {
      this._isReconciling.set(false);
      this.syncFormDisabledState();
    }
  }

  private finishSave(saved: TeacherExamDetail): void {
    const examId = this._examId();
    if (examId !== null && saved.id !== examId) {
      this._mutationUncertain.set(true);
      this._errorMessage.set(
        'The server response identified a different exam. Check the exam list before retrying.',
      );
      return;
    }
    this._exam.set(saved);
    this._pendingMutation = null;
    this._pendingSaveForPublish.set(false);
    this._pendingPublishExamId = null;
    this._publishFailureCause = null;
    this._mutationUncertain.set(false);
    this._retryableMutation.set(false);
    this._retryablePublish.set(false);
    this._publishOutcomeUncertain.set(false);
    this._serverConflict.set(false);
    this.captureInitialFormValue();
    this.leaveProtection.allowLeaving();
    this.returnToExamList();
  }

  private clearServerErrors(): void {
    this._serverFieldErrors.set({});
    this._errorMessage.set(null);
    this._domainError.set(null);
  }

  private captureInitialFormValue(): void {
    this._initialFormValue.set(JSON.stringify(this.form.getRawValue()));
    this._formRevision.update((revision) => revision + 1);
  }

  private returnToExamList(): void {
    void this.router.navigate(['/teacher/exams'], {
      queryParams: this.listQueryParams,
    });
  }

  private isUncertainFailure(error: unknown): boolean {
    return !(error instanceof ApiError) || error.kind === 'network' || error.status >= 500;
  }

  private getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError && error.kind === 'network') {
      return 'Unable to connect to the server. Check your connection and retry.';
    }
    return error instanceof ApiError || error instanceof Error ? error.message : fallback;
  }
}
