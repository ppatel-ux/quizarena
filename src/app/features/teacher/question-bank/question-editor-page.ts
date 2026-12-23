import { TitleCasePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Params, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import type { CanDeactivateAware } from '../../../core/models/routing.model';
import { ApiError, ApiFieldError, getApiErrorMessage, isUncertainApiFailure } from '../../../core/models/api-error.model';
import { parsePositiveInteger, sameApiPayload } from '../../../core/models/api-validation';
import { UnsavedChangesProtectionService } from '../routing/unsaved-changes-protection.service';
import { QuestionBankApiService } from './question-bank-api.service';
import { createQuestionForm, createOption, createAcceptedAnswer, questionFormRequest, savedQuestionRequest } from './question-editor-form';
import {
  QUESTION_DIFFICULTIES,
  QUESTION_TYPES,
  questionTypeLabel,
  QuestionSaveRequest,
  QuestionSaveStatus,
  QuestionSubject,
  TeacherQuestion,
} from '../../../core/models/question-bank.model';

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

  protected readonly form = createQuestionForm();

  protected readonly difficulties = QUESTION_DIFFICULTIES;
  protected readonly questionTypes = QUESTION_TYPES;

  protected readonly isEditing = this.route.snapshot.paramMap.has('questionId');
  private readonly questionId = parsePositiveInteger(this.route.snapshot.paramMap.get('questionId'));
  protected readonly question = signal<TeacherQuestion | null>(null);
  protected readonly subjects = signal<readonly QuestionSubject[]>([]);
  protected readonly subjectsLoading = signal(true);
  protected readonly isLoading = signal(false);
  protected readonly saveStatus = signal<QuestionSaveStatus>('idle');
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly serverFieldErrors = signal<readonly ApiFieldError[]>([]);
  protected readonly domainError = signal<string | null>(null);
  private readonly selectedSubjectId = signal<number | null>(null);
  private pendingSave: QuestionSaveRequest | null = null;
  private initialFormValue = '';
  protected readonly hasUnsavedChanges = signal(false);

  protected readonly saveBlocked = computed(() =>
    this.saveStatus() !== 'idle' && this.saveStatus() !== 'retry',
  );
  protected readonly topics = computed(() => {
    const subjectId = this.selectedSubjectId();
    return this.subjects().find((subject) => subject.id === subjectId)?.topics ?? [];
  });
  protected readonly listQueryParams: Params = { ...this.route.snapshot.queryParams };

  constructor() {
    if (this.isEditing) {
      if (this.questionId === null) {
        this.errorMessage.set('The question ID is invalid.');
      } else {
        void this.loadQuestion(this.questionId);
      }
    }

    this.loadSubjects();

    this.form.controls.subjectId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.selectedSubjectId.set(this.form.controls.subjectId.value);
        this.form.controls.topic.setValue('', { emitEvent: false });
        this.clearServerErrors();
        this.domainError.set(null);
      });

    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.hasUnsavedChanges.set(JSON.stringify(this.form.getRawValue()) !== this.initialFormValue);
      if (this.serverFieldErrors().length > 0) {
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

  protected readonly options = this.form.controls.options;
  protected readonly acceptedAnswers = this.form.controls.acceptedAnswers;

  protected addOption(): void {
    if (!this.saveBlocked() && this.options.length < 6) {
      this.options.push(createOption());
    }
  }

  protected removeOption(index: number): void {
    if (!this.saveBlocked() && this.options.length > 2) {
      this.options.removeAt(index);
    }
  }

  protected addAcceptedAnswer(): void {
    if (!this.saveBlocked() && this.acceptedAnswers.length < 10) {
      this.acceptedAnswers.push(createAcceptedAnswer());
    }
  }

  protected removeAcceptedAnswer(index: number): void {
    if (!this.saveBlocked() && this.acceptedAnswers.length > 1) {
      this.acceptedAnswers.removeAt(index);
    }
  }

  protected retrySubjects(): void {
    this.loadSubjects();
  }

  protected retryQuestionLoad(): void {
    if (this.questionId !== null) void this.loadQuestion(this.questionId);
  }

  protected async checkSaveOutcome(): Promise<void> {
    if (this.saveStatus() !== 'uncertain' || this.pendingSave === null || this.questionId === null) return;
    await this.verifySavedQuestion(this.questionId, this.pendingSave);
  }

  protected async save(): Promise<void> {
    if (this.saveBlocked() || this.isLoading() || (this.isEditing && !this.question())) return;

    this.clearServerErrors();
    this.domainError.set(null);
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    if (
      this.subjectsLoading() ||
      !this.subjects().some(subject => subject.id === this.form.controls.subjectId.value) ||
      !this.topics().includes(this.form.controls.topic.value)
    ) {
      this.domainError.set('Choose a topic that belongs to the selected subject.');
      return;
    }

    const request = questionFormRequest(this.form);
    if (!request) return;

    const questionId = this.questionId;
    this.setSaveStatus('saving');
    try {
      const response$ = questionId === null
        ? this.api.createQuestion(request)
        : this.api.updateQuestion(questionId, request);
      const saved = await firstValueFrom(response$.pipe(takeUntilDestroyed(this.destroyRef)), {
        defaultValue: undefined,
      });
      if (saved) this.finishSave(saved);
    } catch (error: unknown) {
      if (!this.destroyRef.destroyed) await this.handleSaveError(error, request);
    } finally {
      if (this.saveStatus() === 'saving') this.setSaveStatus('idle');
    }
  }

  protected cancel(): void {
    this.returnToQuestionBank();
  }

  protected readonly typeLabel = questionTypeLabel;

  private async loadSubjects(): Promise<void> {
    this.subjectsLoading.set(true);
    try {
      const subjects = await firstValueFrom(
        this.api.getSubjects().pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (subjects) {
        this.subjects.set(subjects);
      }
    } catch (error: unknown) {
      this.errorMessage.set(
        getApiErrorMessage(error, 'Unable to load subjects.'),
      );
    } finally {
      this.subjectsLoading.set(false);
    }
  }

  private async loadQuestion(questionId: number): Promise<void> {
    if (this.isLoading() || this.saveStatus() === 'saving' || this.saveStatus() === 'checking') return;
    this.isLoading.set(true);
    this.errorMessage.set(null);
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

      this.question.set(question);
      this.initializeForm(question);
      this.captureInitialFormValue();
      this.pendingSave = null;
      this.clearServerErrors();
      this.domainError.set(null);
      this.setSaveStatus('idle');
    } catch (error: unknown) {
      this.errorMessage.set(
        getApiErrorMessage(error, 'Unable to load this question.'),
      );
    } finally {
      this.isLoading.set(false);
    }
  }

  private initializeForm(question: TeacherQuestion): void {
    this.selectedSubjectId.set(question.subjectId);
    this.form.controls.options.clear();
    this.form.controls.acceptedAnswers.clear();
    this.form.controls.correctAnswer.setValue(null, { emitEvent: false });
    this.form.controls.caseSensitive.setValue(false, { emitEvent: false });

    if (question.type === 'single' || question.type === 'multiple') {
      for (const option of question.options) {
        this.form.controls.options.push(createOption(option), { emitEvent: false });
      }
    } else {
      this.form.controls.options.push(createOption(), { emitEvent: false });
      this.form.controls.options.push(createOption(), { emitEvent: false });
    }

    if (question.type === 'text') {
      for (const answer of question.acceptedAnswers) {
        this.form.controls.acceptedAnswers.push(createAcceptedAnswer(answer), {
          emitEvent: false,
        });
      }
      this.form.controls.caseSensitive.setValue(question.caseSensitive, { emitEvent: false });
    } else {
      this.form.controls.acceptedAnswers.push(createAcceptedAnswer(), { emitEvent: false });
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

  private async handleSaveError(error: unknown, request: QuestionSaveRequest): Promise<void> {
    if (error instanceof ApiError && error.fieldErrors) {
      this.serverFieldErrors.set(Object.entries(error.fieldErrors).map(([field, message]) => ({ field, message })));
    }

    if (error instanceof ApiError && (error.code === 'SERVER_ERROR' || error.code === 'SIMULATED_ERROR')) {
      this.setSaveStatus('retry');
      this.errorMessage.set(error.message + ' The question was not changed. You can try again.');
      return;
    }

    if (isUncertainApiFailure(error)) {
      if (this.questionId !== null) {
        this.pendingSave = request;
        await this.verifySavedQuestion(this.questionId, request);
      } else {
        this.setSaveStatus('uncertain');
        this.errorMessage.set('The question may have been created. Return to the question bank and refresh before trying again.');
      }
      return;
    }

    this.errorMessage.set(getApiErrorMessage(error, 'Unable to save the question.'));
  }

  private async verifySavedQuestion(questionId: number, request: QuestionSaveRequest): Promise<void> {
    this.setSaveStatus('checking');
    this.errorMessage.set(null);
    try {
      const latest = await firstValueFrom(
        this.api.getQuestion(questionId).pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (!latest) return;

      const savedRequest = savedQuestionRequest(latest);
      if (sameApiPayload(savedQuestionRequest(latest, request), request)) {
        this.finishSave(latest);
        return;
      }

      const previous = this.question();
      if (previous && sameApiPayload(savedRequest, savedQuestionRequest(previous))) {
        this.pendingSave = null;
        this.setSaveStatus('retry');
        this.errorMessage.set('The server confirms the question is unchanged. You can safely retry.');
      } else {
        this.pendingSave = null;
        this.setSaveStatus('conflict');
        this.errorMessage.set('The question changed on the server. Reload it before saving again.');
      }
    } catch {
      if (this.destroyRef.destroyed) return;
      this.setSaveStatus('uncertain');
      this.errorMessage.set('The save could not be verified. Check the save outcome before retrying.');
    } finally {
      if (this.saveStatus() === 'checking') this.setSaveStatus('uncertain');
    }
  }

  private setSaveStatus(status: QuestionSaveStatus): void {
    this.saveStatus.set(status);
    // Keep the form locked until an in-flight or uncertain save is resolved.
    if (this.saveBlocked()) this.form.disable({ emitEvent: false });
    else this.form.enable({ emitEvent: false });
  }

  private finishSave(saved: TeacherQuestion): void {
    this.question.set(saved);
    this.pendingSave = null;
    this.setSaveStatus('idle');
    this.captureInitialFormValue();
    this.leaveProtection.allowLeaving();
    this.returnToQuestionBank();
  }

  private clearServerErrors(): void {
    this.serverFieldErrors.set([]);
    this.errorMessage.set(null);
    if (this.saveStatus() === 'retry') this.setSaveStatus('idle');
  }

  private captureInitialFormValue(): void {
    this.initialFormValue = JSON.stringify(this.form.getRawValue());
    this.hasUnsavedChanges.set(false);
  }

  private returnToQuestionBank(): void {
    void this.router.navigate(['/teacher/question-bank'], {
      queryParams: this.listQueryParams,
    });
  }

}
