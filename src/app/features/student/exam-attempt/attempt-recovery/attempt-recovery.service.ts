import { DestroyRef, Service, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../../../core/auth/auth.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { ExamTimerService } from '../exam-timer/exam-timer.service';
import { AttemptStateService } from '../attempt-state.service';
import { StudentExamAttemptApiService } from '../student-exam-attempt-api.service';
import {
  StudentAttemptResponse,
  parseStudentAttemptResponse,
} from '../models/exam-attempt.model';
import {
  ATTEMPT_RECOVERY_SCHEMA_VERSION,
  AttemptRecoveryRecord,
  parseAttemptRecoveryRecord,
} from '../models/attempt-recovery.model';
import { AttemptRecoveryStorageService } from './attempt-recovery-storage.service';

type AttemptRecoveryStatus =
  | 'idle'
  | 'checking'
  | 'saved'
  | 'writing'
  | 'failed'
  | 'conflict'
  | 'unavailable';

@Service()
export class AttemptRecoveryService {
  private readonly state = inject(AttemptStateService);
  private readonly api = inject(StudentExamAttemptApiService);
  private readonly auth = inject(AuthService);
  private readonly storage = inject(AttemptRecoveryStorageService);
  private readonly notifications = inject(NotificationService);
  private readonly timer = inject(ExamTimerService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _status = signal<AttemptRecoveryStatus>('idle');
  private readonly _warning = signal<string | null>(null);
  private readonly _conflictCount = signal(0);
  private readonly _restoredChanges = signal(false);

  readonly status = this._status.asReadonly();
  readonly warning = this._warning.asReadonly();
  readonly conflictCount = this._conflictCount.asReadonly();
  readonly restoredChanges = this._restoredChanges.asReadonly();
  readonly isChecking = computed(() => this._status() === 'checking');
  readonly hasConflicts = computed(() => this._conflictCount() > 0);

  hasUnconfirmedRecovery(): boolean {
    return this.state.hasPendingAnswerChanges() || this.unresolvedRecord !== null;
  }

  private userId: number | null = null;
  private attemptId: number | null = null;
  private generation = 0;
  private recordRevision = 0;
  private unresolvedRecord: AttemptRecoveryRecord | null = null;
  private pendingPersistence = false;
  private persistenceRunning = false;
  private persistenceDisabled = false;
  private warnedAboutFailure = false;
  private lastPersistedFingerprint = 'unknown';
  private cleanupInProgress = false;

  constructor() {
    this.state.recoveryChanges$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.schedulePersistence());

    this.state.lifecycleEvents$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        if (event === 'submitted' && !this.state.hasPendingAnswerChanges()) {
          if (!this.unresolvedRecord) {
            this.lastPersistedFingerprint = 'unknown';
            this.schedulePersistence();
          }
          return;
        }
        this.schedulePersistence();
      });

    this.destroyRef.onDestroy(() => {
      this.generation += 1;
    });
  }

  async initialize(
    userId: number,
    attemptId: number,
    preserveLocalAnswers = false,
  ): Promise<void> {
    this.stop();
    const generation = this.generation;
    if (
      userId !== this.auth.currentUser()?.id ||
      attemptId !== this.state.attemptId()
    ) {
      return;
    }

    this.userId = userId;
    this.attemptId = attemptId;
    this._status.set('checking');

    let stored: AttemptRecoveryRecord | null;
    try {
      stored = await this.storage.read(userId, attemptId);
    } catch (error: unknown) {
      if (this.isCurrent(generation, userId, attemptId)) {
        this.handleStorageFailure(error);
        this.persistenceDisabled = true;
      }
      return;
    }

    if (!this.isCurrent(generation, userId, attemptId)) {
      return;
    }
    if (!stored) {
      this.lastPersistedFingerprint = 'null';
      this.startPersistence();
      if (this.state.hasPendingAnswerChanges()) {
        this.schedulePersistence();
      }
      return;
    }

    this.recordRevision = stored.revision;
    const recovery = parseAttemptRecoveryRecord(
      stored,
      userId,
      attemptId,
      this.state.questions(),
    );
    if (!recovery) {
      this.persistenceDisabled = true;
      this.setWarning(
        'Saved recovery data is incompatible with this attempt. It has been preserved and will not be applied.',
      );
      this._status.set('unavailable');
      return;
    }

    if (!this.state.canEditAnswers()) {
      this.keepUnresolvedRecord(recovery);
      this.setWarning(
        'Saved changes were not restored because this attempt is expired or no longer accepts answers.',
      );
      this.startPersistence();
      return;
    }

    this.keepUnresolvedRecord(recovery);
    const expectedStateRevision = this.state.revision();
    let authoritative: StudentAttemptResponse;
    try {
      authoritative = await firstValueFrom(
        this.api.getAttempt(attemptId, { background: true }),
      );
    } catch (_error: unknown) {
      if (this.isCurrent(generation, userId, attemptId)) {
        this.keepUnresolvedRecord(recovery);
        this.setWarning(
          'Saved changes are available, but the server could not be checked. Retry recovery before applying them.',
        );
        this._status.set('failed');
      }
      return;
    }

    if (!this.isCurrent(generation, userId, attemptId)) {
      return;
    }

    const parsedAuthoritative = parseStudentAttemptResponse(authoritative);
    if (!parsedAuthoritative || parsedAuthoritative.id !== attemptId) {
      this.keepUnresolvedRecord(recovery);
      this.setWarning('The server returned invalid attempt data. Saved changes remain untouched.');
      this.startPersistence();
      return;
    }

    if (parsedAuthoritative.status !== 'in-progress') {
      this.timer.stop();
    }

    if (
      !(preserveLocalAnswers
        ? this.state.reconcileSavedAttempt(attemptId, parsedAuthoritative)
        : this.state.reconcileRecoveryInitialization(
            attemptId,
            parsedAuthoritative,
            expectedStateRevision,
          )) ||
      parsedAuthoritative.status !== 'in-progress' ||
      !this.state.canEditAnswers()
    ) {
      this.keepUnresolvedRecord(recovery);
      this.setWarning(
        'Saved changes were not restored because the server attempt is expired, submitted, or changed during recovery.',
      );
      this.startPersistence();
      return;
    }

    this.timer.resumeFromAuthoritativeResponse(parsedAuthoritative);

    const conflicts = this.state.restoreRecoveredChanges(
      recovery.pendingAnswerChanges,
      recovery.pendingReviewChanges,
      recovery.confirmedAnswers,
    );
    if (conflicts.length > 0) {
      this.keepUnresolvedRecord(recovery, conflicts.length);
      this.setWarning(
        `${conflicts.length} saved change(s) conflict with newer server answers. The server answers remain active; choose whether to restore the saved local changes.`,
      );
    } else {
      this.unresolvedRecord = null;
      this._restoredChanges.set(true);
      this._conflictCount.set(0);
      this._warning.set(null);
    }

    this.startPersistence();
    this.schedulePersistence();
  }

  async retryVerification(): Promise<void> {
    const userId = this.userId;
    const attemptId = this.attemptId;
    if (userId === null || attemptId === null) {
      return;
    }
    await this.initialize(userId, attemptId, true);
  }

  restoreConflictingChanges(): void {
    const recovery = this.unresolvedRecord;
    if (
      !recovery ||
      this.userId !== this.auth.currentUser()?.id ||
      this.attemptId !== this.state.attemptId() ||
      !this.state.canEditAnswers()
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
    this._conflictCount.set(0);
    this._warning.set(null);
    this._restoredChanges.set(true);
    this.schedulePersistence();
  }

  async cleanupAfterConfirmedSubmission(userId: number, attemptId: number): Promise<boolean> {
    if (
      userId !== this.auth.currentUser()?.id ||
      attemptId !== this.state.attemptId() ||
      this.state.status() !== 'submitted' ||
      this.hasUnconfirmedRecovery()
    ) {
      return false;
    }

    this.unresolvedRecord = null;
    this.pendingPersistence = false;
    this.persistenceDisabled = true;
    this.cleanupInProgress = true;
    try {
      this.recordRevision = await this.storage.delete(userId, attemptId);
      this.lastPersistedFingerprint = 'null';
      this._status.set('saved');
      return true;
    } catch (error: unknown) {
      this.handleStorageFailure(error);
      return false;
    } finally {
      this.cleanupInProgress = false;
    }
  }

  stop(): void {
    this.persistLatestBeforeStop();
    this.generation += 1;
    this.userId = null;
    this.attemptId = null;
    this.unresolvedRecord = null;
    this.pendingPersistence = false;
    this.persistenceDisabled = false;
    this.lastPersistedFingerprint = 'unknown';
    this._status.set('idle');
    this._warning.set(null);
    this._conflictCount.set(0);
    this._restoredChanges.set(false);
  }

  private persistLatestBeforeStop(): void {
    const userId = this.userId;
    const attemptId = this.attemptId;
    if (
      userId === null ||
      attemptId === null ||
      this.persistenceDisabled ||
      this.cleanupInProgress ||
      this.state.attemptId() !== attemptId
    ) {
      return;
    }

    const snapshot = this.createRecordSnapshot(userId, attemptId);
    const operation =
      snapshot === null
        ? this.storage.delete(userId, attemptId)
        : this.storage.write(snapshot);
    void operation.catch((error: unknown) => this.handleStorageFailure(error));
  }

  private startPersistence(): void {
    this._status.set(this.unresolvedRecord ? 'conflict' : 'saved');
  }

  private keepUnresolvedRecord(record: AttemptRecoveryRecord, conflictCount = 0): void {
    this.unresolvedRecord = record;
    this._conflictCount.set(conflictCount);
  }

  private schedulePersistence(): void {
    if (
      this.userId === null ||
      this.attemptId === null ||
      this.persistenceDisabled ||
      this.cleanupInProgress ||
      this.auth.currentUser()?.id !== this.userId
    ) {
      return;
    }

    this.pendingPersistence = true;
    if (!this.persistenceRunning) {
      void this.runPersistenceQueue(this.generation, this.userId, this.attemptId);
    }
  }

  private async runPersistenceQueue(
    generation: number,
    userId: number,
    attemptId: number,
  ): Promise<void> {
    this.persistenceRunning = true;
    try {
      while (
        this.pendingPersistence &&
        this.isCurrent(generation, userId, attemptId) &&
        !this.persistenceDisabled
      ) {
        this.pendingPersistence = false;
        const snapshot = this.createRecordSnapshot(userId, attemptId);
        const fingerprint = this.getPersistenceFingerprint(snapshot);
        if (fingerprint === this.lastPersistedFingerprint) {
          continue;
        }

        this._status.set('writing');
        if (snapshot === null) {
          this.recordRevision = await this.storage.delete(userId, attemptId);
        } else {
          await this.storage.write(snapshot);
          this.recordRevision = snapshot.revision;
        }

        if (!this.isCurrent(generation, userId, attemptId)) {
          return;
        }
        this.lastPersistedFingerprint = fingerprint;
        this._status.set(this.unresolvedRecord ? 'conflict' : 'saved');
        if (!this.pendingPersistence) {
          this._warning.set(null);
        }
      }
    } catch (error: unknown) {
      if (this.isCurrent(generation, userId, attemptId)) {
        this.persistenceDisabled = true;
        this.handleStorageFailure(error);
      }
    } finally {
      this.persistenceRunning = false;
      if (
        this.pendingPersistence &&
        this.userId === userId &&
        this.attemptId === attemptId &&
        !this.persistenceDisabled &&
        !this.cleanupInProgress
      ) {
        this.schedulePersistence();
      }
    }
  }

  private createRecordSnapshot(
    userId: number,
    attemptId: number,
  ): AttemptRecoveryRecord | null {
    const pendingAnswerChanges = { ...this.state.pendingAnswerChanges() };
    const pendingReviewChanges = { ...this.state.pendingReviewChanges() };
    const confirmedAnswers: Record<string, AttemptRecoveryRecord['confirmedAnswers'][string]> = {};
    const currentSaved = this.state.serverSavedAnswers();

    if (this.unresolvedRecord) {
      Object.assign(
        pendingAnswerChanges,
        this.unresolvedRecord.pendingAnswerChanges,
      );
      Object.assign(
        pendingReviewChanges,
        this.unresolvedRecord.pendingReviewChanges,
      );
      Object.assign(pendingAnswerChanges, this.state.pendingAnswerChanges());
      Object.assign(pendingReviewChanges, this.state.pendingReviewChanges());
      for (const [questionId, answer] of Object.entries(
        this.unresolvedRecord.confirmedAnswers,
      )) {
        confirmedAnswers[questionId] = this.toBaseline(answer);
      }
      for (const questionId of Object.keys(this.state.pendingAnswerChanges())) {
        confirmedAnswers[questionId] = this.toBaseline(currentSaved[questionId]);
      }
      for (const questionId of Object.keys(this.state.pendingReviewChanges())) {
        confirmedAnswers[questionId] = this.toBaseline(currentSaved[questionId]);
      }
    }

    for (const questionId of new Set([
      ...Object.keys(pendingAnswerChanges),
      ...Object.keys(pendingReviewChanges),
    ])) {
      if (!(questionId in confirmedAnswers)) {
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

  private getPersistenceFingerprint(record: AttemptRecoveryRecord | null): string {
    if (!record) {
      return 'null';
    }
    return JSON.stringify({
      userId: record.userId,
      attemptId: record.attemptId,
      pendingAnswerChanges: record.pendingAnswerChanges,
      pendingReviewChanges: record.pendingReviewChanges,
      confirmedAnswers: record.confirmedAnswers,
    });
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
      error instanceof Error
        ? error.message
        : 'Exam recovery storage could not be accessed.';
    this._status.set('failed');
    this.setWarning(
      `Local recovery is unavailable: ${message} These changes may not survive a browser restart.`,
    );
    if (!this.warnedAboutFailure) {
      this.warnedAboutFailure = true;
      this.notifications.warning(
        'Exam recovery storage is unavailable. Local recovery is not guaranteed.',
      );
    }
  }

  private setWarning(message: string): void {
    this._warning.set(message);
  }
}
