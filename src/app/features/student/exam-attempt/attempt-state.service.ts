import { Injectable, computed, signal } from '@angular/core';
import { Subject } from 'rxjs';

import {
  AttemptAnswer,
  AttemptAnswerUpdate,
  AttemptAnswerValue,
  AttemptExamSummary,
  FinishedAttemptResponse,
  AttemptQuestion,
  AttemptQuestionProgress,
  StudentAttemptResponse,
  parseStudentAttemptResponse,
} from './models/exam-attempt.model';

type AttemptLifecycleStatus = 'idle' | 'in-progress' | 'submitted';
type AttemptLifecycleEvent = 'expired' | 'submitted';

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
  private readonly localAnswerChangesSubject = new Subject<void>();
  private readonly lifecycleEventsSubject = new Subject<AttemptLifecycleEvent>();

  private readonly _attemptId = signal<number | null>(null);
  private readonly _examId = signal<number | null>(null);
  private readonly _exam = signal<AttemptExamSummary | null>(null);
  private readonly _questions = signal<readonly AttemptQuestion[]>([]);
  private readonly _currentQuestionIndex = signal(0);
  private readonly _localAnswers = signal<Readonly<Record<string, AttemptAnswer>>>({});
  private readonly _serverSavedAnswers = signal<Readonly<Record<string, AttemptAnswer>>>({});
  private readonly _status = signal<AttemptLifecycleStatus>('idle');
  private readonly _startedAt = signal<string | null>(null);
  private readonly _expiresAt = signal<string | null>(null);
  private readonly _submittedAt = signal<string | null>(null);
  private readonly _serverTime = signal<string | null>(null);
  private readonly _remainingSeconds = signal<number | null>(null);
  private readonly _lastSavedAt = signal<string | null>(null);
  private readonly _isInitializing = signal(false);
  private readonly _isSubmissionPending = signal(false);
  private readonly _initializationError = signal<string | null>(null);
  private readonly _hasExpired = signal(false);
  private readonly _hasConfirmedSubmission = signal(false);

  readonly attemptId = this._attemptId.asReadonly();
  readonly examId = this._examId.asReadonly();
  readonly exam = this._exam.asReadonly();
  readonly questions = this._questions.asReadonly();
  readonly currentQuestionIndex = this._currentQuestionIndex.asReadonly();
  readonly localAnswers = this._localAnswers.asReadonly();
  readonly serverSavedAnswers = this._serverSavedAnswers.asReadonly();
  readonly status = this._status.asReadonly();
  readonly startedAt = this._startedAt.asReadonly();
  readonly expiresAt = this._expiresAt.asReadonly();
  readonly submittedAt = this._submittedAt.asReadonly();
  readonly serverTime = this._serverTime.asReadonly();
  readonly remainingSeconds = this._remainingSeconds.asReadonly();
  readonly lastSavedAt = this._lastSavedAt.asReadonly();
  readonly isInitializing = this._isInitializing.asReadonly();
  readonly isSubmissionPending = this._isSubmissionPending.asReadonly();
  readonly initializationError = this._initializationError.asReadonly();
  readonly hasExpired = this._hasExpired.asReadonly();
  readonly hasConfirmedSubmission = this._hasConfirmedSubmission.asReadonly();
  readonly localAnswerChanges$ = this.localAnswerChangesSubject.asObservable();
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
  readonly canSavePendingAnswers = computed(
    () => this._status() === 'in-progress' && !this._hasExpired(),
  );
  readonly totalQuestions = computed(() => this._questions().length);
  readonly currentQuestion = computed(
    () => this._questions()[this._currentQuestionIndex()] ?? null,
  );
  readonly answeredQuestionCount = computed(() => {
    const answers = this._localAnswers();
    return this._questions().filter((question) =>
      isQuestionAnswered(question, answers[String(question.id)]),
    ).length;
  });
  readonly unansweredQuestionCount = computed(
    () => this.totalQuestions() - this.answeredQuestionCount(),
  );
  readonly markedForReviewCount = computed(() => {
    const answers = this._localAnswers();
    return this._questions().filter(
      (question) => answers[String(question.id)]?.markedForReview === true,
    ).length;
  });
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
    const questionIds = new Set([...Object.keys(localAnswers), ...Object.keys(savedAnswers)]);
    const questionsById = new Map(
      this._questions().map((question) => [String(question.id), question] as const),
    );
    const changes: Record<string, AttemptAnswerUpdate | null> = {};

    for (const questionId of questionIds) {
      const localAnswer = localAnswers[questionId];
      const savedAnswer = savedAnswers[questionId];
      const question = questionsById.get(questionId);
      if (!question) {
        continue;
      }

      if (!hasAnswerPayload(localAnswer) && hasAnswerPayload(savedAnswer)) {
        changes[questionId] = null;
      } else if (!sameAnswer(localAnswer, savedAnswer)) {
        changes[questionId] = localAnswer ? toAnswerUpdate(question, localAnswer) : null;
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
  readonly canGoToPreviousQuestion = computed(() => this._currentQuestionIndex() > 0);
  readonly canGoToNextQuestion = computed(
    () => this._currentQuestionIndex() < this.totalQuestions() - 1,
  );

  beginInitialization(): void {
    this._initializationError.set(null);
    this._isInitializing.set(true);
  }

  initializeAttempt(response: StudentAttemptResponse): boolean {
    const validatedResponse = parseStudentAttemptResponse(response);

    if (!validatedResponse) {
      this.failInitialization('The server returned an invalid exam attempt.');
      return false;
    }

    const savedAnswers =
      validatedResponse.status === 'in-progress'
        ? cloneAnswers(validatedResponse.answers)
        : {};

    this._attemptId.set(validatedResponse.id);
    this._examId.set(validatedResponse.examId);
    this._exam.set(validatedResponse.exam);
    this._questions.set(
      validatedResponse.status === 'in-progress' ? validatedResponse.questions : [],
    );
    this._currentQuestionIndex.set(0);
    this._serverSavedAnswers.set(savedAnswers);
    this._localAnswers.set(cloneAnswers(savedAnswers));
    this._status.set(validatedResponse.status);
    this._hasConfirmedSubmission.set(validatedResponse.status === 'submitted');
    this._isSubmissionPending.set(false);
    this._startedAt.set(validatedResponse.startedAt);
    this._expiresAt.set(validatedResponse.expiresAt);
    this._submittedAt.set(validatedResponse.submittedAt);
    this._serverTime.set(validatedResponse.serverTime);
    this._remainingSeconds.set(validatedResponse.remainingSeconds);
    this._lastSavedAt.set(validatedResponse.lastSavedAt);
    this._hasExpired.set(
      validatedResponse.status !== 'in-progress' || validatedResponse.remainingSeconds <= 0,
    );
    this._isInitializing.set(false);
    this._initializationError.set(null);
    this.notifyRecoveryStateChanged();
    return true;
  }

  reconcileRecoveryInitialization(
    attemptId: number,
    response: StudentAttemptResponse,
    expectedRevision: number,
  ): boolean {
    if (
      attemptId !== this._attemptId() ||
      response.id !== attemptId ||
      expectedRevision !== this._revision()
    ) {
      return false;
    }

    if (response.status !== 'in-progress') {
      return this.confirmSubmittedResponse(response);
    }
    if (response.examId !== this._examId() || this._status() !== 'in-progress') {
      return false;
    }

    const answers = cloneAnswers(response.answers);
    this._serverSavedAnswers.set(answers);
    this._localAnswers.set(cloneAnswers(answers));
    this._lastSavedAt.set(response.lastSavedAt);
    this._serverTime.set(response.serverTime);
    this._expiresAt.set(response.expiresAt);
    this.updateRemainingSeconds(response.remainingSeconds);
    this.notifyRecoveryStateChanged();
    if (response.remainingSeconds <= 0) {
      this.expireAttempt();
    }
    return true;
  }

  restoreRecoveredChanges(
    pendingChanges: Readonly<Record<string, AttemptAnswerUpdate | null>>,
    pendingReviewChanges: Readonly<Record<string, boolean>>,
    confirmedAnswers: Readonly<Record<string, AttemptAnswer | null>>,
    forceConflicts = false,
  ): readonly string[] {
    if (!this.canEditAnswers()) {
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

    const questionsById = new Map(
      this._questions().map((question) => [String(question.id), question] as const),
    );
    const restoredAnswers = cloneAnswers(this._localAnswers());
    const serverAnswers = this._serverSavedAnswers();

    for (const questionId of questionIds) {
      const question = questionsById.get(questionId);
      if (!question) {
        continue;
      }

      const local: {
        optionIds?: readonly string[];
        value?: boolean | null;
        text?: string;
        markedForReview?: boolean;
      } = {};
      const currentServerAnswer = serverAnswers[questionId];
      if (currentServerAnswer) {
        if (currentServerAnswer.optionIds !== undefined) {
          local.optionIds = [...currentServerAnswer.optionIds];
        }
        if (currentServerAnswer.value !== undefined) {
          local.value = currentServerAnswer.value;
        }
        if (currentServerAnswer.text !== undefined) {
          local.text = currentServerAnswer.text;
        }
        if (currentServerAnswer.markedForReview !== undefined) {
          local.markedForReview = currentServerAnswer.markedForReview;
        }
      }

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

      const hasPayload =
        local.optionIds !== undefined || local.value !== undefined || local.text !== undefined;
      if (!hasPayload && local.markedForReview === undefined) {
        delete restoredAnswers[questionId];
      } else {
        restoredAnswers[questionId] = local;
      }
    }

    this._localAnswers.set(restoredAnswers);
    this.localAnswerChangesSubject.next();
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
    if (!this.canEditAnswers()) {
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

    if (response.examId !== this._examId()) {
      return false;
    }

    if (this._status() !== 'in-progress') {
      if (this._hasConfirmedSubmission()) {
        return false;
      }
      this._status.set('in-progress');
      this._hasExpired.set(false);
    }

    this._serverSavedAnswers.set(cloneAnswers(response.answers));
    this._lastSavedAt.set(response.lastSavedAt);
    this._serverTime.set(response.serverTime);
    if (response.remainingSeconds <= 0) {
      this.expireAttempt();
    }
    this.notifyRecoveryStateChanged();
    return true;
  }

  confirmSubmittedResponse(response: FinishedAttemptResponse): boolean {
    if (response.id !== this._attemptId() || response.examId !== this._examId()) {
      return false;
    }

    const wasServerConfirmed = this._hasConfirmedSubmission();
    this._status.set(response.status);
    this._hasConfirmedSubmission.set(true);
    this._isSubmissionPending.set(false);
    this._submittedAt.set(response.submittedAt);
    this._serverTime.set(response.serverTime);
    this._lastSavedAt.set(response.lastSavedAt);
    this._remainingSeconds.set(0);
    this._hasExpired.set(true);
    if (!wasServerConfirmed) {
      this.lifecycleEventsSubject.next('submitted');
    }
    return true;
  }

  confirmSubmission(
    attemptId: number,
    submittedAt: string,
  ): boolean {
    if (attemptId !== this._attemptId()) {
      return false;
    }

    this._status.set('submitted');
    this._hasConfirmedSubmission.set(true);
    this._isSubmissionPending.set(false);
    this._submittedAt.set(submittedAt);
    this._remainingSeconds.set(0);
    this._hasExpired.set(true);
    this.lifecycleEventsSubject.next('submitted');
    return true;
  }

  failInitialization(message: string): void {
    this.clearAttemptState();
    this._isInitializing.set(false);
    this._initializationError.set(message);
  }

  updateLocalAnswer(questionId: number, answer: AttemptAnswerValue): boolean {
    const question = this.getEditableQuestion(questionId);
    if (!question || !this.isAnswerValidForQuestion(question, answer)) {
      return false;
    }

    const key = String(questionId);
    const currentAnswers = this._localAnswers();
    const existing = currentAnswers[key];
    const answerWithReview: AttemptAnswer = {
      ...answer,
      ...(existing?.markedForReview === undefined
        ? {}
        : { markedForReview: existing.markedForReview }),
    };

    this.setLocalAnswer(questionId, answerWithReview);
    return true;
  }

  clearLocalAnswer(questionId: number): boolean {
    if (!this.getEditableQuestion(questionId)) {
      return false;
    }

    const key = String(questionId);
    const currentAnswers = this._localAnswers();
    const existing = currentAnswers[key];
    if (!existing) {
      return true;
    }

    const clearedAnswer =
      existing.markedForReview === undefined
        ? undefined
        : { markedForReview: existing.markedForReview };
    this.setLocalAnswer(questionId, clearedAnswer);
    return true;
  }

  updateMarkedForReview(questionId: number, markedForReview: boolean): boolean {
    if (!this.getEditableQuestion(questionId)) {
      return false;
    }

    const key = String(questionId);
    const currentAnswers = this._localAnswers();
    const existing = currentAnswers[key];
    const savedReviewState = this._serverSavedAnswers()[key]?.markedForReview;

    if (!markedForReview && savedReviewState !== true) {
      const updatedAnswer = { ...(existing ?? {}) };
      delete updatedAnswer.markedForReview;
      if (savedReviewState === false) {
        updatedAnswer.markedForReview = false;
      }

      this.setLocalAnswer(
        questionId,
        Object.keys(updatedAnswer).length === 0 ? undefined : updatedAnswer,
      );
      return true;
    }

    this.setLocalAnswer(questionId, {
      ...(existing ?? {}),
      markedForReview,
    });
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
    this._examId.set(null);
    this._exam.set(null);
    this._questions.set([]);
    this._currentQuestionIndex.set(0);
    this._localAnswers.set({});
    this._serverSavedAnswers.set({});
    this._status.set('idle');
    this._isSubmissionPending.set(false);
    this._startedAt.set(null);
    this._expiresAt.set(null);
    this._submittedAt.set(null);
    this._serverTime.set(null);
    this._remainingSeconds.set(null);
    this._lastSavedAt.set(null);
    this._hasExpired.set(false);
    this._hasConfirmedSubmission.set(false);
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
    this._revision.update((revision) => revision + 1);
    this.localAnswerChangesSubject.next();
    this.recoveryChangesSubject.next(this._revision());
  }

  private notifyRecoveryStateChanged(): void {
    this._revision.update((revision) => revision + 1);
    this.recoveryChangesSubject.next(this._revision());
  }

  private getEditableQuestion(questionId: number): AttemptQuestion | null {
    if (!this.canEditAnswers() || !Number.isInteger(questionId)) {
      return null;
    }

    return this._questions().find((question) => question.id === questionId) ?? null;
  }

  private isAnswerValidForQuestion(
    question: AttemptQuestion,
    answer: AttemptAnswerValue,
  ): boolean {
    if ('optionIds' in answer) {
      if (question.type !== 'single' && question.type !== 'multiple') {
        return false;
      }

      const options = question.options;
      return (
        answer.optionIds.every((optionId) => options.some((option) => option.id === optionId)) &&
        new Set(answer.optionIds).size === answer.optionIds.length &&
        (question.type !== 'single' || answer.optionIds.length <= 1)
      );
    }

    if ('value' in answer) {
      return question.type === 'truefalse';
    }

    return question.type === 'text' && answer.text.length <= 500;
  }
}
