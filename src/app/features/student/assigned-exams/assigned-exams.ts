import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { interval, catchError, EMPTY, Observable, switchMap, of, map, from } from 'rxjs';

import { PageRequests } from '../../../core/http/page-requests';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';

import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';

import { isAuthenticationFailure } from '../../../core/auth/auth-error';
import { ApiError, isUncertainApiFailure } from '../../../core/models/api-error.model';
import { NotificationService } from '../../../core/services/notification.service';
import { ExamInstructionsDialog } from '../../../core/dialogs/exam-instructions-dialog/exam-instructions-dialog';
import type {
  ExamInstructionsDialogData,
  ExamInstructionsDialogResult,
} from '../../../core/models/exam-instructions-dialog.model';
import { AssignedExamsApiService } from './assigned-exams-api.service';
import {
  AssignedExam,
  AssignedExamDetailResponse,
  AssignedExamsResponse,
  canViewExamResult,
  ActiveExamOperation,
  ExamSection,
  ExamSectionId,
  ServerTimeAnchor,
} from '../../../core/models/assigned-exams.model';
import { StudentExamAttemptApiService } from '../exam-attempt/student-exam-attempt-api.service';
import {
  InProgressAttemptResponse,
  StudentAttemptResponse,
} from '../../../core/models/exam-attempt.model';

