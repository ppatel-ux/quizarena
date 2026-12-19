import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import {
  catchError,
  defaultIfEmpty,
  firstValueFrom,
  from,
  of,
  timeout,
} from 'rxjs';
import { Router } from '@angular/router';

import { AuthService } from '../../../core/auth/auth.service';
import {
  isAuthenticationOrForbiddenError,
} from '../../../core/auth/auth-error';
import { NotificationService } from '../../../core/services/notification.service';
import {
  AttemptSubmitDialog,
} from './attempt-submit-dialog/attempt-submit-dialog';
import type {
  AttemptSubmitDialogData,
  AttemptSubmitDialogResult,
} from './models/attempt-dialogs.model';
import { AttemptRecoveryService } from './attempt-recovery/attempt-recovery.service';
import { AttemptStateService } from './attempt-state.service';
import { ExamTimerService } from './exam-timer/exam-timer.service';
import {
  parseAttemptSubmissionResponse,
} from './models/exam-attempt.model';
import { StudentExamAttemptApiService } from './student-exam-attempt-api.service';

type AttemptSubmissionStatus =
  | 'idle'
  | 'confirming'
  | 'submitting'
  | 'failed'
  | 'submitted';

const SUBMISSION_REQUEST_TIMEOUT_MS = 15000; // Timeout for submission requests before considering them failed and requiring user intervention.

@Service()
export class AttemptSubmissionService {
  private readonly state = inject(AttemptStateService);
  private readonly api = inject(StudentExamAttemptApiService);
  private readonly recovery = inject(AttemptRecoveryService);
  private readonly timer = inject(ExamTimerService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly dialog = inject(MatDialog);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _status = signal<AttemptSubmissionStatus>('idle');
  private readonly _message = signal<string | null>(null);
  private readonly _navigationError = signal<string | null>(null);

  readonly status = this._status.asReadonly();
  readonly message = this._message.asReadonly();
  readonly navigationError = this._navigationError.asReadonly();
  readonly isBusy = computed(
    () =>
      this._status() === 'confirming' || 
      this._status() === 'submitting',
  );
  readonly canRetry = computed(() => this._status() === 'failed');

  private activeAttemptId: number | null = null;
  private generation = 0;
  private requestInFlight = false;
  private completedAttemptId: number | null = null;
  private confirmationRef: MatDialogRef<
    AttemptSubmitDialog,
    AttemptSubmitDialogResult
  > | null = null;

  constructor() {
    this.state.lifecycleEvents$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        if (event === 'expired') {
          this.handleExpiration();
        } else if (event === 'submitted') {
          this.handleSubmittedState();
        }
      });

