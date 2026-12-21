import { TitleCasePipe } from '@angular/common';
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
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { CanDeactivateAware } from '../../../core/guards/can-deactivate.guard';
import { ApiError } from '../../../core/models/api-error.model';
import { UnsavedChangesProtectionService } from '../routing/unsaved-changes-protection.service';
import { QuestionBankApiService } from './question-bank-api.service';
import {
  QuestionDifficulty,
  QuestionMutation,
  QuestionOption,
  QuestionSubject,
  QuestionType,
  TeacherQuestion,
} from '../../../core/models/question-bank.model';

interface OptionControls {
  readonly id: FormControl<string | null>;
  readonly text: FormControl<string>;
  readonly isCorrect: FormControl<boolean>;
}

interface QuestionFormControls {
  readonly subjectId: FormControl<number | null>;
  readonly topic: FormControl<string>;
  readonly difficulty: FormControl<QuestionDifficulty | null>;
  readonly marks: FormControl<number | null>;
  readonly text: FormControl<string>;
  readonly type: FormControl<QuestionType>;
  readonly options: FormArray<FormGroup<OptionControls>>;
  readonly correctAnswer: FormControl<boolean | null>;
  readonly acceptedAnswers: FormArray<FormControl<string>>;
  readonly caseSensitive: FormControl<boolean>;
}

type OptionFormGroup = FormGroup<OptionControls>;
type QuestionForm = FormGroup<QuestionFormControls>;

interface QuestionFormValue {
  readonly subjectId: number | null;
  readonly topic: string;
  readonly difficulty: QuestionDifficulty | null;
  readonly marks: number | null;
  readonly text: string;
  readonly type: QuestionType;
  readonly options: readonly {
    readonly id: string | null;
    readonly text: string;
    readonly isCorrect: boolean;
  }[];
  readonly correctAnswer: boolean | null;
  readonly acceptedAnswers: readonly string[];
  readonly caseSensitive: boolean;
}

interface ServerFieldError {
  readonly field: string;
  readonly message: string;
}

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

