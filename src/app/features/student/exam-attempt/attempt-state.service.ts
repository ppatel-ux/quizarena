import { Injectable, computed, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { parseAttemptAnswer } from '../../../core/models/question.models';

import type {
  AttemptAnswer,
  AttemptAnswerUpdate,
  AttemptAnswerValue,
  AttemptQuestion,
} from '../../../core/models/question.models';
import type {
  AttemptExamSummary,
  FinishedAttemptResponse,
  AttemptQuestionProgress,
  StudentAttemptResponse,
  AttemptLifecycleStatus,
  AttemptLifecycleEvent,
} from '../../../core/models/exam-attempt.model';

function cloneAnswer(answer: AttemptAnswer): AttemptAnswer {
  return {
    ...answer,
    ...(answer.optionIds === undefined ? {} : { optionIds: [...answer.optionIds] }),
  };
}

function cloneAnswers(
  answers: Readonly<Record<string, AttemptAnswer>>,
): Record<string, AttemptAnswer> {
  const copy: Record<string, AttemptAnswer> = {};

  for (const [questionId, answer] of Object.entries(answers)) {
    copy[questionId] = cloneAnswer(answer);
  }

  return copy;
}

function sameAnswer(first: AttemptAnswer | undefined, second: AttemptAnswer | undefined): boolean {
  if (first === undefined || second === undefined) {
    return first === second;
  }

  if (
    first.markedForReview !== second.markedForReview ||
    first.value !== second.value ||
    first.text !== second.text
  ) {
    return false;
  }

  if (first.optionIds === undefined || second.optionIds === undefined) {
    return first.optionIds === second.optionIds;
  }

  return (
    first.optionIds.length === second.optionIds.length &&
    first.optionIds.every((optionId, index) => optionId === second.optionIds?.[index])
  );
}

function isQuestionAnswered(question: AttemptQuestion, answer: AttemptAnswer | undefined): boolean {
  if (!answer) {
    return false;
  }

  switch (question.type) {
    case 'single':
    case 'multiple':
      return Array.isArray(answer.optionIds) && answer.optionIds.length > 0;
    case 'truefalse':
      return typeof answer.value === 'boolean';
    case 'text':
      return typeof answer.text === 'string' && answer.text.trim().length > 0;
  }

  return false;
}

function hasAnswerPayload(answer: AttemptAnswer | undefined): boolean {
  return (
    answer !== undefined &&
    (answer.optionIds !== undefined || answer.value !== undefined || answer.text !== undefined)
  );
}

function toAnswerUpdate(
  question: AttemptQuestion,
  answer: AttemptAnswer,
): AttemptAnswerUpdate | null {
  const review = answer.markedForReview;
  const reviewField = review === undefined ? {} : { markedForReview: review };

  switch (question.type) {
    case 'single':
    case 'multiple':
      if (answer.optionIds !== undefined) {
        return { optionIds: [...answer.optionIds], ...reviewField };
      }
      break;
    case 'truefalse':
      if (answer.value !== undefined) {
        return { value: answer.value, ...reviewField };
      }
      break;
    case 'text':
      if (answer.text !== undefined) {
        return { text: answer.text, ...reviewField };
      }
      break;
  }

  return review === undefined ? null : { markedForReview: review };
}

@Injectable()
export class AttemptStateService {
  private readonly lifecycleEventsSubject = new Subject<AttemptLifecycleEvent>();

  private readonly _attemptId = signal<number | null>(null);
  private readonly _exam = signal<AttemptExamSummary | null>(null);
  private readonly _questions = signal<readonly AttemptQuestion[]>([]);
  private readonly _currentQuestionIndex = signal(0);
  private readonly _localAnswers = signal<Readonly<Record<string, AttemptAnswer>>>({});
  private readonly _serverSavedAnswers = signal<Readonly<Record<string, AttemptAnswer>>>({});
  private readonly _status = signal<AttemptLifecycleStatus>('idle');
  private readonly _startedAt = signal<string | null>(null);
  private readonly _expiresAt = signal<string | null>(null);
  private readonly _remainingSeconds = signal<number | null>(null);
  private readonly _isInitializing = signal(false);
  private readonly _isSubmissionPending = signal(false);
  private readonly _initializationError = signal<string | null>(null);
  private readonly _hasExpired = signal(false);

  readonly attemptId = this._attemptId.asReadonly();
  readonly exam = this._exam.asReadonly();
  readonly questions = this._questions.asReadonly();
  readonly localAnswers = this._localAnswers.asReadonly();
  readonly serverSavedAnswers = this._serverSavedAnswers.asReadonly();
  readonly status = this._status.asReadonly();
  readonly startedAt = this._startedAt.asReadonly();
  readonly expiresAt = this._expiresAt.asReadonly();
  readonly remainingSeconds = this._remainingSeconds.asReadonly();
  readonly isInitializing = this._isInitializing.asReadonly();
  readonly initializationError = this._initializationError.asReadonly();
  readonly hasExpired = this._hasExpired.asReadonly();
  readonly lifecycleEvents$ = this.lifecycleEventsSubject.asObservable();
  private readonly recoveryChangesSubject = new Subject<number>();
  readonly recoveryChanges$ = this.recoveryChangesSubject.asObservable();
  private readonly _revision = signal(0);
  readonly revision = this._revision.asReadonly();

  readonly canEditAnswers = computed(
    () =>
      this._status() === 'in-progress' &&
      !this._hasExpired() &&
      !this._isSubmissionPending(),
  );
  readonly canSubmit = computed(
    () => this._status() === 'in-progress' && !this._isSubmissionPending(),
  );
  readonly totalQuestions = computed(() => this._questions().length);
  readonly currentQuestion = computed(
    () => this._questions()[this._currentQuestionIndex()] ?? null,
  );
  readonly answeredQuestionCount = computed(() => this.questionProgress().filter(item => item.isAnswered).length);
  readonly unansweredQuestionCount = computed(
    () => this.totalQuestions() - this.answeredQuestionCount(),
  );
  readonly markedForReviewCount = computed(() => this.questionProgress().filter(item => item.isMarkedForReview).length);
  readonly answerCompletionPercentage = computed(() => {
    const total = this.totalQuestions();
    return total === 0 ? 0 : Math.round((this.answeredQuestionCount() / total) * 100);
  });
  readonly currentQuestionIsMarkedForReview = computed(() => {
    const question = this.currentQuestion();
    return question
      ? this._localAnswers()[String(question.id)]?.markedForReview === true
      : false;
  });
  readonly questionProgress = computed<readonly AttemptQuestionProgress[]>(() => {
    const answers = this._localAnswers();
    const currentQuestion = this.currentQuestion();

    return this._questions().map((question) => {
      const answer = answers[String(question.id)];
      return {
        questionId: question.id,
        questionNumber: question.number,
        isAnswered: isQuestionAnswered(question, answer),
        isMarkedForReview: answer?.markedForReview === true,
        isCurrent: question.id === currentQuestion?.id,
      };
    });
  });
  readonly pendingAnswerChanges = computed(() => {
    const localAnswers = this._localAnswers();
    const savedAnswers = this._serverSavedAnswers();
    const changes: Record<string, AttemptAnswerUpdate | null> = {};

    for (const question of this._questions()) {
      const local = localAnswers[question.id];
      const saved = savedAnswers[question.id];
      if (!hasAnswerPayload(local) && hasAnswerPayload(saved)) {
        changes[question.id] = null;
      } else if (!sameAnswer(local, saved)) {
        changes[question.id] = local ? toAnswerUpdate(question, local) : null;
      }
    }
    return changes;
  });
  readonly pendingReviewChanges = computed(() => {
    const localAnswers = this._localAnswers();
    const savedAnswers = this._serverSavedAnswers();
    const questionIds = new Set([...Object.keys(localAnswers), ...Object.keys(savedAnswers)]);
    const changes: Record<string, boolean> = {};

    for (const questionId of questionIds) {
      const localReview = localAnswers[questionId]?.markedForReview ?? false;
      const savedReview = savedAnswers[questionId]?.markedForReview ?? false;
      if (localReview !== savedReview) {
        changes[questionId] = localReview;
      }
    }

    return changes;
  });
  readonly hasPendingAnswerChanges = computed(
    () => Object.keys(this.pendingAnswerChanges()).length > 0,
  );
  readonly answersForSubmission = computed(() => {
    // Include every local answer and any removal of a previously saved answer.
    const answers = { ...this.pendingAnswerChanges() };
    const localAnswers = this._localAnswers();
    for (const question of this._questions()) {
      const answer = localAnswers[question.id];
      if (answer) answers[question.id] = toAnswerUpdate(question, answer);
    }
    return answers;
  });
  readonly canGoToPreviousQuestion = computed(() => this._currentQuestionIndex() > 0);
  readonly canGoToNextQuestion = computed(
    () => this._currentQuestionIndex() < this.totalQuestions() - 1,
  );

  beginInitialization(): void {
    this._initializationError.set(null);
    this._isInitializing.set(true);
  }

  initializeAttempt(response: StudentAttemptResponse): void {
    const savedAnswers =
      response.status === 'in-progress'
        ? cloneAnswers(response.answers)
        : {};

    this._attemptId.set(response.id);
    this._exam.set(response.exam);
    this._questions.set(
      response.status === 'in-progress' ? response.questions : [],
    );
    this._currentQuestionIndex.set(0);
    this._serverSavedAnswers.set(savedAnswers);
    this._localAnswers.set(cloneAnswers(savedAnswers));
    this._status.set(response.status);
    this._isSubmissionPending.set(false);
    this._startedAt.set(response.startedAt);
    this._expiresAt.set(response.expiresAt);
    this._remainingSeconds.set(response.remainingSeconds);
    this._hasExpired.set(
      response.status !== 'in-progress' || response.remainingSeconds <= 0,
    );
    this._isInitializing.set(false);
    this._initializationError.set(null);
    this.notifyRecoveryStateChanged();
  }

  restoreRecoveredChanges(
    pendingChanges: Readonly<Record<string, AttemptAnswerUpdate | null>>,
    pendingReviewChanges: Readonly<Record<string, boolean>>,
    confirmedAnswers: Readonly<Record<string, AttemptAnswer | null>>,
    forceConflicts = false,
  ): readonly string[] {
    if (!this.canSubmit()) {
      return [];
    }

    const questionIds = new Set([
      ...Object.keys(pendingChanges),
      ...Object.keys(pendingReviewChanges),
    ]);
    const conflictingIds = [...questionIds].filter((questionId) => {
      const current = this._serverSavedAnswers()[questionId];
      const baseline = confirmedAnswers[questionId] ?? undefined;
      return !sameAnswer(current, baseline);
    });
    if (conflictingIds.length > 0 && !forceConflicts) {
      return conflictingIds;
    }

    const restoredAnswers = cloneAnswers(this._localAnswers());
    const serverAnswers = this._serverSavedAnswers();

    for (const question of this._questions()) {
      const questionId = String(question.id);
      if (!questionIds.has(questionId)) continue;

      const local = { ...cloneAnswer(serverAnswers[questionId] ?? {}) };
      delete local.savedAt;

      const change = pendingChanges[questionId];
      if (change === null) {
        delete local.optionIds;
        delete local.value;
        delete local.text;
      } else if (change !== undefined) {
        if ('optionIds' in change) {
          local.optionIds = [...change.optionIds];
        } else if ('value' in change) {
          local.value = change.value;
        } else if ('text' in change) {
          local.text = change.text;
        }
        if ('markedForReview' in change) {
          local.markedForReview = change.markedForReview;
        }
      }

      const reviewChange = pendingReviewChanges[questionId];
      if (reviewChange !== undefined) {
        local.markedForReview = reviewChange;
      }

      if (!hasAnswerPayload(local) && local.markedForReview === undefined) {
        delete restoredAnswers[questionId];
      } else {
        restoredAnswers[questionId] = local;
      }
    }

    this._localAnswers.set(restoredAnswers);
    this.notifyRecoveryStateChanged();
    return [];
  }

  updateRemainingSeconds(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new RangeError('Remaining seconds must be a non-negative finite number.');
    }

    this._remainingSeconds.set(Math.ceil(seconds));
  }

  expireAttempt(): boolean {
    if (this._status() !== 'in-progress' || this._hasExpired()) {
      return false;
    }

    this._remainingSeconds.set(0);
    this._hasExpired.set(true);
    this.lifecycleEventsSubject.next('expired');
    return true;
  }

  beginSubmission(): boolean {
    if (!this.canSubmit()) {
      return false;
    }
    this._isSubmissionPending.set(true);
    return true;
  }

  cancelSubmission(): void {
    this._isSubmissionPending.set(false);
  }

  reconcileSavedAttempt(
    attemptId: number,
    response: StudentAttemptResponse,
  ): boolean {
    if (attemptId !== this._attemptId() || response.id !== attemptId) {
      return false;
    }

    if (response.status !== 'in-progress') {
      return this.confirmSubmittedResponse(response);
    }

    if (response.examId !== this._exam()?.id) {
      return false;
    }

    if (this._status() === 'submitted') return false;
    if (this._status() === 'idle') {
      this._status.set('in-progress');
      this._hasExpired.set(false);
    }

    this._serverSavedAnswers.set(cloneAnswers(response.answers));
    if (response.remainingSeconds <= 0) {
      this.expireAttempt();
    }
    this.notifyRecoveryStateChanged();
    return true;
  }

  confirmSubmittedResponse(response: FinishedAttemptResponse): boolean {
    if (response.id !== this._attemptId() || response.examId !== this._exam()?.id) return false;
    this.markSubmitted();
    return true;
  }

  confirmSubmission(attemptId: number): boolean {
    if (attemptId !== this._attemptId()) return false;
    this._serverSavedAnswers.set(cloneAnswers(this._localAnswers()));
    this.markSubmitted();
    return true;
  }

  private markSubmitted(): void {
    const wasSubmitted = this._status() === 'submitted';
    this._status.set('submitted');
    this._isSubmissionPending.set(false);
    this._remainingSeconds.set(0);
    this._hasExpired.set(true);
    if (!wasSubmitted) this.lifecycleEventsSubject.next('submitted');
  }

  failInitialization(message: string): void {
    this.clearAttemptState();
    this._isInitializing.set(false);
    this._initializationError.set(message);
  }

  updateLocalAnswer(questionId: number, answer: AttemptAnswerValue): boolean {
    const question = this.getEditableQuestion(questionId);
    if (!question || parseAttemptAnswer(answer, question) === null) { // Check if the question is editable and the answer is valid
      return false;
    }

    // Changing a response leaves its review flag alone.
    const review = this._localAnswers()[questionId]?.markedForReview; // Preserve the existing review flag if it exists
    this.setLocalAnswer(questionId, review === undefined ? answer : { ...answer, markedForReview: review });
    return true;
  }

  // Clears the local answer for a question, preserving the review flag if it exists.
  // Returns true if the answer was cleared, false if the question is not editable.
  clearLocalAnswer(questionId: number): boolean {
    if (!this.getEditableQuestion(questionId)) {
      return false;
    }

    const markedForReview = this._localAnswers()[questionId]?.markedForReview;
    this.setLocalAnswer(questionId, markedForReview === undefined ? undefined : { markedForReview });
    return true;
  }

  updateMarkedForReview(questionId: number, markedForReview: boolean): boolean {
    if (!this.getEditableQuestion(questionId)) {
      return false;
    }

    const answer = { ...this._localAnswers()[questionId] };
    // Send false to clear a saved flag. Omit a flag that was never saved.
    if (markedForReview || this._serverSavedAnswers()[questionId]?.markedForReview !== undefined) {
      answer.markedForReview = markedForReview;
    } else {
      delete answer.markedForReview;
    }
    this.setLocalAnswer(questionId, Object.keys(answer).length ? answer : undefined);
    return true;
  }

  toggleCurrentQuestionReview(): boolean {
    const question = this.currentQuestion();
    if (!question) {
      return false;
    }

    return this.updateMarkedForReview(question.id, !this.currentQuestionIsMarkedForReview());
  }

  goToPreviousQuestion(): boolean {
    return this.setCurrentQuestionIndex(this._currentQuestionIndex() - 1);
  }

  goToNextQuestion(): boolean {
    return this.setCurrentQuestionIndex(this._currentQuestionIndex() + 1);
  }

  goToQuestion(questionId: number): boolean {
    if (!Number.isInteger(questionId)) {
      return false;
    }

    const index = this._questions().findIndex((question) => question.id === questionId);
    return index >= 0 && this.setCurrentQuestionIndex(index);
  }

  setCurrentQuestionIndex(index: number): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= this._questions().length) {
      return false;
    }

    this._currentQuestionIndex.set(index);
    return true;
  }

  reset(): void {
    this.clearAttemptState();
    this._isInitializing.set(false);
    this._initializationError.set(null);
  }

  private clearAttemptState(): void {
    this._attemptId.set(null);
    this._exam.set(null);
    this._questions.set([]);
    this._currentQuestionIndex.set(0);
    this._localAnswers.set({});
    this._serverSavedAnswers.set({});
    this._status.set('idle');
    this._isSubmissionPending.set(false);
    this._startedAt.set(null);
    this._expiresAt.set(null);
    this._remainingSeconds.set(null);
    this._hasExpired.set(false);
    this.notifyRecoveryStateChanged();
  }

  private setLocalAnswer(questionId: number, answer: AttemptAnswer | undefined): void {
    const key = String(questionId);
    const currentAnswers = this._localAnswers();
    const existing = currentAnswers[key];
    if (sameAnswer(existing, answer)) {
      return;
    }

    const updatedAnswers = { ...currentAnswers };
    if (answer === undefined) {
      delete updatedAnswers[key];
    } else {
      updatedAnswers[key] = cloneAnswer(answer);
    }
    this._localAnswers.set(updatedAnswers);
    this.notifyRecoveryStateChanged();
  }

  private notifyRecoveryStateChanged(): void {
    this._revision.update((revision) => revision + 1); // Increment the revision signal to indicate a change in recovery state
    // revision signal is used to notify subscribers that the recovery state has changed, allowing them to react accordingly.
    this.recoveryChangesSubject.next(this._revision()); // Notify subscribers that the recovery state has changed by emitting the new revision value
  }

  private getEditableQuestion(questionId: number): AttemptQuestion | null {
    if (!this.canEditAnswers() || !Number.isInteger(questionId)) { // Check if the question can be edited and the ID is an integer
      return null;
    }

    return this._questions().find((question) => question.id === questionId) ?? null;
  }
}