    this.destroyRef.onDestroy(() => this.stop());
  }

  activate(attemptId: number): void {
    this.stop();
    if (attemptId !== this.state.attemptId()) {
      return;
    }
    this.activeAttemptId = attemptId;
    if (this.state.status() === 'submitted') {
      this.handleSubmittedState();
    } else if (this.state.hasExpired()) {
      this.handleExpiration();
    }
  }

  stop(): void {
    this.generation += 1;
    this.confirmationRef?.close('cancel');
    this.confirmationRef = null;
    this.activeAttemptId = null;
    this.completedAttemptId = null;
    this.requestInFlight = false;
    this._status.set('idle');
    this._message.set(null);
    this._navigationError.set(null);
  }

  async submit(): Promise<void> {
    const attemptId = this.activeAttemptId;
    if (
      attemptId === null ||
      !this.state.canEditAnswers() ||
      this.isBusy() ||
      this._status() === 'submitted'
    ) {
      return;
    }

    this._message.set(null);
    this._status.set('confirming');
    const generation = this.generation;
    const data: AttemptSubmitDialogData = {
      answeredCount: this.state.answeredQuestionCount(),
      unansweredCount: this.state.unansweredQuestionCount(),
      reviewCount: this.state.markedForReviewCount(),
    };
    const reference = this.dialog.open<
      AttemptSubmitDialog,
      AttemptSubmitDialogData,
      AttemptSubmitDialogResult
    >(AttemptSubmitDialog, {
      data,
      ariaLabelledBy: 'attempt-submit-title',
      role: 'alertdialog',
      autoFocus: 'first-tabbable',
    });
    this.confirmationRef = reference;
    const result = await firstValueFrom(
      reference.afterClosed().pipe(
        defaultIfEmpty('cancel'),
        takeUntilDestroyed(this.destroyRef),
      ),
    );
    this.confirmationRef = null;
    if (generation !== this.generation || this.activeAttemptId !== attemptId) {
      return;
    }
    if (result !== 'submit') {
      this._status.set('idle');
      return;
    }
    this.beginSubmission(attemptId, generation);
  }

  retry(): void {
    if (!this.canRetry() || this.activeAttemptId === null) {
      return;
    }
    this._status.set('idle');
    this.sendSubmission(this.activeAttemptId, this.generation);
  }

  navigateToResult(): void {
    const attemptId = this.activeAttemptId ?? this.state.attemptId();
    if (attemptId !== null && this.state.status() === 'submitted') {
      this.navigateToResultPage(attemptId);
    }
  }

  private beginSubmission(attemptId: number, generation: number): void {
    if (
      generation !== this.generation || 
      attemptId !== this.activeAttemptId ||
      !this.state.beginSubmission()
    ) {
      return;
    }

    this._status.set('submitting');
    this._message.set(null);
    this.sendSubmission(attemptId, generation);
  }

  private handleExpiration(): void {
    const attemptId = this.activeAttemptId;
    if (
      attemptId === null ||
      this.state.status() !== 'in-progress' ||
      this._status() === 'submitted'
    ) {
      return;
    }

    this.confirmationRef?.close('cancel');
    this.confirmationRef = null;
    this.state.cancelSubmission();

    if (this.requestInFlight) {
      this._message.set(
        'Time expired. Waiting for the current request to finish; no additional submission request will be sent.',
      );
      return;
    }

    this.generation += 1;
    this._status.set('idle');
    this._message.set(
      'Time expired. No submission request was sent. Unconfirmed changes remain in local recovery.',
    );
  }

  private async sendSubmission(attemptId: number, generation: number): Promise<void> {
    if (!this.isCurrent(generation, attemptId) || this.requestInFlight) {
      return;
    }

    this.requestInFlight = true;
    this._status.set('submitting');
    try {
      const rawResponse = await firstValueFrom(
        this.api.submitAttempt(attemptId).pipe(
          timeout({ first: SUBMISSION_REQUEST_TIMEOUT_MS }),
          takeUntilDestroyed(this.destroyRef),
        ),
      );
      if (!this.isCurrent(generation, attemptId)) {
        return;
      }
      this.requestInFlight = false;
      const response = parseAttemptSubmissionResponse(rawResponse);
      if (!response || response.id !== attemptId) {
        this.fail(
          'The server did not confirm the submission. Please try again.',
        );
        return;
      }
      if (
        !this.state.confirmSubmission(attemptId, response.submittedAt)
      ) {
        this.fail('The submission response belongs to a different attempt.');
        return;
      }
      this.finishSubmission(attemptId);
    } catch (error: unknown) {
      if (!this.isCurrent(generation, attemptId)) {
        return;
      }
      this.requestInFlight = false;
      if (isAuthenticationOrForbiddenError(error)) {
        this.fail(
          'Your session is no longer valid. Submission could not be confirmed; recovery data is being preserved.',
        );
        return;
      }
      this.fail(
        'Submission could not be confirmed. Please try again.',
      );
    }
  }

  private handleSubmittedState(): void {
    const attemptId = this.activeAttemptId;
    if (
      attemptId === null ||
      this.state.status() !== 'submitted' ||
      !this.state.hasConfirmedSubmission() ||
      this.completedAttemptId === attemptId
    ) {
      return;
    }
    this.finishSubmission(attemptId);
  }

  private finishSubmission(attemptId: number): void {
    if (this.completedAttemptId === attemptId) {
      return;
    }
    this.completedAttemptId = attemptId;
    this.generation += 1;
    this._status.set('submitted');
    this.confirmationRef?.close('cancel');
    this.confirmationRef = null;
    this.timer.stop();

    const userId = this.auth.currentUser()?.id;
    const cleanup =
      userId === undefined
        ? Promise.resolve(false)
        : this.recovery.cleanupAfterConfirmedSubmission(userId, attemptId);
    const finishGeneration = this.generation;
    void firstValueFrom(
      from(cleanup).pipe(
        timeout({ first: 3000 }),
        catchError(() => of(false)),
      ),
    )
      .then((cleaned) => {
        if (!this.isCurrent(finishGeneration, attemptId)) {
          return;
        }
        if (!cleaned) {
          this.notifications.warning(
            this.recovery.hasUnconfirmedRecovery()
              ? 'Submission is confirmed, but unconfirmed answers remain in local recovery and were not deleted.'
              : 'Submission is confirmed, but local recovery cleanup could not be completed.',
          );
        }
        this.navigateToResultPage(attemptId);
      })
      .catch(() => {
        if (!this.isCurrent(finishGeneration, attemptId)) {
          return;
        }
        this.notifications.warning(
          'Submission is confirmed, but local recovery cleanup could not be completed.',
        );
        this.navigateToResultPage(attemptId);
      });
  }


  private navigateToResultPage(attemptId: number): void {
    void this.router
      .navigate(['/student', 'results', attemptId], { replaceUrl: true })
      .then((navigated) => {
        if (!navigated) {
          this._navigationError.set(
            'Submission is confirmed, but the result page could not be opened.',
          );
        } else {
          this._navigationError.set(null);
        }
      })
      .catch(() => {
        this._navigationError.set(
          'Submission is confirmed, but the result page could not be opened.',
        );
      });
  }

  private fail(message: string): void {
    this._status.set('failed');
    this._message.set(message);
  }

  private isCurrent(generation: number, attemptId: number): boolean {
    return (
      generation === this.generation &&
      attemptId === this.activeAttemptId &&
      attemptId === this.state.attemptId()
    );
  }


}
