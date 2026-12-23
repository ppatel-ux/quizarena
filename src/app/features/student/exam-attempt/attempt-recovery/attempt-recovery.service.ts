import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, of, switchMap, map, catchError } from 'rxjs';
import { PageRequests } from '../../../../core/http/page-requests';

import { Service, computed, inject, signal } from '@angular/core';

import { AuthService } from '../../../../core/auth/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { ExamTimerService } from '../exam-timer/exam-timer.service';
import { AttemptStateService } from '../attempt-state.service';
import { StudentExamAttemptApiService } from '../student-exam-attempt-api.service';
import { parseStudentAttemptResponse } from '../../../../core/models/exam-attempt.model';
import {
  ATTEMPT_RECOVERY_SCHEMA_VERSION,
  AttemptRecoveryRecord,
  AttemptRecoveryStatus,
  parseAttemptRecoveryRecord,
} from '../../../../core/models/attempt-recovery.model';
import { AttemptRecoveryStorageService } from './attempt-recovery-storage.service';

@Service()
export class AttemptRecoveryService {
  private readonly requests = new PageRequests();
  private readonly state = inject(AttemptStateService);
  private readonly api = inject(StudentExamAttemptApiService);
  private readonly auth = inject(AuthService);
  private readonly storage = inject(AttemptRecoveryStorageService);
  private readonly notifications = inject(NotificationService);
  private readonly timer = inject(ExamTimerService);

  private readonly _status = signal<AttemptRecoveryStatus>('idle');
  private readonly _warning = signal<string | null>(null);
  private readonly _hasConflicts = signal(false);
  private readonly _restoredChanges = signal(false);

  readonly status = this._status.asReadonly();
  readonly warning = this._warning.asReadonly();
  readonly restoredChanges = this._restoredChanges.asReadonly();
  readonly isChecking = computed(() => this._status() === 'checking');
  readonly hasConflicts = this._hasConflicts.asReadonly();

  hasUnconfirmedRecovery(): boolean {
    return this.state.hasPendingAnswerChanges() || this.unresolvedRecord !== null;
  }

  private userId: number | null = null;
  private attemptId: number | null = null;
  private generation = 0;
  private recordRevision = 0;
  private unresolvedRecord: AttemptRecoveryRecord | null = null;
  private savingDisabled = false;
  private warnedAboutFailure = false;
  private lastQueuedChanges: string | null = null;

  constructor() {
    this.state.recoveryChanges$.pipe(takeUntilDestroyed()).subscribe(() => this.saveChanges());
  }

  initialize(userId: number, attemptId: number, preserveLocalAnswers = false): Observable<void> {
    this.stop();
    const generation = this.generation;
    if (userId !== this.auth.currentUser()?.id || attemptId !== this.state.attemptId()) {
      return of(undefined);
    }

    this.userId = userId;
    this.attemptId = attemptId;
    this._status.set('checking');

    return this.storage.read(userId, attemptId).pipe(
      switchMap((stored) => {
        if (!this.isCurrent(generation, userId, attemptId)) return of(undefined);
        if (!stored) {
          this.lastQueuedChanges = this.getChangesKey(null);
          this.showSavedStatus();
          this.saveChanges();
          return of(undefined);
        }

        const recovery = parseAttemptRecoveryRecord(
          stored,
          userId,
          attemptId,
          this.state.questions(),
        );
        if (!recovery) {
          this.savingDisabled = true;
          this._warning.set(
            'Saved recovery data is incompatible with this attempt. It has been preserved and will not be applied.',
          );
          this._status.set('unavailable');
          return of(undefined);
        }

        this.recordRevision = Math.max(this.recordRevision, recovery.revision);
        this.lastQueuedChanges = this.getChangesKey(recovery);

        if (!this.state.canSubmit()) {
          this.keepForReview(recovery);
          this._warning.set(
            'Saved changes were not restored because this attempt no longer accepts submissions.',
          );
          this.showSavedStatus();
          return of(undefined);
        }

        // Start, resume and refresh already loaded the server answers. Only a later
        // retry needs another request before comparing the stored changes.
        if (preserveLocalAnswers) {
          this.keepForReview(recovery);
          return this.verifyAndRestore(recovery, generation);
        }
        this.restoreChanges(recovery);
        return of(undefined);
      }),
      catchError((error) => {
        if (this.isCurrent(generation, userId, attemptId)) {
          this.handleStorageFailure(error);
          this.savingDisabled = true;
        }
        return of(undefined);
      }),
    );
  }

