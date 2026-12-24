import {
  debounceTime,
  map,
  distinctUntilChanged,
  Observable,
  catchError,
  EMPTY,
  switchMap,
  Subject,
  finalize,
  tap,
} from 'rxjs';
import { waitUntil } from '../../../core/services/deadline';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';

import { PageRequests } from '../../../core/http/page-requests';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { TitleCasePipe } from '@angular/common';
import { CdkDragDrop, DragDropModule, moveItemInArray } from '@angular/cdk/drag-drop';
import { Component, DestroyRef, ElementRef, computed, effect, inject, signal } from '@angular/core';

import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';

import type { CanDeactivateAware } from '../../../core/models/routing.model';
import { ConfirmationDialog } from '../../../core/dialogs/confirmation-dialog';
import type { ConfirmationDialogData } from '../../../core/models/confirmation-dialog.model';
import {
  ApiError,
  ApiFieldError,
  getApiErrorMessage,
  isUncertainApiFailure,
} from '../../../core/models/api-error.model';
import { queryParamsEqual } from '../../../core/routing/query-params';
import { parsePositiveInteger, sameApiPayload } from '../../../core/models/api-validation';
import { UnsavedChangesProtectionService } from '../routing/unsaved-changes-protection.service';
import { QuestionBankApiService } from '../question-bank/question-bank-api.service';
import {
  QuestionDifficulty,
  QUESTION_DIFFICULTIES,
  QUESTION_TYPES,
  questionTypeLabel,
  QuestionListQuery,
  QuestionListResponse,
  QuestionSubject,
  QuestionType,
  TeacherQuestion,
} from '../../../core/models/question-bank.model';
import { TeacherExamsApiService } from './teacher-exams-api.service';
import {
  createExamForm,
  createSelection,
  fromLocalDateTime,
  getPublishReadiness,
  MAX_EXAM_QUESTIONS,
  savedDraftRequest,
  toLocalDateTime,
  savedPublishedRequest,
} from './exam-builder-form';
import {
  ExamQuestionInfo,
  TeacherExamDetail,
  ExamSaveRequest,
  ExamSaveStatus,
  TeacherExamSettings,
  SelectionGroup,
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
  private readonly requests = new PageRequests();
  private readonly examsApi = inject(TeacherExamsApiService);
  private readonly questionsApi = inject(QuestionBankApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly dialog = inject(MatDialog);
  private readonly leaveProtection = inject(UnsavedChangesProtectionService);
  private readonly pickerRequests = new Subject<QuestionListQuery>();
  private readonly errorScrollRequests = signal(0);
  private lastErrorScrollRequest = 0;

  protected readonly form = createExamForm();

  protected readonly difficultyOptions = QUESTION_DIFFICULTIES;
  protected readonly typeOptions = QUESTION_TYPES;
  protected readonly pageSizes = PICKER_PAGE_SIZES;
  protected readonly localTimeZone =
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';

  protected readonly pickerSearchControl = new FormControl('', { nonNullable: true });
  protected readonly pickerSubjectControl = new FormControl<number | null>(null);
  protected readonly pickerTopicControl = new FormControl('', { nonNullable: true });
  protected readonly pickerDifficultyControl = new FormControl<QuestionDifficulty | null>(null);
  protected readonly pickerTypeControl = new FormControl<QuestionType | null>(null);

  protected readonly isEditing = this.route.snapshot.paramMap.has('examId');
  protected readonly examId = signal(
    parsePositiveInteger(this.route.snapshot.paramMap.get('examId')),
  );
  protected readonly exam = signal<TeacherExamDetail | null>(null);
  protected readonly classes = signal<readonly TeacherExamDetail['classes'][number][]>([]);
  protected readonly subjects = signal<readonly QuestionSubject[]>([]);
  private readonly _questionDetails = signal<ReadonlyMap<number, ExamQuestionInfo>>(new Map());
  protected readonly pickerQuery = signal<QuestionListQuery>(DEFAULT_PICKER_QUERY);
  protected readonly availableQuestions = signal<readonly TeacherQuestion[]>([]);
  protected readonly pickerMeta = signal<QuestionListResponse['meta'] | null>(null);
  protected readonly isLoading = signal(false);
  protected readonly isLoadingClasses = signal(false);
  protected readonly isLoadingSubjects = signal(false);
  protected readonly isLoadingQuestions = signal(false);
  protected readonly saveStatus = signal<ExamSaveStatus>('idle');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly classesError = signal<string | null>(null);
  protected readonly subjectsError = signal<string | null>(null);
  protected readonly pickerError = signal<string | null>(null);
  protected readonly domainError = signal<string | null>(null);
  // A domain error applies to the exam as a whole, rather than a single form field.
  protected readonly fieldErrors = signal<readonly ApiFieldError[]>([]);
  protected pendingSaveForPublish = false;
  private initialFormValue = '';
  private readonly formValue = signal(this.form.getRawValue());
  protected readonly isPublished = computed(() => this.exam()?.status === 'published');
  protected readonly closingTimeLocked = signal(false);
  protected readonly selectedQuestions = this.form.controls.questions;
  protected readonly topics = computed(() => {
    const subjectId = this.pickerQuery().subjectId;
    return this.subjects().find((subject) => subject.id === subjectId)?.topics ?? [];
  });
  protected readonly questionCount = computed(() => this.formValue().questions.length);
  protected readonly totalMarks = computed(() =>
    this.formValue().questions.reduce((total, question) => total + (question.marks ?? 0), 0),
  );
  protected readonly saveBlocked = computed(() => {
    const status = this.saveStatus();
    return status !== 'idle' && status !== 'retry-save' && status !== 'retry-publish';
  });
  protected readonly hasUnsavedChanges = computed(
    () => this.saveBlocked() || JSON.stringify(this.formValue()) !== this.initialFormValue,
  );
  protected readonly publishReadiness = computed(() => {
    this.formValue();
    return getPublishReadiness(this.form, this._questionDetails());
  });

  protected readonly listQueryParams: Params = { ...this.route.snapshot.queryParams };

  constructor() {
    // Changing filters cancels the previous list request.
    this.pickerRequests
      .pipe(
        switchMap((query) => this.loadPickerQuestions(query)),
        takeUntilDestroyed(),
      )
      .subscribe();

    const examId = this.examId();
    if (this.isEditing) {
      if (examId === null) {
        this.errorMessage.set('The exam ID is invalid.');
      } else {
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
    effect(() => {
      const request = this.errorScrollRequests();
      const hasError =
        this.errorMessage() !== null ||
        this.classesError() !== null ||
        this.subjectsError() !== null ||
        this.pickerError() !== null ||
        this.domainError() !== null ||
        this.fieldErrors().length > 0 ||
        this.saveStatus() === 'conflict' ||
        this.saveStatus() === 'uncertain-save' ||
        this.saveStatus() === 'uncertain-publish';

      if (!hasError && request === this.lastErrorScrollRequest) return;
      this.lastErrorScrollRequest = request;
      this.scrollToFirstError();
    });
    toObservable(this.exam)
      .pipe(
        switchMap((exam) => {
          this.closingTimeLocked.set(false);
          if (exam?.status !== 'published' || !exam.closesAt) return EMPTY;
          const deadline = exam.state === 'closed' ? 0 : Date.parse(exam.closesAt);
          return waitUntil(deadline).pipe(map(() => exam));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((exam) => this.lockClosingTime(exam));

    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.formValue.set(this.form.getRawValue());
      this.domainError.set(null);
      if (this.fieldErrors().length > 0) {
        this.fieldErrors.set([]);
        this.errorMessage.set(null);
      }
    });

    this.pickerSearchControl.valueChanges
      .pipe(
        debounceTime(350),
        map((value) => value.trim()),
        distinctUntilChanged(),
        takeUntilDestroyed(),
      )
      .subscribe((q) => this.updatePickerQuery({ q, page: 1 }));
    this.pickerSubjectControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((subjectId) => {
        this.pickerTopicControl.setValue('', { emitEvent: false });
        this.updatePickerQuery({ subjectId, topic: '', page: 1 });
      });
    this.pickerTopicControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((topic) => this.updatePickerQuery({ topic, page: 1 }));
    this.pickerDifficultyControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((difficulty) => this.updatePickerQuery({ difficulty, page: 1 }));
    this.pickerTypeControl.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed())
      .subscribe((type) => this.updatePickerQuery({ type, page: 1 }));

    this.loadClasses();
    this.loadSubjects();
    this.pickerRequests.next(DEFAULT_PICKER_QUERY);
    this.captureInitialFormValue();
  }

  canDeactivate(): boolean | Observable<boolean> {
    return this.leaveProtection.canDeactivate();
  }

  protected retryExam(): void {
    const examId = this.examId();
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
    this.pickerRequests.next(this.pickerQuery());
  }

  protected onPickerPage(event: PageEvent): void {
    this.updatePickerQuery({ page: event.pageIndex + 1, limit: event.pageSize });
  }

  protected readonly questionTypeLabel = questionTypeLabel;

  protected className(classId: number): string {
    return (
      this.classes().find((teacherClass) => teacherClass.id === classId)?.name ?? `Class ${classId}`
    );
  }

  protected assignedClasses(): string {
    const classIds = this.form.controls.classIds.value;
    return classIds.length
      ? classIds.map((classId) => this.className(classId)).join(', ')
      : 'No classes';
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
    // If the exam is published or saving is blocked, do not allow adding questions.
    if (
      this.isPublished() ||
      this.saveBlocked() ||
      question.status !== 'active' ||
      this.isQuestionSelected(question.id) ||
      this.selectedQuestions.length >= MAX_EXAM_QUESTIONS
    ) {
      return;
    }
    this.cacheQuestion(questionInfo(question));
    this.selectedQuestions.push(createSelection(question.id, question.marks));
    this.form.markAsDirty();
  }

  protected removeQuestion(index: number): void {
    if (this.isPublished() || this.saveBlocked()) {
      return;
    }
    this.selectedQuestions.removeAt(index);
    this.form.markAsDirty();
  }

  protected reorderQuestion(event: CdkDragDrop<SelectionGroup[]>): void {
    this.moveQuestion(event.previousIndex, event.currentIndex - event.previousIndex);
  }

  protected moveQuestion(index: number, offset: number): void {
    if (this.isPublished() || this.saveBlocked()) {
      return;
    }
    const target = index + offset;
    if (target < 0 || target >= this.selectedQuestions.length) {
      return;
    }
    moveItemInArray(this.selectedQuestions.controls, index, target);
    this.selectedQuestions.updateValueAndValidity();
    this.form.markAsDirty();
  }

  protected saveDraft(): void {
    this.saveCurrentExam(false);
  }

  protected publish(): void {
    if (!this.canSave() || this.isPublished()) return;
    this.errorScrollRequests.update((count) => count + 1);
    this.form.markAllAsTouched();
    if (!this.validatePublication()) return;

    const questionCount = this.selectedQuestions.length;
    const totalMarks = this.totalMarks();
    const classes = this.form.controls.classIds.value.length;
    const message =
      `Publish "${this.form.controls.title.value.trim()}"? The latest draft will be saved first. ` +
      `This publishes ${questionCount} question${questionCount === 1 ? '' : 's'} ` +
      `(${totalMarks} marks) to ${classes} ` +
      `class${classes === 1 ? '' : 'es'}; assigned students can access it during its scheduled availability. ` +
      'After publication, duration, pass percentage, opening time, classes, questions, and settings are locked.';

    const previousStatus = this.saveStatus();
    this.setSaveStatus('confirming');
    this.requests.run(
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
        }),
        this.destroyRef,
      ).afterClosed(),
      {
        next: (confirmed) => {
          this.setSaveStatus(previousStatus);
          if (confirmed) {
            this.saveCurrentExam(true);
          }
        },
      },
    );
  }

  private canSave(): boolean {
    return !this.saveBlocked() && !this.isLoading() && (!this.isEditing || this.exam() !== null);
  }

  private validatePublication(): boolean {
    // Recheck current time as well as form values before publishing.
    this.formValue.set(this.form.getRawValue());
    const errors = this.publishReadiness();
    if (!this.form.invalid && errors.length === 0) return true;
    const requirements = errors.length ? errors.join('; ') : 'correct the invalid form fields';
    this.domainError.set('Complete the publishing requirements: ' + requirements + '.');
    return false;
  }

  private saveCurrentExam(publishAfterSave: boolean): void {
    if (!this.canSave()) return;
    this.clearServerErrors();
    this.errorScrollRequests.update((count) => count + 1);
    this.form.markAllAsTouched();
    if (!this.isPublished()) {
      this.form.controls.opensAt.updateValueAndValidity({ onlySelf: true });
      this.form.controls.closesAt.updateValueAndValidity({ onlySelf: true });
      this.form.updateValueAndValidity({ onlySelf: true });
    }

    this.resetSaveState();
    this.pendingSaveForPublish = publishAfterSave;
    if (publishAfterSave) {
      if (!this.validatePublication()) return;
    } else {
      this.formValue.set(this.form.getRawValue());
      const invalid = this.isPublished()
        ? this.form.controls.title.invalid || this.form.controls.instructions.invalid
        : this.form.invalid;
      if (invalid) return;
    }

    if (
      !this.isPublished() &&
      this.selectedQuestions.controls.some(
        (selection) => !this._questionDetails().has(selection.controls.questionId.value),
      )
    ) {
      this.domainError.set('Remove unavailable questions before saving this draft.');
      return;
    }

    const saveRequest = this.formSaveRequest();
    if (!saveRequest) {
      if (!this.domainError())
        this.domainError.set('Enter valid opening and closing times before saving.');
      return;
    }

    this.setSaveStatus('saving');
    this.errorMessage.set(null);
    this.requests.run(this.saveExamRequest(saveRequest), {
      next: (saved) => {
        if (publishAfterSave) {
          this.publishSavedDraft(saved, saveRequest);
        } else {
          this.finishSave(saved);
        }
      },
      error: (error) => this.handleSaveError(error, saveRequest, publishAfterSave),
      finalize: () => {
        if (this.saveStatus() === 'saving') this.setSaveStatus('idle');
      },
    });
  }

  private saveExamRequest(saveRequest: ExamSaveRequest) {
    const examId = this.examId();
    const request$ =
      examId === null
        ? this.examsApi.createExam(saveRequest)
        : this.examsApi.updateExam(examId, saveRequest);

    const current = this.exam();

    if (current?.status !== 'published' || saveRequest.closesAt === current.closesAt)
      return request$;
    return this.examsApi.getExam(current.id).pipe(
      catchError(() => {
        this.errorMessage.set('Could not verify whether the exam is still open. Try again.');
        return EMPTY;
      }),
      switchMap((latest) => {
        if (this.hasExamClosed(latest)) {
          this.exam.set(latest);
          this.lockClosingTime(latest);
          this.domainError.set('The exam has closed. Its closing time cannot be changed.');
          return EMPTY;
        }
        if (latest.closesAt !== current.closesAt) {
          this.setSaveStatus('conflict');
          return EMPTY;
        }
        return request$;
      }),
    );
  }

  protected retrySave(): void {
    if (this.saveStatus() === 'retry-publish') {
      const examId = this.examId();
      if (this.hasUnsavedChanges()) {
        this.saveCurrentExam(true);
      } else if (examId !== null) {
        this.publishDraftById(examId);
      }
    } else if (this.saveStatus() === 'retry-save') {
      this.saveCurrentExam(this.pendingSaveForPublish);
    }
  }

  protected checkSaveOutcome(): void {
    const examId = this.examId();
    if (examId === null) return;
    if (this.saveStatus() === 'uncertain-publish') {
      this.verifyPublication(examId, this.publishFailureCause);
    } else if (this.saveStatus() === 'uncertain-save' && this.pendingSave) {
      this.verifySavedExam(examId, this.pendingSave, this.pendingSaveForPublish);
    }
  }

  protected cancel(): void {
    this.leaveProtection.allowLeaving();
    this.returnToExamList();
  }

  private pendingSave: ExamSaveRequest | null = null;
  private publishFailureCause: unknown | null = null;

  private loadExam(examId: number): void {
    if (this.isLoading()) return;
    this.isLoading.set(true);
    this.errorMessage.set(null);
    this.requests.run(this.examsApi.getExam(examId), {
      next: (exam) => {
        if (exam) {
          this.acceptExam(exam);
        }
      },
      error: (error) =>
        this.errorMessage.set(getApiErrorMessage(error, 'Unable to load this exam.')),
      finalize: () => this.isLoading.set(false),
    });
  }

  private acceptExam(exam: TeacherExamDetail): void {
    this.exam.set(exam);
    this.form.controls.questions.clear({ emitEvent: false }); // false because we will patchValue later, which will emit a value change event.
    const questionDetails = new Map<number, ExamQuestionInfo>();
    for (const item of exam.questions) {
      this.form.controls.questions.push(createSelection(item.questionId, item.marks), {
        emitEvent: false,
      });
      if (item.question) {
        questionDetails.set(item.questionId, item.question);
      }
    }
    this._questionDetails.set(questionDetails);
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
    this.captureInitialFormValue();
    this.leaveProtection.reset();
    this.resetSaveState();
    this.clearServerErrors();
  }

  private disablePublishedFields(): void {
    this.form.controls.durationMinutes.disable({ emitEvent: false });
    this.form.controls.passPercentage.disable({ emitEvent: false });
    this.form.controls.opensAt.disable({ emitEvent: false });
    this.form.controls.classIds.disable({ emitEvent: false });
    this.form.controls.questions.disable({ emitEvent: false });
    this.form.controls.settings.disable({ emitEvent: false });
    const exam = this.exam();
    if (this.closingTimeLocked() || (exam && this.hasExamClosed(exam))) {
      this.form.controls.closesAt.disable({ emitEvent: false });
    }
  }

  private hasExamClosed(exam: TeacherExamDetail): boolean {
    return (
      exam.status === 'published' &&
      (exam.state === 'closed' || (!!exam.closesAt && Date.parse(exam.closesAt) <= Date.now()))
    );
  }

  private lockClosingTime(exam: TeacherExamDetail): void {
    this.closingTimeLocked.set(true);
    const control = this.form.controls.closesAt;
    const original = toLocalDateTime(exam.closesAt);
    if (control.value !== original) {
      control.setValue(original, { emitEvent: false });
      this.formValue.set(this.form.getRawValue());
      this.domainError.set('The exam has closed. Its closing time cannot be changed.');
    }
    control.disable({ emitEvent: false });
  }

  private loadClasses(): void {
    this.isLoadingClasses.set(true);
    this.classesError.set(null);
    this.requests.run(this.examsApi.getClasses(), {
      next: (response) => this.classes.set(response.data),
      error: (error) => this.classesError.set(getApiErrorMessage(error, 'Unable to load classes.')),
      finalize: () => this.isLoadingClasses.set(false),
    });
  }

  private loadSubjects(): void {
    this.isLoadingSubjects.set(true);
    this.subjectsError.set(null);
    this.requests.run(this.questionsApi.getSubjects(), {
      next: (subjects) => this.subjects.set(subjects),
      error: (error) =>
        this.subjectsError.set(getApiErrorMessage(error, 'Unable to load subjects.')),
      finalize: () => this.isLoadingSubjects.set(false),
    });
  }

  private updatePickerQuery(update: Partial<QuestionListQuery>): void {
    const query = { ...this.pickerQuery(), ...update, status: 'active' as const };
    if (queryParamsEqual(query, this.pickerQuery())) {
      return;
    }
    this.pickerQuery.set(query);
    this.pickerSearchControl.setValue(query.q, { emitEvent: false });
    this.pickerSubjectControl.setValue(query.subjectId, { emitEvent: false });
    this.pickerTopicControl.setValue(query.topic, { emitEvent: false });
    this.pickerDifficultyControl.setValue(query.difficulty, { emitEvent: false });
    this.pickerTypeControl.setValue(query.type, { emitEvent: false });
    this.pickerRequests.next(query);
  }

  private loadPickerQuestions(query: QuestionListQuery) {
    this.isLoadingQuestions.set(true);
    this.pickerError.set(null);

    return this.questionsApi.getQuestions(query).pipe(
      tap((response) => {
        if (response.meta.page > response.meta.totalPages) {
          this.updatePickerQuery({ page: response.meta.totalPages });
          return;
        }

        this.availableQuestions.set(response.data);
        this.pickerMeta.set(response.meta);
        const details = new Map(this._questionDetails());
        for (const question of response.data) {
          details.set(question.id, questionInfo(question));
        }
        this._questionDetails.set(details);
      }),
      catchError((error: unknown) => {
        this.pickerError.set(getApiErrorMessage(error, 'Unable to load available questions.'));
        this.availableQuestions.set([]);
        this.pickerMeta.set(null);
        return EMPTY;
      }),
      finalize(() => this.isLoadingQuestions.set(false)),
    );
  }

  private cacheQuestion(question: ExamQuestionInfo): void {
    this._questionDetails.update((details) => {
      const updated = new Map(details);
      updated.set(question.id, question);
      return updated;
    });
  }

  private formSaveRequest(): ExamSaveRequest | null {
    const values = this.form.getRawValue();
    const current = this.exam();
    if (
      current?.status === 'published' &&
      current.closesAt &&
      (this.closingTimeLocked() || this.hasExamClosed(current))
    ) {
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
      if (closesAt !== current.closesAt && new Date(closesAt).getTime() <= Date.now()) {
        this.domainError.set('A changed closing time must be in the future.');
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
          ? (values.settings.negativeMarking.deduction ?? 0)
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

  private publishSavedDraft(saved: TeacherExamDetail, request: ExamSaveRequest): void {
    this.examId.set(saved.id);
    if (saved.status === 'published') {
      this.acceptExam(saved);
      this.verifyPublication(saved.id, null);
      return;
    }

    if (!sameApiPayload(savedDraftRequest(saved), request)) {
      this.exam.set(saved);
      this.setSaveStatus('conflict');
      this.errorMessage.set(
        'The saved exam differs from the configuration you confirmed. Review the saved draft before publishing.',
      );
      return;
    }

    this.acceptExam(saved);
    this.publishDraftById(saved.id);
  }

  private publishDraftById(examId: number): void {
    if (this.saveBlocked() || this.isLoading()) return;

    const exam = this.exam();
    if (!exam || exam.id !== examId || exam.status !== 'draft') {
      this.setSaveStatus('uncertain-publish');
      this.errorMessage.set(
        'The current server exam is not a confirmed draft. Check its status before publishing.',
      );
      return;
    }

    if (!this.validatePublication()) return;

    this.publishFailureCause = null;
    this.setSaveStatus('publishing');
    this.errorMessage.set(null);
    this.requests.run(this.examsApi.publishExam(examId), {
      next: (published) => {
        if (!published) return;
        const cause =
          published.status === 'published'
            ? null
            : new Error('The server did not confirm the publication.');
        this.verifyPublication(examId, cause);
      },
      error: (error) => {
        this.verifyPublication(examId, error);
      },
      finalize: () => {
        if (this.saveStatus() === 'publishing') this.setSaveStatus('idle');
      },
    });
  }

  private verifyPublication(examId: number, cause: unknown): void {
    this.publishFailureCause = cause;
    this.setSaveStatus('checking-publish');
    this.errorMessage.set(null);
    this.requests.run(this.examsApi.getExam(examId), {
      next: (serverExam) => {
        if (!serverExam) return;

        if (serverExam.status === 'published') {
          this.finishPublish(serverExam);
          return;
        }

        const baseline = this.exam();
        if (
          !baseline ||
          baseline.status !== 'draft' ||
          !sameApiPayload(savedDraftRequest(serverExam), savedDraftRequest(baseline))
        ) {
          this.setSaveStatus('conflict');
          this.errorMessage.set(
            'The server confirms this exam is still a draft, but its saved configuration changed. Reload and review it before publishing.',
          );
          return;
        }

        this.exam.set(serverExam);
        this.refreshQuestionDetails(serverExam);

        if (cause === null) {
          this.setSaveStatus('uncertain-publish');
          this.errorMessage.set(
            'The publish response and current exam status disagree. Check the publish status again before retrying.',
          );
          return;
        }

        if (cause instanceof ApiError && cause.fieldErrors) {
          this.fieldErrors.set(
            Object.entries(cause.fieldErrors).map(([field, message]) => ({ field, message })),
          );
        }

        if (
          isUncertainApiFailure(cause) ||
          (cause instanceof ApiError &&
            (cause.code === 'SIMULATED_ERROR' || cause.code === 'SERVER_ERROR'))
        ) {
          this.setSaveStatus('retry-publish');
          this.errorMessage.set(
            getApiErrorMessage(cause, 'The publish outcome was uncertain.') +
              ' The server confirms the exam remains an unchanged draft. You can safely retry.',
          );
        } else {
          this.setSaveStatus('idle');
          this.errorMessage.set(
            getApiErrorMessage(cause, 'The exam was not published. Review the server response.'),
          );
        }
      },
      error: () => {
        this.setSaveStatus('uncertain-publish');
        this.errorMessage.set(
          'The publish outcome could not be verified. Check the exam status before retrying.',
        );
      },
      finalize: () => {
        if (this.saveStatus() === 'checking-publish') this.setSaveStatus('uncertain-publish');
      },
    });
  }

  private finishPublish(published: TeacherExamDetail): void {
    this.acceptExam(published);
    this.leaveProtection.allowLeaving();
    this.returnToExamList();
  }

  private setSaveStatus(status: ExamSaveStatus): void {
    this.saveStatus.set(status);
    this.syncFormDisabledState();
  }

  private syncFormDisabledState(): void {
    if (this.saveBlocked()) {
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

  private handleSaveError(
    error: unknown,
    request: ExamSaveRequest,
    publishAfterSave: boolean,
  ): void {
    if (error instanceof ApiError && error.fieldErrors) {
      this.fieldErrors.set(
        Object.entries(error.fieldErrors).map(([field, message]) => ({ field, message })),
      );
    }

    if (
      error instanceof ApiError &&
      (error.code === 'SERVER_ERROR' || error.code === 'SIMULATED_ERROR')
    ) {
      this.setSaveStatus('retry-save');
      this.errorMessage.set(error.message + ' The exam was not changed. You can try again.');
      return;
    }

    if (isUncertainApiFailure(error)) {
      const examId = this.examId();
      if (examId !== null) {
        this.pendingSave = request;
        this.verifySavedExam(examId, request, publishAfterSave);
      } else {
        this.setSaveStatus('uncertain-save');
        this.errorMessage.set(
          'The draft may have been created. Return to the exam list and refresh before trying again.',
        );
      }
      return;
    }

    this.errorMessage.set(getApiErrorMessage(error, 'Unable to save the exam.'));
  }

  private verifySavedExam(
    examId: number,
    request: ExamSaveRequest,
    publishAfterSave: boolean,
  ): void {
    this.setSaveStatus('checking-save');
    this.errorMessage.set(null);
    this.requests.run(this.examsApi.getExam(examId), {
      next: (serverExam) => {
        if (!serverExam) return;

        const serverRequest =
          publishAfterSave || serverExam.status === 'draft'
            ? savedDraftRequest(serverExam)
            : savedPublishedRequest(serverExam);
        if (sameApiPayload(serverRequest, request)) {
          if (publishAfterSave) {
            this.publishSavedDraft(serverExam, request);
          } else {
            this.finishSave(serverExam);
          }
          return;
        }

        const baseline = this.exam();
        const baselineRequest = baseline
          ? baseline.status === 'draft'
            ? savedDraftRequest(baseline)
            : savedPublishedRequest(baseline)
          : null;
        if (
          baseline &&
          serverExam.status === baseline.status &&
          sameApiPayload(serverRequest, baselineRequest)
        ) {
          this.pendingSave = null;
          this.setSaveStatus('retry-save');
          this.errorMessage.set('The server confirms the exam is unchanged. You can safely retry.');
        } else {
          this.pendingSave = null;
          this.setSaveStatus('conflict');
          this.errorMessage.set(
            'The server exam changed. Reload the server version before saving again.',
          );
        }
      },
      error: () => {
        this.setSaveStatus('uncertain-save');
        this.errorMessage.set(
          'The save outcome could not be verified. Check the save outcome before retrying.',
        );
      },
      finalize: () => {
        if (this.saveStatus() === 'checking-save') this.setSaveStatus('uncertain-save');
      },
    });
  }

  private finishSave(saved: TeacherExamDetail): void {
    this.exam.set(saved);
    this.resetSaveState();
    this.captureInitialFormValue();
    this.leaveProtection.allowLeaving();
    this.returnToExamList();
  }

  private resetSaveState(): void {
    this.pendingSave = null;
    this.pendingSaveForPublish = false;
    this.publishFailureCause = null;
    this.setSaveStatus('idle');
  }

  private clearServerErrors(): void {
    this.fieldErrors.set([]);
    this.errorMessage.set(null);
    this.domainError.set(null);
  }

  private captureInitialFormValue(): void {
    const value = this.form.getRawValue();
    this.initialFormValue = JSON.stringify(value);
    this.formValue.set(value);
  }

  private returnToExamList(): void {
    this.router.navigate(['/teacher/exams'], {
      queryParams: this.listQueryParams,
    });
  }

  private scrollToFirstError(): void {
    const view = this.host.nativeElement.ownerDocument.defaultView;
    view?.requestAnimationFrame(() => {
      const error = this.host.nativeElement.querySelector('[role="alert"], mat-error');
      error?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
}