const EXAM_SECTIONS: readonly Omit<ExamSection, 'exams'>[] = [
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
  private readonly requests = new PageRequests();
  private readonly api = inject(AssignedExamsApiService);
  private readonly attemptsApi = inject(StudentExamAttemptApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly notifications = inject(NotificationService);

  protected readonly response = signal<AssignedExamsResponse | null>(null);
  protected readonly isLoading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  private clockAnchor: ServerTimeAnchor | null = null;
  private readonly estimatedServerTimeMs = signal(0);
  protected readonly instructionsDialogOpen = signal(false);
  protected readonly activeOperation = signal<ActiveExamOperation | null>(null);
  protected readonly uncertainStartExam = signal<AssignedExam | null>(null);

  protected readonly canViewExamResult = canViewExamResult;

  protected readonly examSections = computed<readonly ExamSection[]>(() => {
    const exams = this.response()?.data ?? [];
    const serverNow = this.estimatedServerTimeMs();
    const examsBySection: Record<ExamSectionId, AssignedExam[]> = {
      'in-progress': [],
      expired: [],
      available: [],
      upcoming: [],
      completed: [],
      closed: [],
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
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.updateClock();
      });

    this.refresh();
  }

  protected refresh(): void {
    if (this.isLoading()) {
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set(null);

    this.requests.run(this.api.getAssignedExams(), {
      next: (response) => {
        if (response) {
          this.acceptResponse(response);
        }
      },
      error: (error) => this.errorMessage.set(this.getErrorMessage(error)),
      finalize: () => this.isLoading.set(false),
    });
  }

  protected showInstructions(exam: AssignedExam): void {
    if (
      this.instructionsDialogOpen() ||
      this.activeOperation() ||
      this.uncertainStartExam()?.id === exam.id
    ) {
      return;
    }

    this.instructionsDialogOpen.set(true);

    const dialogRef = closeDialogOnDestroy(
      this.dialog.open<
        ExamInstructionsDialog,
        ExamInstructionsDialogData,
        ExamInstructionsDialogResult
      >(ExamInstructionsDialog, {
        data: { exam },
        ariaLabelledBy: 'exam-instructions-title',
        autoFocus: 'dialog',
        maxWidth: 'min(560px, calc(100vw - 32px))',
      }),
      this.destroyRef,
    );
    this.requests.run(dialogRef.afterClosed(), {
      next: (result) => {
        this.instructionsDialogOpen.set(false);

        if (result !== 'start') {
          return;
        }

        this.updateClock();

        if (this.getSectionId(exam, this.estimatedServerTimeMs()) !== 'available') {
          this.notifications.warning(
            'Exam availability changed. Refresh the list and check the current status.',
          );
          this.refresh();
          return;
        }

        this.startAttempt(exam);
      },
    });
  }

  protected resumeAttempt(exam: AssignedExam): void {
    const attempt = exam.attempt;

    if (
      !attempt ||
      attempt.status !== 'in-progress' ||
      this.activeOperation() ||
      this.instructionsDialogOpen()
    ) {
      return;
    }

    this.activeOperation.set({
      examId: exam.id,
      label: 'Resuming attempt…',
    });

    this.requests.run(this.attemptsApi.getAttempt(attempt.id), {
      next: (response) => {
        if (!response) {
          return;
        }

        if (response.examId !== exam.id) {
          this.notifications.error(
            'The server returned an attempt for a different exam. No navigation was performed.',
          );
          return;
        }
        if (response.status === 'in-progress') {
          this.navigateToAttempt(exam.id, response);
          return;
        }

        this.notifications.warning(
          'This attempt has already been submitted and cannot be resumed.',
        );
        this.refresh();
      },
      error: (error) => {
        this.handleResumeError(error);
      },
      finalize: () => this.activeOperation.set(null),
    });
  }

  protected checkStartStatus(exam: AssignedExam): void {
    if (
      this.uncertainStartExam()?.id !== exam.id ||
      this.activeOperation() ||
      this.instructionsDialogOpen()
    ) {
      return;
    }
    this.activeOperation.set({
      examId: exam.id,
      label: 'Checking attempt status…',
    });

    this.requests.run(this.reconcileStartOutcome(exam), {
      next: (response) => {
        if (response) {
          this.navigateToAttempt(exam.id, response);
        }
      },
      finalize: () => this.activeOperation.set(null),
    });
  }
  private startAttempt(exam: AssignedExam): void {
    if (
      this.activeOperation() ||
      this.instructionsDialogOpen() ||
      this.uncertainStartExam()?.id === exam.id
    ) {
      return;
    }

    this.activeOperation.set({
      examId: exam.id,
      label: 'Starting exam…',
    });

    const start$ = this.attemptsApi.startExam(exam.id).pipe(
      catchError((error: unknown) => {
        if (isUncertainApiFailure(error)) {
          this.uncertainStartExam.set(exam);
          this.notifications.warning(
            'The start request outcome is uncertain. Checking the server for an existing attempt.',
          );
          return this.reconcileStartOutcome(exam);
        }
        if (!isAuthenticationFailure(error)) {
          this.notifyStartFailure(error);
          this.refresh();
        }
        return EMPTY;
      }),
    );
    this.requests.run(start$, {
      next: (response) => {
        if (response) this.handleStartResponse(exam, response);
      },
      finalize: () => this.activeOperation.set(null),
    });
  }

  private reconcileStartOutcome(exam: AssignedExam): Observable<InProgressAttemptResponse | null> {
    return this.attemptsApi.getStudentExam(exam.id).pipe(
      switchMap((detail) => {
        if (detail.id !== exam.id) {
          this.uncertainStartExam.set(exam);
          return of(null);
        }

        this.updateExamDetail(detail);
        if (!detail.attempt) {
          this.uncertainStartExam.set(null);
          this.notifications.info(
            'The server confirms no attempt was created. You can review the instructions and try again.',
          );
          return of(null);
        }

        if (detail.attempt.status !== 'in-progress') {
          this.uncertainStartExam.set(null);
          this.notifications.warning(
            'The server reports that this exam attempt is already submitted and cannot be reopened.',
          );
          return of(null);
        }

        return this.attemptsApi.getAttempt(detail.attempt.id);
      }),
      map((response) => {
        if (!response) return null;
        if (response.examId !== exam.id) {
          this.uncertainStartExam.set(exam);
          return null;
        }
        if (response.status === 'in-progress') {
          this.uncertainStartExam.set(null);
          return response;
        }

        this.uncertainStartExam.set(null);
        this.notifications.warning(
          'The existing attempt has been submitted and cannot be resumed.',
        );
        this.refresh();
        return null;
      }),
      catchError((error) => {
        if (!isAuthenticationFailure(error)) this.uncertainStartExam.set(exam);
        return of(null);
      }),
    );
  }

  private updateExamDetail(detail: AssignedExamDetailResponse): void {
    const response = this.response();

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
      this.uncertainStartExam.set(exam);
      return;
    }
    if (response.status !== 'in-progress') {
      this.notifications.warning(
        'The server did not return an active attempt. Refresh the exam list to check its status.',
      );
      this.refresh();
      return;
    }

    this.uncertainStartExam.set(null);
    this.navigateToAttempt(exam.id, response);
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
      default:
        this.notifications.error(error.message);
    }
  }
  private handleResumeError(error: unknown): void {
    if (!(error instanceof ApiError)) {
      this.notifications.error('Unable to resume the attempt.');
      return;
    }
    if (isAuthenticationFailure(error)) return;
    if (error.code === 'FORBIDDEN') {
      this.notifications.error('You are no longer eligible to resume this attempt.');
      this.refresh();
      return;
    }
    if (error.code === 'NOT_FOUND') {
      this.notifications.warning('This attempt is no longer available. Refresh the exam list.');
      this.refresh();
      return;
    }
    if (error.kind === 'network') {
      this.notifications.error(
        'Unable to verify the attempt. Check your connection and try again.',
      );
      return;
    }

    if (error.status >= 500) {
      this.notifications.error(
        'The server is temporarily unavailable. The attempt was not reopened.',
      );
      return;
    }

    this.notifications.error(error.message);
  }

  private navigateToAttempt(examId: number, response: InProgressAttemptResponse): void {
    const navigation = this.router.navigate(['/student', 'exams', examId, 'attempt'], {
      queryParams: { attemptId: response.id },
      info: { attemptResponse: response },
    });
    this.requests.run(from(navigation).pipe(catchError(() => of(false))), {
      next: (navigated) => {
        if (navigated) return;
        this.notifications.error(
          'Your attempt is active, but the exam page could not be opened. Resume it from Assigned exams.',
        );
      },
    });
  }

  private acceptResponse(response: AssignedExamsResponse): void {
    const serverTimeMs = Date.parse(response.serverTime);

    if (!Number.isFinite(serverTimeMs) || !Array.isArray(response.data)) {
      this.errorMessage.set(
        'The server returned an invalid assigned-exams response. Refresh to try again.',
      );
      return;
    }

    this.clockAnchor = { serverTimeMs, receivedAtWallMs: Date.now() };
    this.estimatedServerTimeMs.set(serverTimeMs);
    this.response.set(response);
    this.errorMessage.set(null);
  }

  private updateClock(): void {
    if (!this.clockAnchor) return;
    const { serverTimeMs, receivedAtWallMs } = this.clockAnchor;
    const elapsed = Math.max(0, Date.now() - receivedAtWallMs);
    this.estimatedServerTimeMs.set(serverTimeMs + elapsed);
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

    return state === 'open' ? 'available' : state;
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