  private verifyAndRestore(recovery: AttemptRecoveryRecord, generation: number): Observable<void> {
    const { userId, attemptId } = recovery;
    return this.api.getAttempt(attemptId).pipe(
      map((raw) => parseStudentAttemptResponse(raw)),
      catchError(() => of(null)),
      map((response) => {
        if (!this.isCurrent(generation, userId, attemptId)) return;
        if (!response || !this.state.reconcileSavedAttempt(attemptId, response)) {
          this._warning.set('Could not verify your saved changes. Retry recovery to check again.');
          this._status.set('failed');
          return;
        }
        if (response.status !== 'in-progress') return;
        this.timer.start(response);
        this.restoreChanges(recovery);
      }),
    );
  }

  private restoreChanges(recovery: AttemptRecoveryRecord): void {
    const conflicts = this.state.restoreRecoveredChanges(
      recovery.pendingAnswerChanges,
      recovery.pendingReviewChanges,
      recovery.confirmedAnswers,
    );
    if (conflicts.length > 0) {
      this.keepForReview(recovery, true);
      this._warning.set(
        `${conflicts.length} saved change(s) conflict with newer server answers. The server answers remain active; choose whether to restore the saved local changes.`,
      );
    } else {
      this.unresolvedRecord = null;
      this._restoredChanges.set(true);
      this._hasConflicts.set(false);
      this._warning.set(null);
    }

    this.showSavedStatus();
    this.saveChanges();
  }

  retryVerification(): Observable<void> {
    const userId = this.userId;
    const attemptId = this.attemptId;
    if (userId === null || attemptId === null) {
      return of(undefined);
    }
    return this.initialize(userId, attemptId, true);
  }

  restoreConflictingChanges(): void {
    const recovery = this.unresolvedRecord;
    if (
      !recovery ||
      this.userId !== this.auth.currentUser()?.id ||
      this.attemptId !== this.state.attemptId() ||
      !this.state.canSubmit()
    ) {
      return;
    }

    this.state.restoreRecoveredChanges(
      recovery.pendingAnswerChanges,
      recovery.pendingReviewChanges,
      recovery.confirmedAnswers,
      true,
    );
    this.unresolvedRecord = null;
    this._hasConflicts.set(false);
    this._warning.set(null);
    this._restoredChanges.set(true);
    this.saveChanges();
  }

  cleanupAfterConfirmedSubmission(userId: number, attemptId: number): Observable<boolean> {
    if (
      userId !== this.auth.currentUser()?.id ||
      attemptId !== this.state.attemptId() ||
      this.state.status() !== 'submitted' ||
      this.hasUnconfirmedRecovery()
    ) {
      return of(false);
    }
    // The submission service calls this only after the server confirms submission.
    this.savingDisabled = true;
    this.recordRevision++;
    return this.storage.delete(userId, attemptId).pipe(
      map(() => {
        this._status.set('saved');
        return true;
      }),
      catchError((error) => {
        this.handleStorageFailure(error);
        return of(false);
      }),
    );
  }

  stop(): void {
    this.saveChanges(true);
    this.generation += 1;
    this.userId = null;
    this.attemptId = null;
    this.unresolvedRecord = null;
    this.savingDisabled = false;
    this.lastQueuedChanges = null;
    this._status.set('idle');
    this._warning.set(null);
    this._hasConflicts.set(false);
    this._restoredChanges.set(false);
  }

  private showSavedStatus(): void {
    this._status.set(this.unresolvedRecord ? 'conflict' : 'saved');
  }

  private keepForReview(record: AttemptRecoveryRecord, hasConflicts = false): void {
    this.unresolvedRecord = record;
    this._hasConflicts.set(hasConflicts);
  }

