import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';
import {
  firstValueFrom,
  interval,
  take,
} from 'rxjs';

import { isAuthenticationFailure } from '../../../core/auth/auth-error';
import { ApiError } from '../../../core/models/api-error.model';
import { NotificationService } from '../../../core/services/notification.service';
import {
  ExamInstructionsDialog,
} from '../../../core/dialogs/exam-instructions-dialog/exam-instructions-dialog';
import type {
  ExamInstructionsDialogData,
  ExamInstructionsDialogResult,
} from '../../../core/models/exam-instructions-dialog.model';
import { AssignedExamsApiService } from './assigned-exams-api.service';
import { AssignedExam, AssignedExamsResponse } from '../../../core/models/assigned-exams.model';
import { StudentExamAttemptApiService } from '../exam-attempt/student-exam-attempt-api.service';
import {
  InProgressAttemptResponse,
  StudentAttemptResponse,
  StudentExamDetailResponse,
} from '../../../core/models/exam-attempt.model';

type ExamSectionId = 'in-progress' | 'expired' | 'available' | 'upcoming' | 'completed' | 'closed';

type ActiveExamOperation = {
  readonly examId: number;
  readonly label: string;
};

type ExamSection = {
  readonly id: ExamSectionId;
  readonly title: string;
  readonly statusLabel: string;
  readonly exams: readonly AssignedExam[];
};

type ServerTimeAnchor = {
  readonly serverTimeMs: number;
  readonly receivedAtWallMs: number;
};

const EXAM_SECTIONS: readonly {
  readonly id: ExamSectionId;
  readonly title: string;
  readonly statusLabel: string;
}[] = [
  { id: 'in-progress', title: 'In progress', statusLabel: 'In progress' },
  { id: 'expired', title: 'Awaiting submission', statusLabel: 'Time expired' },
  { id: 'available', title: 'Available', statusLabel: 'Available' },
  { id: 'upcoming', title: 'Upcoming', statusLabel: 'Not yet available' },
  { id: 'completed', title: 'Completed', statusLabel: 'Completed' },
  { id: 'closed', title: 'Missed', statusLabel: 'Exam closed' },
];

@Component({
  selector: 'app-assigned-exams',
  imports: [DatePipe, MatButtonModule, MatCardModule, MatProgressSpinnerModule, RouterLink],
  templateUrl: './assigned-exams.html',
  styleUrl: './assigned-exams.scss',
})
export class AssignedExams {
  private readonly api = inject(AssignedExamsApiService);
  private readonly attemptsApi = inject(StudentExamAttemptApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationService);

  private readonly _response = signal<AssignedExamsResponse | null>(null);
  private readonly _isLoading = signal(false);
  private readonly _errorMessage = signal<string | null>(null);
  private readonly _clockAnchor = signal<ServerTimeAnchor | null>(null);
  private readonly _clockTick = signal(0);
  private readonly _instructionsDialogOpen = signal(false);
  private readonly _activeOperation = signal<ActiveExamOperation | null>(null);
  private readonly _uncertainStartExam = signal<AssignedExam | null>(null);

  protected readonly response = this._response.asReadonly();
  protected readonly isLoading = this._isLoading.asReadonly();
  protected readonly errorMessage = this._errorMessage.asReadonly();
  protected readonly instructionsDialogOpen = this._instructionsDialogOpen.asReadonly();
  protected readonly activeOperation = this._activeOperation.asReadonly();
  protected readonly uncertainStartExam = this._uncertainStartExam.asReadonly();
  protected readonly uncertainStartExamId = computed(() => this._uncertainStartExam()?.id ?? null);

  private readonly estimatedServerTimeMs = computed(() => {
    const anchor = this._clockAnchor();

    if (!anchor) {
      return 0;
    }

    // The estimated server time is calculated by taking the server time at the moment of receiving the response 
    // and adding the elapsed time since that moment, based on the local clock. 
    // This provides an approximation of the current server time without needing to make additional requests to the server.
    return anchor.serverTimeMs + Math.max(0, this._clockTick() - anchor.receivedAtWallMs);
  });

