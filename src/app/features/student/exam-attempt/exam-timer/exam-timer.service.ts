import { DOCUMENT } from '@angular/common';
import { DestroyRef, Service, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  filter,
  fromEvent,
  merge,
  Subscription,
  timer,
} from 'rxjs';

import { NotificationService } from '../../../../core/services/notification.service';
import { AttemptStateService } from '../attempt-state.service';
import {
  InProgressAttemptResponse,
  StudentAttemptResponse,
} from '../models/exam-attempt.model';

const TIMER_CHECK_INTERVAL_MS = 250;
const WARNING_THRESHOLD_SECONDS = 5 * 60;
const CRITICAL_THRESHOLD_SECONDS = 60;

@Service()
export class ExamTimerService {
  private readonly state = inject(AttemptStateService);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView;

  private tickSubscription: Subscription | null = null;
  private activeAttemptId: number | null = null;
  private deadlineWallMs: number | null = null;
  private warningShown = false;
  private criticalWarningShown = false;

  constructor() {
    const visible$ = fromEvent(this.document, 'visibilitychange').pipe(
      filter(() => !this.document.hidden),
    );
    const windowEvents$ = this.window
      ? merge(fromEvent(this.window, 'focus'), fromEvent(this.window, 'pageshow'))
      : EMPTY;

    merge(visible$, windowEvents$)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.refreshRemainingTime());
  }

  start(response: StudentAttemptResponse): void {
    this.stop();

    if (response.status !== 'in-progress' || !this.state.canEditAnswers()) {
      return;
    }

    this.activeAttemptId = response.id;
    this.resetWarnings();

    if (response.remainingSeconds <= 0) {
      this.state.expireAttempt();
      return;
    }

    this.setDeadline(response.remainingSeconds);
    this.refreshRemainingTime();
    if (this.activeAttemptId !== null) {
      this.tickSubscription = timer(TIMER_CHECK_INTERVAL_MS, TIMER_CHECK_INTERVAL_MS)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.refreshRemainingTime());
    }
  }

  resumeFromAuthoritativeResponse(response: InProgressAttemptResponse): void {
    this.stop();
    if (
      response.id !== this.state.attemptId() ||
      !this.state.canEditAnswers() ||
      response.remainingSeconds <= 0
    ) {
      return;
    }

    this.activeAttemptId = response.id;
    this.resetWarnings();
    this.setDeadline(response.remainingSeconds);
    this.refreshRemainingTime();
    if (this.activeAttemptId !== null) {
      this.tickSubscription = timer(TIMER_CHECK_INTERVAL_MS, TIMER_CHECK_INTERVAL_MS)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.refreshRemainingTime());
    }
  }

  stop(): void {
    this.activeAttemptId = null;
    this.deadlineWallMs = null;
    this.tickSubscription?.unsubscribe();
    this.tickSubscription = null;
    this.resetWarnings();
  }

  private refreshRemainingTime(): void {
    if (this.activeAttemptId === null || this.deadlineWallMs === null) {
      return;
    }

    if (this.state.status() !== 'in-progress' || this.state.hasExpired()) {
      this.stop();
      return;
    }

    const remainingSeconds = Math.max(
      0,
      Math.ceil((this.deadlineWallMs - Date.now()) / 1000),
    );
    if (this.state.remainingSeconds() !== remainingSeconds) {
      this.state.updateRemainingSeconds(remainingSeconds);
    }

    if (remainingSeconds === 0) {
      this.state.expireAttempt();
      this.stop();
      return;
    }

    this.notifyThresholds(remainingSeconds);
  }

  private notifyThresholds(remainingSeconds: number): void {
    if (remainingSeconds <= CRITICAL_THRESHOLD_SECONDS) {
      if (!this.criticalWarningShown) {
        this.criticalWarningShown = true;
        this.warningShown = true;
        this.notifications.error(
          'One minute or less remains. Finish your answers before the deadline.',
          { duration: 8000 },
        );
      }
      return;
    }

    if (remainingSeconds <= WARNING_THRESHOLD_SECONDS && !this.warningShown) {
      this.warningShown = true;
      this.notifications.warning('Five minutes or less remain in this exam.', {
        duration: 8000,
      });
    }
  }

  private setDeadline(remainingSeconds: number): void {
    if (!Number.isFinite(remainingSeconds) || remainingSeconds <= 0) {
      throw new Error('The attempt timer received an invalid remaining time.');
    }
    this.deadlineWallMs = Date.now() + remainingSeconds * 1000;
  }

  private resetWarnings(): void {
    this.warningShown = false;
    this.criticalWarningShown = false;
  }
}