  // On logout the user may already be signed out. Save only to the original attempt.
  private saveChanges(leaving = false): void {
    const { userId, attemptId, generation } = this;
    if (userId === null || attemptId === null || this.savingDisabled || this.isChecking()) return;
    if (this.state.attemptId() !== attemptId) return;
    if (!leaving && this.auth.currentUser()?.id !== userId) return;

    const record = this.buildRecord(userId, attemptId);
    const changes = this.getChangesKey(record);
    if (changes === this.lastQueuedChanges) return;
    this.lastQueuedChanges = changes;

    const revision = ++this.recordRevision;
    this._status.set('writing');
    const save = record ? this.storage.write(record) : this.storage.delete(userId, attemptId);
    this.requests.run(save, {
      next: () => {
        if (generation !== this.generation || revision !== this.recordRevision) return;
        this.showSavedStatus();
        this._warning.set(null);
      },
      error: (error) => {
        if (generation !== this.generation || revision !== this.recordRevision) return;
        this.savingDisabled = true;
        this.handleStorageFailure(error);
      },
    });
  }

  private buildRecord(userId: number, attemptId: number): AttemptRecoveryRecord | null {
    const localAnswers = this.state.pendingAnswerChanges();
    const localReviews = this.state.pendingReviewChanges();
    const unresolved = this.unresolvedRecord;
    const pendingAnswerChanges = { ...unresolved?.pendingAnswerChanges, ...localAnswers };
    const pendingReviewChanges = { ...unresolved?.pendingReviewChanges, ...localReviews };
    const confirmedAnswers: Record<string, AttemptRecoveryRecord['confirmedAnswers'][string]> = {};
    const currentSaved = this.state.serverSavedAnswers();

    // Preserve the baseline for unresolved changes, and use the current server
    // answers as the baseline whenever the student has made a new local change.
    if (unresolved) {
      for (const [questionId, answer] of Object.entries(unresolved.confirmedAnswers)) {
        confirmedAnswers[questionId] = this.toBaseline(answer);
      }
    }
    for (const questionId of new Set([
      ...Object.keys(pendingAnswerChanges),
      ...Object.keys(pendingReviewChanges),
    ])) {
      if (
        !(questionId in confirmedAnswers) ||
        questionId in localAnswers ||
        questionId in localReviews
      ) {
        confirmedAnswers[questionId] = this.toBaseline(currentSaved[questionId]);
      }
    }

    if (
      Object.keys(pendingAnswerChanges).length === 0 &&
      Object.keys(pendingReviewChanges).length === 0
    ) {
      return null;
    }

    return {
      schemaVersion: ATTEMPT_RECOVERY_SCHEMA_VERSION,
      userId,
      attemptId,
      revision: this.recordRevision + 1,
      stateRevision: this.state.revision(),
      pendingAnswerChanges,
      pendingReviewChanges,
      confirmedAnswers,
      updatedAt: new Date().toISOString(),
    };
  }

  private toBaseline(
    answer: AttemptRecoveryRecord['confirmedAnswers'][string] | undefined,
  ): AttemptRecoveryRecord['confirmedAnswers'][string] {
    if (!answer) {
      return null;
    }
    const { savedAt: _savedAt, ...baseline } = answer;
    return baseline;
  }

  // Ignore the timestamp and revision when comparing answers.
  private getChangesKey(record: AttemptRecoveryRecord | null): string {
    if (!record) return 'null';
    const { pendingAnswerChanges, pendingReviewChanges, confirmedAnswers } = record;
    return JSON.stringify({ pendingAnswerChanges, pendingReviewChanges, confirmedAnswers });
  }

  private isCurrent(generation: number, userId: number, attemptId: number): boolean {
    return (
      generation === this.generation &&
      userId === this.userId &&
      attemptId === this.attemptId &&
      this.auth.currentUser()?.id === userId &&
      this.state.attemptId() === attemptId
    );
  }

  private handleStorageFailure(error: unknown): void {
    const message =
      error instanceof Error ? error.message : 'Exam recovery storage could not be accessed.';
    this._status.set('failed');
    this._warning.set(
      `Local recovery is unavailable: ${message} These changes may not survive a browser restart.`,
    );
    if (!this.warnedAboutFailure) {
      this.warnedAboutFailure = true;
      this.notifications.warning(
        'Exam recovery storage is unavailable. Local recovery is not guaranteed.',
      );
    }
  }
}