  protected readonly examSections = computed<readonly ExamSection[]>(() => {
    const exams = this._response()?.data ?? [];
    const serverNow = this.estimatedServerTimeMs();
    const examsBySection: Record<ExamSectionId, AssignedExam[]> = {
      'in-progress': [],
      'expired': [],
      'available': [],
      'upcoming': [],
      'completed': [],
      'closed': [],
    };

    for (const exam of exams) {
      examsBySection[this.getSectionId(exam, serverNow)].push(exam);
    }

    return EXAM_SECTIONS.map((section) => ({
      ...section, 
      exams: examsBySection[section.id],
    })).filter((section) => section.exams.length > 0);
  });

  constructor() {
    interval(15_000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this._clockTick.set(Date.now());
      });

    this.refresh();
  }

  protected async refresh(): Promise<void> {
    if (this._isLoading()) {
      return;
    }

    this._isLoading.set(true);
    this._errorMessage.set(null);

    try {
      const response = await firstValueFrom(
        this.api.getAssignedExams().pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (response) {
        this.acceptResponse(response);
      }
    } catch (error: unknown) {
      this._errorMessage.set(this.getErrorMessage(error));
    } finally {
      this._isLoading.set(false);
    }
  }

  protected async showInstructions(exam: AssignedExam): Promise<void> {
    if (
      this._instructionsDialogOpen() ||
      this._activeOperation() ||
      this.uncertainStartExamId() === exam.id
    ) {
      return;
    }

    this._instructionsDialogOpen.set(true);

    const dialogRef = closeDialogOnDestroy(this.dialog.open<
      ExamInstructionsDialog,
      ExamInstructionsDialogData,
      ExamInstructionsDialogResult
    >(ExamInstructionsDialog, {
      data: { exam },
      ariaLabelledBy: 'exam-instructions-title',
      autoFocus: 'dialog',
      maxWidth: 'min(560px, calc(100vw - 32px))',
    }), this.destroyRef);

    const result = await firstValueFrom(
      dialogRef.afterClosed().pipe(
        take(1),
        takeUntilDestroyed(this.destroyRef),
      ),
      { defaultValue: undefined },
    );
    this._instructionsDialogOpen.set(false);

    if (result !== 'start') {
      return;
    }

    this._clockTick.set(Date.now());

    if (this.getSectionId(exam, this.estimatedServerTimeMs()) !== 'available') {
      this.notifications.warning(
        'Exam availability changed. Refresh the list and check the current status.',
      );
      void this.refresh();
      return;
    }

    void this.startAttempt(exam);
  }

  protected async resumeAttempt(exam: AssignedExam): Promise<void> {
    const attempt = exam.attempt;

    if (
      !attempt ||
      attempt.status !== 'in-progress' ||
      this._activeOperation() ||
      this._instructionsDialogOpen()
    ) {
      return;
    }

    this._activeOperation.set({
      examId: exam.id,
      label: 'Resuming attempt…',
    });

    try {
      const response = await firstValueFrom(
        this.attemptsApi.getAttempt(attempt.id).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
        { defaultValue: undefined },
      );
      if (!response) {
        return;
      }

      if (response.examId !== exam.id) {
        this.notifications.error(
          'The server returned an attempt for a different exam. No navigation was performed.',
        );
        return;
      }
      if (this.isActiveAttempt(response)) {
        this.navigateToAttempt(exam.id, response);
        return;
      }

      this.notifications.warning(
        'This attempt has already been submitted and cannot be resumed.',
      );
      void this.refresh();
    } catch (error: unknown) {
      this.handleResumeError(error);
    } finally {
      this._activeOperation.set(null);
    }
  }

  protected async checkStartStatus(exam: AssignedExam): Promise<void> {
    if (
      this.uncertainStartExamId() !== exam.id ||
      this._activeOperation() ||
      this._instructionsDialogOpen()
    ) {
      return;
    }
    this._activeOperation.set({
      examId: exam.id,
      label: 'Checking attempt status…',
    });

    try {
      const response = await this.reconcileStartOutcome(exam);
      if (response) {
        this.navigateToAttempt(exam.id, response);
      }
    } finally {
      this._activeOperation.set(null);
    }
  }
  private async startAttempt(exam: AssignedExam): Promise<void> {
    if (
      this._activeOperation() ||
      this._instructionsDialogOpen() ||
      this.uncertainStartExamId() === exam.id
    ) {
      return;
    }

    this._activeOperation.set({
      examId: exam.id,
      label: 'Starting exam…',
    });

    try {
      const response = await firstValueFrom(
        this.attemptsApi.startExam(exam.id).pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (response) {
        this.handleStartResponse(exam, response);
      }
    } catch (error: unknown) {
      if (this.isUncertainStartFailure(error)) {
        this._uncertainStartExam.set(exam);
        this.notifications.warning(
          'The start request outcome is uncertain. Checking the server for an existing attempt.',
        );
        const response = await this.reconcileStartOutcome(exam);
        if (response) {
          this.navigateToAttempt(exam.id, response);
        }
      } else {
        this.notifyStartFailure(error);
        if (!isAuthenticationFailure(error)) {
          void this.refresh();
        }
      }
    } finally {
      this._activeOperation.set(null);
    }
  }

  private async reconcileStartOutcome(
    exam: AssignedExam,
  ): Promise<InProgressAttemptResponse | null> {
    try {
      const detail = await firstValueFrom(
        this.attemptsApi.getStudentExam(exam.id).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
      );
      if (detail.id !== exam.id) {
        this._uncertainStartExam.set(exam);
        return null;
      }

      this.updateExamDetail(detail);
      if (!detail.attempt) {
        this._uncertainStartExam.set(null);
        this.notifications.info(
          'The server confirms no attempt was created. You can review the instructions and try again.',
        );
        return null;
      }

      if (detail.attempt.status !== 'in-progress') {
        this._uncertainStartExam.set(null);
        this.notifications.warning(
          'The server reports that this exam attempt is already submitted and cannot be reopened.',
        );
        return null;
      }

      const response = await firstValueFrom(
        this.attemptsApi.getAttempt(detail.attempt.id).pipe(
          takeUntilDestroyed(this.destroyRef),
        ),
      );
      if (response.examId !== exam.id) {
        this._uncertainStartExam.set(exam);
        return null;
      }
      if (this.isActiveAttempt(response)) {
        this._uncertainStartExam.set(null);
        return response;
      }

      this._uncertainStartExam.set(null);
      this.notifications.warning(
        'The existing attempt has been submitted and cannot be resumed.',
      );
      void this.refresh();
      return null;
    } catch (error: unknown) {
      if (!isAuthenticationFailure(error)) {
        this._uncertainStartExam.set(exam);
      }
      return null;
    }
  }

  private updateExamDetail(detail: StudentExamDetailResponse): void {
    const response = this._response();

    if (!response) {
      return;
    }

    this.acceptResponse({
      serverTime: detail.serverTime,
      data: response.data.map((exam) => (exam.id === detail.id ? detail : exam)),
    });
  }

  private handleStartResponse(exam: AssignedExam, response: StudentAttemptResponse): void {
    if (response.examId !== exam.id) {
      this._uncertainStartExam.set(exam);
      return;
    }
    if (!this.isActiveAttempt(response)) {
      this.notifications.warning(
        'The server did not return an active attempt. Refresh the exam list to check its status.',
      );
      this.refresh();
      return;
    }

    this._uncertainStartExam.set(null);
    this.navigateToAttempt(exam.id, response);
  }
  private isActiveAttempt(response: StudentAttemptResponse): response is InProgressAttemptResponse {
    return response.status === 'in-progress';
  }
  private isUncertainStartFailure(error: unknown): boolean {
    return !(error instanceof ApiError) || error.kind === 'network' || error.status >= 500;
  }
  private notifyStartFailure(error: unknown): void {
    if (!(error instanceof ApiError)) {
      this.notifications.error('The exam could not be started. Please try again.');
      return;
    }

    switch (error.code) {
      case 'EXAM_NOT_OPEN':
      case 'EXAM_CLOSED':
        this.notifications.warning(error.message);
        return;
      case 'FORBIDDEN':
        this.notifications.error('You are no longer eligible to take this exam.');
        return;
      case 'ALREADY_SUBMITTED':
        this.notifications.warning(
          'This exam attempt has already been submitted and cannot be reopened.',
        );
        return;
      case 'TOKEN_EXPIRED':
      case 'INVALID_TOKEN':
      case 'UNAUTHENTICATED':
      case 'ACCOUNT_DEACTIVATED':
        return;
      default:
        this.notifications.error(error.message);
    }
  }
  private handleResumeError(error: unknown): void {
    if (isAuthenticationFailure(error)) {
      return;
    }
    if (error instanceof ApiError && error.code === 'FORBIDDEN') {
      this.notifications.error('You are no longer eligible to resume this attempt.');
      this.refresh();
      return;
    }
    if (error instanceof ApiError && error.code === 'NOT_FOUND') {
      this.notifications.warning('This attempt is no longer available. Refresh the exam list.');
      this.refresh();
      return;
    }
    if (error instanceof ApiError && error.kind === 'network') {
      this.notifications.error(
        'Unable to verify the attempt. Check your connection and try again.',
      );
      return;
    }

    if (error instanceof ApiError && error.status >= 500) {
      this.notifications.error(
        'The server is temporarily unavailable. The attempt was not reopened.',
      );
      return;
    }

    this.notifications.error(
      error instanceof ApiError ? error.message : 'Unable to resume the attempt.',
    );
  }

  private navigateToAttempt(examId: number, response: InProgressAttemptResponse): void {
    void this.router
      .navigate(['/student', 'exams', examId, 'attempt'], {
        queryParams: { attemptId: response.id },
        info: {
          attemptResponse: response,
        },
      })
      .then((navigated) => {
        if (!navigated) {
          this.notifications.error(
            'Your attempt is active, but the exam page could not be opened. Resume it from Assigned exams.',
          );
        }
      })
      .catch((_error: unknown) => {
        this.notifications.error(
          'Your attempt is active, but the exam page could not be opened. Resume it from Assigned exams.',
        );
      });
  }

  private acceptResponse(response: AssignedExamsResponse): void {
    const serverTimeMs = Date.parse(response.serverTime);

    if (!Number.isFinite(serverTimeMs) || !Array.isArray(response.data)) {
      this._errorMessage.set(
        'The server returned an invalid assigned-exams response. Refresh to try again.',
      );
      return;
    }

    const receivedAtWallMs = Date.now();

    this._clockAnchor.set({
      serverTimeMs,
      receivedAtWallMs,
    });
    this._clockTick.set(receivedAtWallMs);
    this._response.set(response);
    this._errorMessage.set(null);
  }
  private getSectionId(exam: AssignedExam, serverNowMs: number): ExamSectionId {
    if (exam.attempt?.status === 'in-progress') {
      const expiresAtMs = Date.parse(exam.attempt.expiresAt);

      if (
        Number.isFinite(serverNowMs) &&
        Number.isFinite(expiresAtMs) &&
        serverNowMs >= expiresAtMs
      ) {
        return 'expired';
      }

      return 'in-progress';
    }

    if (exam.attempt?.status === 'submitted') {
      return 'completed';
    }
    const state = this.getAvailabilityState(exam, serverNowMs);

    switch (state) {
      case 'upcoming':
        return 'upcoming';
      case 'open':
        return 'available';
      case 'closed':
        return 'closed';
    }
  }

  private getAvailabilityState(exam: AssignedExam, serverNowMs: number): AssignedExam['state'] {
    const opensAtMs = Date.parse(exam.opensAt);
    const closesAtMs = Date.parse(exam.closesAt);

    if (
      !Number.isFinite(serverNowMs) ||
      !Number.isFinite(opensAtMs) ||
      !Number.isFinite(closesAtMs)
    ) {
      return exam.state;
    }

    if (serverNowMs < opensAtMs) {
      return 'upcoming';
    }

    if (serverNowMs < closesAtMs) {
      return 'open';
    }

    return 'closed';
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof ApiError) {
      if (error.kind === 'network') {
        return 'Unable to connect to the server. Check your connection and try again.';
      }

      if (error.status >= 500) {
        return 'The server is temporarily unavailable. Try again shortly.';
      }

      return error.message;
    }

    return 'Unable to load assigned exams. Try again.';
  }
}
