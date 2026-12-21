import { closeDialogOnDestroy } from '../../../../core/dialogs/page-dialog';
import { isRecord } from '../../../../core/models/api-validation';
import { DatePipe, DOCUMENT } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
  ActivatedRoute,
  NavigationEnd,
  NavigationStart,
  Router,
  RouterLink,
} from '@angular/router';
import {
  catchError,
  defaultIfEmpty,
  distinctUntilChanged,
  EMPTY,
  filter,
  firstValueFrom,
  from,
  map,
  merge,
  Observable,
  of,
  startWith,
  switchMap,
  tap,
} from 'rxjs';

import { ApiError } from '../../../../core/models/api-error.model';
import { AuthService } from '../../../../core/auth/auth.service';
import { CanDeactivateAware } from '../../../../core/guards/can-deactivate.guard';
import { QuestionRenderer } from '../question-renderer/question-renderer';
import {
  AttemptLeaveDialog,
} from '../../../../core/dialogs/attempt-leave-dialog/attempt-leave-dialog';
import { AttemptRecoveryService } from '../attempt-recovery/attempt-recovery.service';
import { AttemptRecoveryStorageService } from '../attempt-recovery/attempt-recovery-storage.service';
import { AttemptSubmissionService } from '../attempt-submission.service';
import { ExamTimer } from '../exam-timer/exam-timer';
import { ExamTimerService } from '../exam-timer/exam-timer.service';
import type {
  AttemptLeaveDialogData,
  AttemptLeaveDialogResult,
} from '../../../../core/models/attempt-dialogs.model';
import { AttemptStateService } from '../attempt-state.service';
import { QuestionNavigator } from '../question-navigator/question-navigator';
import { QuestionPalette } from '../question-palette/question-palette';
import {
  AttemptAnswer,
  AttemptAnswerValue,
  AttemptQuestion,
  StudentAttemptResponse,
  parseStudentAttemptResponse,
} from '../../../../core/models/exam-attempt.model';
import { StudentExamAttemptApiService } from '../student-exam-attempt-api.service';

interface AttemptRoute {
  readonly examId: number | null;
  readonly attemptId: number | null;
  readonly key: string;
}

interface AttemptInitializationRequest extends AttemptRoute {
  readonly navigationResponse: unknown;
}

interface NavigationAttemptContext {
  readonly response: unknown;
}

function positiveInteger(value: string | null): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

@Component({
  selector: 'app-exam-attempt-page',
  imports: [
    DatePipe,
    MatButtonModule,
    MatProgressBarModule,
    MatProgressSpinnerModule,
    QuestionRenderer,
    QuestionNavigator,
    QuestionPalette,
    ExamTimer,
    RouterLink,
  ],
  providers: [
    // Services used in this component
    AttemptStateService,
    AttemptRecoveryService,
    AttemptRecoveryStorageService,
    AttemptSubmissionService,
    ExamTimerService,
  ],
  templateUrl: './exam-attempt-page.html',
  styleUrl: './exam-attempt-page.scss',
})
export class ExamAttemptPage implements CanDeactivateAware {
  protected readonly attemptState = inject(AttemptStateService);
  protected readonly recovery = inject(AttemptRecoveryService);
  protected readonly submission = inject(AttemptSubmissionService);

  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(StudentExamAttemptApiService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly dialog = inject(MatDialog);
  private readonly examTimer = inject(ExamTimerService);
  private pendingNavigationContext = this.readNavigationContext();
  private pendingLeaveDecision: Promise<boolean> | null = null;
  private beforeUnloadRegistered = false;
  private readonly beforeUnloadHandler = (event: BeforeUnloadEvent): void => {
    if (!this.shouldProtectBrowserExit()) {
      return;
    }
    event.preventDefault();
    event.returnValue = ''; 
  };

  constructor() {
    merge(
      this.attemptState.recoveryChanges$,
      this.attemptState.lifecycleEvents$,
    )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.updateBeforeUnloadListener());

    this.destroyRef.onDestroy(() => {
      this.recovery.stop();
      this.removeBeforeUnloadListener();
    });

    this.router.events
      .pipe(
        filter((event): event is NavigationStart => event instanceof NavigationStart),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.pendingNavigationContext = this.readNavigationContext();
      });