function questionValidator(control: AbstractControl): ValidationErrors | null {
  const form = control as QuestionForm;
  const type = form.controls.type.value;
  const errors: ValidationErrors = {};

  if (type === 'single' || type === 'multiple') {
    const options = form.controls.options.controls;
    const correctCount = options.filter((option) => option.controls.isCorrect.value).length;
    const optionTexts = options.map((option) => option.controls.text.value.trim());
    const normalizedOptions = optionTexts
      .filter(Boolean);

    if (options.length < 2 || options.length > 6) {
      errors['optionCount'] = true;
    }
    if (optionTexts.some((text) => !text || text.length > 300)) {
      errors['optionTextInvalid'] = true;
    }
    if ((type === 'single' && correctCount !== 1) || (type === 'multiple' && correctCount < 1)) {
      errors['correctOptionCount'] = true;
    }
    if (new Set(normalizedOptions).size !== normalizedOptions.length) {
      errors['duplicateOptions'] = true;
    }
  }

  if (type === 'truefalse' && typeof form.controls.correctAnswer.value !== 'boolean') {
    errors['correctAnswerRequired'] = true;
  }

  if (type === 'text') {
    const answers = form.controls.acceptedAnswers.controls.map((answer) => answer.value);
    if (answers.length < 1 || answers.length > 10) {
      errors['acceptedAnswerCount'] = true;
    }
    if (answers.some((answer) => !answer.trim() || answer.trim().length > 100)) {
      errors['acceptedAnswerInvalid'] = true;
    }
    const caseSensitive = form.controls.caseSensitive.value;
    const normalizedAnswers = answers
      .map((answer) => answer.trim().replace(/\s+/g, ' '))
      .filter(Boolean)
      .map((answer) => (caseSensitive ? answer : answer.toLowerCase()));
    if (new Set(normalizedAnswers).size !== normalizedAnswers.length) {
      errors['duplicateAcceptedAnswers'] = true;
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

function toQuestionMutation(question: TeacherQuestion): QuestionMutation {
  const base = {
    subjectId: question.subjectId,
    topic: question.topic,
    difficulty: question.difficulty,
    text: question.text,
    marks: question.marks,
  };
  switch (question.type) {
    case 'single':
    case 'multiple':
      return {
        ...base,
        type: question.type,
        options: question.options.map((option: QuestionOption) => ({
          id: option.id,
          text: option.text,
          isCorrect: option.isCorrect,
        })),
      };
    case 'truefalse':
      return { ...base, type: 'truefalse', correctAnswer: question.correctAnswer };
    case 'text':
      return {
        ...base,
        type: 'text',
        acceptedAnswers: question.acceptedAnswers,
        caseSensitive: question.caseSensitive,
      };
  }
}

function sameMutation(left: QuestionMutation, right: QuestionMutation): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

@Component({
  selector: 'app-question-editor-page',
  imports: [
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    ReactiveFormsModule,
    RouterLink,
    TitleCasePipe,
  ],
  providers: [UnsavedChangesProtectionService],
  templateUrl: './question-editor-page.html',
  styleUrl: './question-editor-page.scss',
})
export class QuestionEditorPage implements CanDeactivateAware {
  private readonly api = inject(QuestionBankApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly leaveProtection = inject(UnsavedChangesProtectionService);

  protected readonly form: QuestionForm = new FormGroup<QuestionFormControls>(
    {
      subjectId: new FormControl<number | null>(null, Validators.required),
      topic: new FormControl('', { nonNullable: true, validators: [isNonBlank] }),
      difficulty: new FormControl<QuestionDifficulty | null>(null, Validators.required),
      marks: new FormControl<number | null>(null, [
        Validators.required,
        Validators.min(1),
        Validators.max(10),
        Validators.pattern(/^\d+$/),
      ]),
      text: new FormControl('', {
        nonNullable: true,
        validators: [isNonBlank, trimmedLength(5, 1000)],
      }),
      type: new FormControl<QuestionType>('single', { nonNullable: true }),
      options: new FormArray<FormGroup<OptionControls>>([
        this.createOption(),
        this.createOption(),
      ]),
      correctAnswer: new FormControl<boolean | null>(null),
      acceptedAnswers: new FormArray<FormControl<string>>([this.createAcceptedAnswer()]),
      caseSensitive: new FormControl(false, { nonNullable: true }),
    },
    { validators: questionValidator },
  );

  protected readonly difficulties: readonly QuestionDifficulty[] = ['easy', 'medium', 'hard'];
  protected readonly questionTypes: readonly QuestionType[] = ['single', 'multiple', 'truefalse', 'text'];

  private readonly _questionId = signal<number | null>(null);
  private readonly _question = signal<TeacherQuestion | null>(null);
  private readonly _subjects = signal<readonly QuestionSubject[]>([]);
  private readonly _subjectsLoading = signal(true);
  private readonly _isLoading = signal(false);
  private readonly _isSaving = signal(false);
  private readonly _isReconciling = signal(false);
  private readonly _errorMessage = signal<string | null>(null);
  private readonly _canRetryMutation = signal(false);
  private readonly _mutationUncertain = signal(false);
  private readonly _fieldErrors = signal<Readonly<Record<string, string>>>({});
  private readonly _pendingMutation = signal<QuestionMutation | null>(null);
  private readonly _serverConflict = signal(false);
  private readonly _selectedSubjectId = signal<number | null>(null);
  private readonly _validRoute = signal(true);
  private readonly _editRoute = signal(false);
  private readonly _domainError = signal<string | null>(null);
  private readonly _initialFormValue = signal<QuestionFormValue | null>(null);
  private readonly _formRevision = signal(0);

  protected readonly questionId = this._questionId.asReadonly();
  protected readonly question = this._question.asReadonly();
  protected readonly subjects = this._subjects.asReadonly();
  protected readonly subjectsLoading = this._subjectsLoading.asReadonly();
  protected readonly isLoading = this._isLoading.asReadonly();
  protected readonly isSaving = this._isSaving.asReadonly();
  protected readonly isReconciling = this._isReconciling.asReadonly();
  protected readonly errorMessage = this._errorMessage.asReadonly();
  protected readonly canRetryMutation = this._canRetryMutation.asReadonly();
  protected readonly mutationUncertain = this._mutationUncertain.asReadonly();
  protected readonly serverConflict = this._serverConflict.asReadonly();
  protected readonly domainError = this._domainError.asReadonly();
  protected readonly isEditing = computed(() => this._editRoute());
  protected readonly topics = computed(() => {
    const subjectId = this._selectedSubjectId();
    return this._subjects().find((subject) => subject.id === subjectId)?.topics ?? [];
  });
  protected readonly serverFieldErrors = computed<readonly ServerFieldError[]>(() =>
    Object.entries(this._fieldErrors()).map(([field, message]) => ({ field, message })),
  );
  protected readonly listQueryParams: Params = { ...this.route.snapshot.queryParams };
  protected readonly hasUnsavedChanges = computed(() => {
    this._formRevision();
    const initial = this._initialFormValue();
    return initial !== null && JSON.stringify(this.form.getRawValue()) !== JSON.stringify(initial);
  });

  constructor() {
    const rawId = this.route.snapshot.paramMap.get('questionId');
    if (rawId !== null) {
      this._editRoute.set(true);
      const questionId = /^[1-9]\d*$/.test(rawId) ? Number(rawId) : Number.NaN;
      if (!Number.isSafeInteger(questionId)) {
        this._validRoute.set(false);
        this._errorMessage.set('The question ID is invalid.');
      } else {
        this._questionId.set(questionId);
        this.loadQuestion(questionId);
      }
    }

    this.loadSubjects();

    this.form.controls.subjectId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this._selectedSubjectId.set(this.form.controls.subjectId.value);
        this.form.controls.topic.setValue('', { emitEvent: false });
        this.clearServerErrors();
        this._domainError.set(null);
      });

    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this._formRevision.update((revision) => revision + 1);
      if (Object.keys(this._fieldErrors()).length > 0) {
        this.clearServerErrors();
      }
    });

    this.captureInitialFormValue();
    this.leaveProtection.configure(() => this.hasUnsavedChanges(), {
      title: 'Leave without saving?',
      message: 'Your question changes have not been saved. Leave this page and discard them?',
      confirmLabel: 'Leave page',
      destructive: true,
    });
    effect(() => {
      this.hasUnsavedChanges();
      this.leaveProtection.syncBeforeUnload();
    });
  }

  canDeactivate(): boolean | Promise<boolean> {
    return this.leaveProtection.canDeactivate();
  }

  protected get options(): FormArray<FormGroup<OptionControls>> {
    return this.form.controls.options;
  }

  protected get acceptedAnswers(): FormArray<FormControl<string>> {
    return this.form.controls.acceptedAnswers;
  }

  protected addOption(): void {
    if (this.options.length < 6) {
      this.options.push(this.createOption());
      this.form.updateValueAndValidity();
    }
  }

  protected removeOption(index: number): void {
    if (this.options.length > 2) {
      this.options.removeAt(index);
      this.form.updateValueAndValidity();
    }
  }

  protected addAcceptedAnswer(): void {
    if (this.acceptedAnswers.length < 10) {
      this.acceptedAnswers.push(this.createAcceptedAnswer());
      this.form.updateValueAndValidity();
    }
  }

  protected removeAcceptedAnswer(index: number): void {
    if (this.acceptedAnswers.length > 1) {
      this.acceptedAnswers.removeAt(index);
      this.form.updateValueAndValidity();
    }
  }

  protected retrySubjects(): void {
    this.loadSubjects();
  }

  protected retryQuestionLoad(): void {
    const questionId = this._questionId();
    if (questionId !== null) {
      this.loadQuestion(questionId);
    }
  }

  protected async reloadServerQuestion(): Promise<void> {
    const questionId = this._questionId();
    if (questionId === null || this._isReconciling()) {
      return;
    }
    this._isReconciling.set(true);
    try {
      const question = await firstValueFrom(
        this.api.getQuestion(questionId).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (!question) {
        return;
      }

      this.initializeForm(question);
      this._question.set(question);
      this._serverConflict.set(false);
      this._mutationUncertain.set(false);
      this._pendingMutation.set(null);
      this._errorMessage.set(null);
      this.captureInitialFormValue();
      this.leaveProtection.reset();
    } catch (error: unknown) {
      this._errorMessage.set(
        this.getErrorMessage(error, 'Unable to reload the question.'),
      );
    } finally {
      this._isReconciling.set(false);
    }
  }

  protected checkMutationOutcome(): void {
    const questionId = this._questionId();
    const mutation = this._pendingMutation();
    if (questionId === null || mutation === null || this._isReconciling()) {
      return;
    }
    this.reconcileUpdate(questionId, mutation);
  }

  protected async save(): Promise<void> {
    this.clearServerErrors();
    this._domainError.set(null);
    this.form.markAllAsTouched();
    if (
      !this._validRoute() ||
      this.form.invalid ||
      this._isSaving() ||
      this._isLoading() ||
      this._isReconciling() ||
      (this.isEditing() && this._question() === null)
    ) {
      return;
    }

    if (
      this._subjectsLoading() ||
      !this._subjects().some((subject) => subject.id === this.form.controls.subjectId.value) ||
      !this.topics().includes(this.form.controls.topic.value)
    ) {
      this._domainError.set('Choose a topic that belongs to the selected subject.');
      return;
    }

    const mutation = this.toMutation();
    if (!mutation) {
      return;
    }

    this._pendingMutation.set(mutation);
    this._isSaving.set(true);
    this._errorMessage.set(null);
    this._canRetryMutation.set(false);
    this._mutationUncertain.set(false);

    const questionId = this._questionId();
    const request$ =
      questionId === null
        ? this.api.createQuestion(mutation)
        : this.api.updateQuestion(questionId, mutation);

    this.form.disable({ emitEvent: false });
    try {
      const saved = await firstValueFrom(
        request$.pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (saved) {
        this.finishSave(saved);
      }
    } catch (error: unknown) {
      this.handleMutationFailure(error, mutation);
    } finally {
      this._isSaving.set(false);
      this.form.enable({ emitEvent: false });
    }
  }

  protected cancel(): void {
    this.returnToQuestionBank();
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

  private createOption(option?: Partial<QuestionOption>): OptionFormGroup {
    return new FormGroup<OptionControls>({
      id: new FormControl<string | null>(option?.id ?? null),
      text: new FormControl(option?.text ?? '', {
        nonNullable: true,
      }),
      isCorrect: new FormControl(option?.isCorrect ?? false, { nonNullable: true }),
    });
  }

  private createAcceptedAnswer(value = ''): FormControl<string> {
    return new FormControl(value, { nonNullable: true });
  }

  private async loadSubjects(): Promise<void> {
    this._subjectsLoading.set(true);
    try {
      const subjects = await firstValueFrom(
        this.api.getSubjects().pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (subjects) {
        this._subjects.set(subjects);
      }
    } catch (error: unknown) {
      this._errorMessage.set(
        this.getErrorMessage(error, 'Unable to load subjects.'),
      );
    } finally {
      this._subjectsLoading.set(false);
    }
  }

  private async loadQuestion(questionId: number): Promise<void> {
    this._isLoading.set(true);
    this._errorMessage.set(null);
    try {
      const question = await firstValueFrom(
        this.api.getQuestion(questionId).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (!question) {
        return;
      }

      this._question.set(question);
      this.initializeForm(question);
      this.captureInitialFormValue();
      this._domainError.set(null);
    } catch (error: unknown) {
      this._errorMessage.set(
        this.getErrorMessage(error, 'Unable to load this question.'),
      );
    } finally {
      this._isLoading.set(false);
    }
  }

  private initializeForm(question: TeacherQuestion): void {
    this._selectedSubjectId.set(question.subjectId);
    this.form.controls.options.clear();
    this.form.controls.acceptedAnswers.clear();
    this.form.controls.correctAnswer.setValue(null, { emitEvent: false });
    this.form.controls.caseSensitive.setValue(false, { emitEvent: false });

    if (question.type === 'single' || question.type === 'multiple') {
      for (const option of question.options) {
        this.form.controls.options.push(this.createOption(option), { emitEvent: false });
      }
    } else {
      this.form.controls.options.push(this.createOption(), { emitEvent: false });
      this.form.controls.options.push(this.createOption(), { emitEvent: false });
    }

    if (question.type === 'text') {
      for (const answer of question.acceptedAnswers) {
        this.form.controls.acceptedAnswers.push(this.createAcceptedAnswer(answer), {
          emitEvent: false,
        });
      }
      this.form.controls.caseSensitive.setValue(question.caseSensitive, { emitEvent: false });
    } else {
      this.form.controls.acceptedAnswers.push(this.createAcceptedAnswer(), { emitEvent: false });
    }

    this.form.patchValue(
      {
        subjectId: question.subjectId,
        topic: question.topic,
        difficulty: question.difficulty,
        marks: question.marks,
        text: question.text,
        type: question.type,
        correctAnswer: question.type === 'truefalse' ? question.correctAnswer : null,
      },
      { emitEvent: false },
    );
    this.form.markAsPristine();
    this.form.updateValueAndValidity({ emitEvent: false });
    this.leaveProtection.reset();
  }

  private toMutation(): QuestionMutation | null {
    const values = this.form.getRawValue();
    if (
      values.subjectId === null ||
      values.difficulty === null ||
      values.marks === null ||
      !Number.isInteger(values.marks)
    ) {
      return null;
    }

    const base = {
      subjectId: values.subjectId,
      topic: values.topic.trim(),
      difficulty: values.difficulty,
      text: values.text.trim(),
      marks: values.marks,
    };

    switch (values.type) {
      case 'single':
      case 'multiple':
        return {
          ...base,
          type: values.type,
          options: values.options.map((option) => ({
            ...(option.id ? { id: option.id } : {}),
            text: option.text.trim(),
            isCorrect: option.isCorrect,
          })),
        };
      case 'truefalse':
        return typeof values.correctAnswer === 'boolean'
          ? { ...base, type: 'truefalse', correctAnswer: values.correctAnswer }
          : null;
      case 'text':
        return {
          ...base,
          type: 'text',
          acceptedAnswers: values.acceptedAnswers.map((answer) => answer.trim()),
          caseSensitive: values.caseSensitive,
        };
    }
  }

  private handleMutationFailure(error: unknown, mutation: QuestionMutation): void {
    if (error instanceof ApiError && error.fieldErrors) {
      this._fieldErrors.set(error.fieldErrors);
    }

    if (error instanceof ApiError && (error.code === 'SERVER_ERROR' || error.code === 'SIMULATED_ERROR')) {
      this._canRetryMutation.set(true);
      this._errorMessage.set(
        `${error.message} The backend confirms this simulated failure happened before the question was changed.`,
      );
      return;
    }

    const questionId = this._questionId();
    if (questionId !== null && this.isUncertainFailure(error)) {
      this._pendingMutation.set(mutation);
      this.reconcileUpdate(questionId, mutation);
      return;
    }

    if (questionId === null && this.isUncertainFailure(error)) {
      this._mutationUncertain.set(true);
      this._errorMessage.set(
        'The create request may have completed, but the response was not confirmed. Return to the question bank and refresh before creating again to avoid duplicates.',
      );
      return;
    }

    this._errorMessage.set(this.getErrorMessage(error, 'Unable to save the question.'));
  }

  private async reconcileUpdate(
    questionId: number,
    mutation: QuestionMutation,
  ): Promise<void> {
    this._isReconciling.set(true);
    this._errorMessage.set(null);
    try {
      const serverQuestion = await firstValueFrom(
        this.api.getQuestion(questionId).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (!serverQuestion) {
        return;
      }

      if (sameMutation(toQuestionMutation(serverQuestion), mutation)) {
        this.finishSave(serverQuestion);
        return;
      }

      const previous = this._question();
      this._pendingMutation.set(mutation);
      this._mutationUncertain.set(true);
      if (previous && sameMutation(toQuestionMutation(serverQuestion), toQuestionMutation(previous))) {
        this._canRetryMutation.set(true);
        this._mutationUncertain.set(false);
        this._errorMessage.set(
          'The server confirms the question is unchanged. You may safely retry this replacement.',
        );
        return;
      }

      this._canRetryMutation.set(false);
      this._serverConflict.set(true);
      this._errorMessage.set(
        'The question differs from your saved version. Your edits have been preserved; reload the server version before making another change.',
      );
    } catch {
      this._mutationUncertain.set(true);
      this._canRetryMutation.set(false);
      this._errorMessage.set(
        'The save outcome could not be verified. Do not retry until the question status can be checked.',
      );
    } finally {
      this._isReconciling.set(false);
    }
  }

  private finishSave(saved: TeacherQuestion): void {
    const questionId = this._questionId();
    if (questionId !== null && saved.id !== questionId) {
      this._mutationUncertain.set(true);
      this._errorMessage.set(
        'The server response identified a different question. Check the question bank before retrying.',
      );
      return;
    }
    this._question.set(saved);
    this._pendingMutation.set(null);
    this._canRetryMutation.set(false);
    this._mutationUncertain.set(false);
    this._serverConflict.set(false);
    this.captureInitialFormValue();
    this.leaveProtection.allowLeaving();
    this.returnToQuestionBank();
  }

  private clearServerErrors(): void {
    this._fieldErrors.set({});
    this._errorMessage.set(null);
    this._canRetryMutation.set(false);
  }

  private captureInitialFormValue(): void {
    this._initialFormValue.set(this.form.getRawValue());
    this._formRevision.update((revision) => revision + 1);
  }

  private returnToQuestionBank(): void {
    void this.router.navigate(['/teacher/question-bank'], {
      queryParams: this.listQueryParams,
    });
  }

  private isUncertainFailure(error: unknown): boolean {
    return !(error instanceof ApiError) || error.kind === 'network' || error.status >= 500;
  }

  private getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError && error.kind === 'network') {
      return 'Unable to connect to the server. Check your connection and try again.';
    }
    return error instanceof ApiError || error instanceof Error ? error.message : fallback;
  }
}