    const navigationRequests = this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map(() => this.takeInitializationRequest()),
      startWith(this.takeInitializationRequest()),
      distinctUntilChanged((previous, current) => previous.key === current.key),
    );
    navigationRequests
      .pipe(
        tap(() => this.resetForInitialization()),
        switchMap((request) => this.initializeAttempt(request)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }

  protected async retryInitialization(): Promise<void> {
    this.resetForInitialization();
    await firstValueFrom(
      this.initializeAttempt({
        ...this.readAttemptRoute(),
        navigationResponse: null,
      }).pipe(takeUntilDestroyed(this.destroyRef)),
      { defaultValue: undefined },
    );
  }

  protected retryRecoveryVerification(): void {
    void this.recovery.retryVerification();
  }

  protected submitAttempt(): void {
    void this.submission.submit();
  }

  private resetForInitialization(): void {
    this.submission.stop();
    this.recovery.stop();
    this.examTimer.stop();
    this.removeBeforeUnloadListener();
    this.attemptState.reset();
  }

  protected retrySubmission(): void {
    this.submission.retry();
  }

  protected navigateToResult(): void {
    this.submission.navigateToResult();
  }

  canDeactivate(): Promise<boolean> {
    const isSubmitted = this.attemptState.status() === 'submitted';
    if (
      !this.auth.currentUser() ||
      isSubmitted ||
      (this.attemptState.status() !== 'in-progress' &&
        !this.submission.isBusy())
    ) {
      return Promise.resolve(true);
    }

    if (this.pendingLeaveDecision) {
      return this.pendingLeaveDecision;
    }

    const data: AttemptLeaveDialogData = {
      pendingChanges: this.attemptState.hasPendingAnswerChanges(),
      submissionUnconfirmed: this.submission.isBusy(),
    };
    const dialogRef = closeDialogOnDestroy(this.dialog.open<
      AttemptLeaveDialog,
      AttemptLeaveDialogData,
      AttemptLeaveDialogResult
    >(AttemptLeaveDialog, {
      data,
      ariaLabelledBy: 'attempt-leave-title',
      role: 'alertdialog',
      autoFocus: 'first-tabbable',
    }), this.destroyRef);

    this.pendingLeaveDecision = firstValueFrom(
      dialogRef.afterClosed().pipe(
        map((result) => result === 'leave'),
        defaultIfEmpty(false),
      ),
    ).finally(() => {
      this.pendingLeaveDecision = null;
    });
    return this.pendingLeaveDecision;
  }

  protected answerFor(question: AttemptQuestion): AttemptAnswer | null {
    return this.attemptState.localAnswers()[String(question.id)] ?? null;
  }

  protected updateAnswer(answer: AttemptAnswerValue): void {
    const question = this.attemptState.currentQuestion();
    if (question) {
      this.attemptState.updateLocalAnswer(question.id, answer);
    }
  }

  protected clearCurrentAnswer(): void {
    const question = this.attemptState.currentQuestion();
    if (question) {
      this.attemptState.clearLocalAnswer(question.id);
    }
  }

  private readNavigationContext(): NavigationAttemptContext {
    const navigationInfo: unknown = this.router.currentNavigation()?.extras.info;
    if (!isRecord(navigationInfo)) {
      return { response: null };
    }

    return {
      response: navigationInfo['attemptResponse'],
    };
  }

  private takeInitializationRequest(): AttemptInitializationRequest {
    const request = {
      ...this.readAttemptRoute(),
      navigationResponse: this.pendingNavigationContext.response,
    };
    this.pendingNavigationContext = {
      response: null,
    };
    return request;
  }

  private readAttemptRoute(): AttemptRoute {
    const examId = positiveInteger(this.route.snapshot.paramMap.get('examId'));
    const attemptId = positiveInteger(this.route.snapshot.queryParamMap.get('attemptId'));

    return {
      examId,
      attemptId,
      key: `${examId ?? 'invalid'}:${attemptId ?? 'invalid'}`,
    };
  }

  private initializeAttempt(
    request: AttemptInitializationRequest,
  ): Observable<StudentAttemptResponse> {
    if (request.examId === null || request.attemptId === null) {
      this.attemptState.failInitialization(
        'A valid exam and attempt identifier are required to open this attempt.',
      );
      return EMPTY;
    }

    const attemptId = request.attemptId;
    const examId = request.examId;
    this.attemptState.beginInitialization();

    const navigationResponse = parseStudentAttemptResponse(request.navigationResponse);
    const response$ =
      navigationResponse?.id === attemptId && navigationResponse.examId === examId
        ? of(navigationResponse)
        : this.api.getAttempt(attemptId).pipe(map(parseStudentAttemptResponse));

        // we have used switch map here because we want to cancel any previous request if a new one comes in, and only care about the latest one.
        //  This is important in case the user navigates to a different attempt before the previous one has finished loading.
    return response$.pipe(
      switchMap((response) => {
        if (!response) {
          this.attemptState.failInitialization('The server returned an invalid exam attempt.');
          return EMPTY;
        }
        if (response.id !== attemptId || response.examId !== examId) {
          this.attemptState.failInitialization('The requested attempt does not belong to this exam.');
          return EMPTY;
        }

        this.attemptState.initializeAttempt(response); // initialize the attempt state with the response data
        this.examTimer.start(response); // start the exam timer with the response data
        const userId = this.auth.currentUser()?.id;
        if (userId === undefined) {
          return of(response);
        }

        return from(this.recovery.initialize(userId, response.id)).pipe( 
          //retrieves any locally saved answers from IndexedDB using the student ID and attempt ID.
          tap(() => {
            this.submission.activate(response.id); // activates the submission service for the current attempt, allowing the student to submit their answers.
            this.updateBeforeUnloadListener(); // sets up a listener for the browser's beforeunload event to warn the user if they try to leave the page with unsaved changes.
          }),
          map(() => response),
        );
      }),
      catchError((error: unknown) => {
        this.attemptState.failInitialization(this.getInitializationError(error)); 
        // if an error occurs during the initialization process, it sets the initialization error state with a user-friendly message based on the type of error encountered.
        return EMPTY;
      }),
    );
  }

  private updateBeforeUnloadListener(): void {
    const browserWindow = this.document.defaultView;
    if (!browserWindow) {
      return;
    }

    const shouldRegister = this.shouldProtectBrowserExit();
    if (shouldRegister && !this.beforeUnloadRegistered) {
      browserWindow.addEventListener('beforeunload', this.beforeUnloadHandler);
      this.beforeUnloadRegistered = true;
    } else if (!shouldRegister) {
      this.removeBeforeUnloadListener();
    }
  }

  private removeBeforeUnloadListener(): void {
    if (!this.beforeUnloadRegistered) {
      return;
    }
    this.document.defaultView?.removeEventListener('beforeunload', this.beforeUnloadHandler);
    this.beforeUnloadRegistered = false;
  }

  private shouldProtectBrowserExit(): boolean {
    return this.attemptState.status() === 'in-progress';
  }

  private getInitializationError(error: unknown): string {
    if (!(error instanceof ApiError)) {
      return 'The exam attempt could not be loaded. Check your connection and try again.';
    }

    switch (error.code) {
      case 'FORBIDDEN':
        return 'You are not authorized to access this attempt.';
      case 'NOT_FOUND':
        return 'This attempt could not be found.';
      case 'ATTEMPT_EXPIRED':
        return 'The attempt deadline has passed. This attempt cannot be resumed.';
      case 'ATTEMPT_SUBMITTED':
      case 'ALREADY_SUBMITTED':
        return 'This attempt has already been submitted and cannot be reopened.';
      case 'TOKEN_EXPIRED':
      case 'INVALID_TOKEN':
      case 'UNAUTHENTICATED':
      case 'ACCOUNT_DEACTIVATED':
        return 'Your session is no longer valid. Sign in again to continue.';
      default:
        if (error.kind === 'network') {
          return 'The exam attempt could not be reached. Check your connection and try again.';
        }
        if (error.status >= 500) {
          return 'The exam attempt could not be loaded because the server is temporarily unavailable.';
        }
        return 'The exam attempt could not be loaded. Try again or return to assigned exams.';
    }
  }
}
