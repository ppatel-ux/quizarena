# QuizArena code walkthrough

This guide follows the current source code. Start at the top and read it alongside the linked files in your editor. For every screen, the TypeScript file owns behavior, the HTML file binds the UI to that behavior, and the SCSS file defines its appearance. Components with inline templates or styles keep those parts in their TypeScript file.

## 1. Project architecture

```text
src/
|-- main.ts                     Starts Angular
|-- styles.scss                 Global themes and styles
|-- environments/               API configuration
+-- app/
    |-- app.config.ts           Application-wide providers
    |-- app.routes.ts           Main route definitions
    |-- app.ts/.html/.scss      Root component
    |-- core/                   Infrastructure, models and dialogs
    |   |-- models/             All application models and validation
    |   +-- dialogs/            All dialog components
    |-- features/               Business screens
    +-- layouts/                Navigation and page shell
backend/
|-- src/                        Express API
|-- data/db.json                Generated local database
+-- test/                       Backend regression tests
```

### Why models and dialogs live in core

| Folder | Purpose | Example |
| --- | --- | --- |
| core | Common infrastructure and centralized models and dialogs | AuthService, guards, Interceptors, dialog components |
| core/models | All reusable and feature-specific model files | AuthUser, AttemptQuestion, TeacherExamDetail |
| core/dialogs | All overlay dialog components and their templates/styles | ConfirmationDialog, UserFormDialog, AnswerReviewDialog |
| layouts | Common page frame | AppShell with sidebar and toolbar |
| features | One business area | Admin users, teacher exams, student attempts |

The separate shared folder has been merged into core. Angular resolves dependencies through imports and providers. Feature pages still own their behavior and use centralized models and dialogs through imports. Keeping layouts separate makes the navigation shell easy to find.

The old `core/routing/temporary-route-page/` was a placeholder while features were being built. It has been removed. `core/routing/` now contains `return-url.ts`, which decides and validates where to navigate.

### Angular vocabulary to learn once

| Code | Meaning |
| --- | --- |
| `@Component({...})` | Declares UI metadata, imports, template and styles |
| `inject(AuthService)` | Retrieves an Angular-managed service |
| `signal(false)` | Reactive state. Read with `loading()`, update with `loading.set(true)` |
| `computed(() => ...)` | Derives data from reactive state, such as answered count |
| `effect(() => ...)` | Runs a side effect when a tracked signal changes |
| `FormControl`, `FormGroup`, `FormArray` | One field, a field group, a variable-length list of form fields |
| `Observable<T>` | A typed stream such as an HTTP response or form event |
| `subscribe({next, error})` | Handles successful values and errors |
| `PageRequests.run()` | Sends work to a page-owned RxJS Subject. The constructor subscribes once and cancels outstanding requests on teardown. |
| `takeUntilDestroyed()` | Ends a subscription when its owner is destroyed |
| `finalize()` | Runs cleanup after success, failure or cancellation |
| `[disabled]="loading()"` | Binds a state value to a DOM property |
| `(click)="save()"` | Invokes a TypeScript method |
| `@if`, `@for` | Conditional and repeated template content |
| `input()`, `output()` | Parent-to-child data and child-to-parent events |
| `interface`, `type` | Describe expected data. Runtime JSON may also need validation |

## 2. App startup and main routing

| File | What it does |
| --- | --- |
| [src/main.ts](src/main.ts) | Calls bootstrapApplication(App, appConfig) |
| [app.config.ts](src/app/app.config.ts) | Provides router, HttpClient, interceptors, API URL, theme and AuthService initialization |
| [app.routes.ts](src/app/app.routes.ts) | Connects URL paths to lazy-loaded routes and components |
| [app.ts](src/app/app.ts) | Root component. Closes dialogs on session invalidation and shows session notifications |
| [app.html](src/app/app.html) | Displays the root router-outlet |
| `app.scss`, `src/styles.scss` | Application-wide layout, Material theme and common style variables |
| `src/environments/environment.ts`, `environment.development.ts` | Define API base URL |
| `proxy.conf.json` | Sends Angular development requests under /api to the local backend on port 3001 |
| `angular.json`, `tsconfig.json`, `package.json` | Build/serve configuration, strict typing and dependencies/scripts |

Initialization starts ThemeService and AuthService. AuthService checks any saved session. The router matches the URL, runs guards, and loads the component when the route is allowed. The root outlet displays Login, an error page, or AppShell. AppShell has its own child router-outlet for the actual role page.

### Complete route map

| Route | Component | Access |
| --- | --- | --- |
| / | Redirect to login | Public |
| /login | Login | Guest guard |
| /no-access | NoAccess | Public |
| /admin/users | UsersPage | Admin |
| /admin/classes | ClassesPage | Admin |
| /teacher/question-bank | QuestionBankPage | Teacher |
| /teacher/question-bank/new | QuestionEditorPage | Teacher, leave guard |
| /teacher/question-bank/:questionId/edit | QuestionEditorPage | Teacher, leave guard |
| /teacher/exams | TeacherExamsPage | Teacher |
| /teacher/exams/create | ExamBuilderPage | Teacher, leave guard |
| /teacher/exams/:examId/edit | ExamBuilderPage | Teacher, leave guard |
| /teacher/exams/:examId/results | ExamResultsPage | Teacher |
| /student/exams | AssignedExams | Student |
| /student/exams/:examId/attempt?attemptId=... | ExamAttemptPage | Student, leave guard |
| /student/results/:attemptId | ResultsPage | Student |
| /student/history | HistoryPage | Student |
| Unmatched URL | NotFound | Public |

Each role's `admin.routes.ts`, `teacher.routes.ts` or `student.routes.ts` defines its own children. The top-level app.routes.ts attaches the role guards to those trees. Pages inherit the restrictions. Angular loads their code when needed (lazy loading).

## 3. Core guards and routing

Authentication establishes the identity of the user. Authorization checks whether that identity has access to a role, action or particular record.

| Guard file | Hook | What it uses | Where it applies |
| --- | --- | --- | --- |
| [auth.guard.ts](src/app/core/guards/auth.guard.ts) | CanActivate | AuthService.initialize(), auth.state(), Router | AppShell and the no-access page |
| [guest.guard.ts](src/app/core/guards/guest.guard.ts) | CanActivate | AuthService, getValidatedReturnUrl(), getRoleDefaultRoute() | Login |
| [role.guard.ts](src/app/core/guards/role.guard.ts) exports roleGuard | CanMatch | AuthService, route data.roles, Router | Admin, teacher and student route trees |
| role.guard.ts also exports roleActivationGuard | CanActivateChild | AuthService, roles read from parent route tree | All children of each role route |
| [can-deactivate.guard.ts](src/app/core/guards/can-deactivate.guard.ts) | CanDeactivate | Calls the current component's canDeactivate() | Teacher question editor, exam builder and student attempt |

The difference between the three entry guards is important. authGuard checks that the session is verified. guestGuard redirects an already authenticated person away from login. roleGuard and roleActivationGuard check the permitted role, including later navigation inside an already-matched role route. They all reuse AuthService's initialization.

Suppose a student directly opens /teacher/exams. If the user is logged out, the authentication or matching check redirects to login with a returnUrl. If logged in as a student, the role mismatch redirects to /no-access. A teacher is allowed to enter. The backend still separately verifies that the teacher owns the exam requested.

canDeactivateGuard delegates its decision to the page. The teacher editor asks about unsaved form changes, and the student attempt asks about leaving an active exam. Cancel stays on the screen. A forced authentication redirect can bypass this protection.

### Return-URL helper

Open [return-url.ts](src/app/core/routing/return-url.ts).

- getRoleDefaultRoute() returns /admin/classes, /teacher/question-bank or /student/exams.
- getNavigationTarget() captures an attempted navigation destination.
- getValidatedReturnUrl() parses and approves internal URLs with the logged-in role's path prefix. The router then matches the feature route.

## 4. Login and error features

Open [login.html](src/app/features/auth/login/login.html) alongside [login.ts](src/app/features/auth/login/login.ts) and login.scss.

| HTML section | TypeScript connection |
| --- | --- |
| Restoring session | authState().status = initializing |
| Session unavailable | Restoration error and retrySession() |
| Signing in | Authenticated state while the page redirects |
| Email password fields | loginForm with required/email validators |
| Show/hide password | hidePassword and togglePasswordVisibility() |
| Sign in button and spinner | onSubmit(), isLoggingIn() |
| Validation/API failure | Form validators and loginError, using the normalized API message |

The page injects AuthService, FormBuilder, ActivatedRoute, Router and DestroyRef. A form value-change subscription clears a previous error when credentials are edited.

### Follow the Sign in button step by step

```mermaid
sequenceDiagram
    participant U as User
    participant P as Login page
    participant A as AuthService
    participant S as AuthApiService
    participant B as Express API
    U->>P: Enter credentials and click Sign in
    P->>P: onSubmit validates form
    P->>A: login(credentials)
    A->>S: login(credentials)
    S->>B: POST /api/auth/login
    B->>B: Verify password and active user
    B-->>S: Token, expiry and user
    S-->>A: LoginResponse
    A->>A: Save and validate session
    A-->>P: AuthUser
    P->>P: Validate destination by role
    P-->>U: Navigate to role page
```

An abbreviated reading of onSubmit() is below. The real method additionally rejects duplicate clicks, checks form validity, resets the password and handles errors.

```ts
const { email, password } = this.loginForm.getRawValue();
this.requests.run(this.auth.login({ email, password }), {
  next: () => this.loginForm.controls.password.reset(),
  error: error => this.loginError.set(
    error instanceof ApiError ? error.message : 'Unable to sign in. Please try again.',
  ),
});
```

The login page's effect observes the authenticated user and calls navigateAfterAuthentication() when the login request finishes. The same effect handles a successful session retry.

### Authentication files

| File | Responsibility |
| --- | --- |
| [auth.service.ts](src/app/core/auth/auth.service.ts) | Application-wide session state. initialize(), restoreSession(), login(), logout(), getAccessToken(), expiration and invalidation |
| [auth-api.service.ts](src/app/core/auth/auth-api.service.ts) | login() POST /auth/login, getCurrentUser() GET /auth/me |
| [auth-storage.service.ts](src/app/core/auth/auth-storage.service.ts) | Validates, reads, writes and removes the sessionStorage key quizarena:auth:session |
| `core/models/auth.models.ts` | UserRole, AuthUser, LoginRequest, LoginResponse, StoredSession, AuthState, session validation and invalidation reasons |
| `core/auth/auth-error.ts` | Classifies rejection errors so feature pages can respond appropriately |

AuthService owns the verified user signal and token/expiry. AuthStorageService stores token and expiry in sessionStorage to recover a session after refresh. Startup, retry and expiration share one verification request using GET /auth/me. The service schedules expiration and rechecks on focus and visibility changes. It uses a session version to reject stale responses from a previous account. Duplicated tabs start with a copy of the session and can then sign out or sign in independently. Logout clears the current tab's session and routes away. The user's password is never stored in browser storage.

### Error screens

| File group | When it appears and what it does |
| --- | --- |
| `features/errors/no-access/no-access.ts/.html/.scss` | Wrong role. Reads current AuthService user and computes a home link via getRoleDefaultRoute() |
| `features/errors/not-found/not-found.ts/.html/.scss` | Unmatched URL. Stateless message and navigation link |

Temporary server failures and invalid record URLs normally appear inside the feature page with its own error/retry UI. A 403 permission error alone does not expire the user's session.

## 5. Core HTTP interceptors

An interceptor intercepts HttpClient traffic centrally. Feature API services do not need to manually attach authentication to every individual request.

```mermaid
flowchart TD
  P["Feature page"] --> A["Feature API service"]
  A --> H["HttpClient"]
  H --> T["authInterceptor"]
  T --> E["errorInterceptor"]
  E --> B["Express API"]
  B --> D["Role and record checks, database"]
  D --> R["JSON success or error"]
  R --> P
```

| File | Responsibility and affected features |
| --- | --- |
| `core/http/api-base-url.token.ts` | Provides the configured API address to every HTTP service |
| [auth.interceptor.ts](src/app/core/http/auth.interceptor.ts) | Adds the Authorization Bearer token to protected API endpoints and handles authentication rejection using the request session version |
| [error.interceptor.ts](src/app/core/http/error.interceptor.ts) | Converts HttpErrorResponse to a consistent ApiError for the caller |
| `core/models/api-error.model.ts` | Status, code, message, kind, fieldErrors and details |
| `core/services/notification.service.ts` | Central Material snackbars and short-window duplicate suppression |
| `core/services/theme.service.ts` | Reads saved light/dark preference or system setting, applies the data-theme attribute, and saves changes on toggle |

### How the auth interceptor identifies a protected request

isProtectedApiRequest() resolves the configured API address and request address with the browser's
base URI. It compares the URL origins and checks that the request path is the API path or begins
with the API path followed by a slash. It then excludes /auth/login and /health. A configured
absolute API address works in the same way as the current relative /api address.

For example, when the base document is http://localhost:4200/ and API_BASE_URL is /api, a request
to /api/users belongs to the API. A request to /api-other/users or a different website does not.
The URL parser handles relative addresses, origins, pathnames and query parameters. The token
is attached only after this check and only when an access token is available.

### The Angular DOCUMENT injection token

DOCUMENT exposes the browser's HTML document through dependency injection. It provides
baseURI for resolving relative URLs, documentElement for theme styling, visibility state
and event listening, and defaultView for browser window APIs. In QuizArena it is used in
auth.interceptor.ts, ThemeService, AuthService, the exam timer, IndexedDB recovery storage
and the teacher/student leave-page protection. This keeps browser access explicit and makes
the services testable using a substituted document.

Each feature owns its loading indicators and error messages. API services use typed HttpClient requests directly. NotificationService displays explicit success or error messages requested by a page.

Responses pass back through the interceptors in reverse order. The error interceptor produces an ApiError, then the auth interceptor recognizes authentication rejection through auth-error.ts. The auth interceptor captures the session version in a local variable when attaching the token. AuthService checks that version before invalidating a session, so an older request cannot invalidate a new login. App closes open dialogs, displays the session reason and redirects to login.

## 6. Layouts and centralized models and dialogs

| File | Responsibility |
| --- | --- |
| [app-shell.ts](src/app/layouts/app-shell/app-shell.ts), app-shell.html/.scss | Toolbar, authenticated user and role display, sidebar, mobile navigation, theme toggle, sign out, child router-outlet, session redirect effects |
| [navigation.config.ts](src/app/layouts/app-shell/navigation.config.ts) | Lists menu items and display labels for all roles |
| `core/dialogs/confirmation-dialog.ts` | Reusable confirm/cancel Material dialog |
| `core/models/confirmation-dialog.model.ts` | Title, message and confirm button label |
| `core/dialogs/page-dialog.ts` | closeDialogOnDestroy() cleans up overlays when opening page is destroyed |
| `core/models/pagination.model.ts` | Pagination metadata and runtime page parsing |
| `core/models/api-validation.ts` | Reusable record, date and numeric type guards |
| `core/models/class.model.ts` | ClassSummary/ClassListResponse and parser, used by admin and teacher |
| `core/models/person-reference.model.ts` | Common person ID and name reference used by class/exam models |

AppShell chooses the navigation items based on currentUser.role. Menu visibility guides the user. Guards and server permissions provide authorization independently.

All application model files are in core/models. All dialog components are in core/dialogs. The feature tables below include both their local screen files and the central files used by those screens.

### Theme switching

ThemeService is in core/services/theme.service.ts. During startup, initialize() reads the system
preference and uses a valid saved light/dark choice from localStorage if available. The key is
quizarena:theme. The toolbar button calls toggleTheme(), which switches the isDark signal,
updates the document data-theme attribute and saves the preference. Global SCSS in
src/styles/_theme.scss applies the color scheme from that attribute. If storage cannot be
accessed during startup, the system preference is used. If saving fails after a toggle, the
current theme still changes and NotificationService displays a warning. Before Angular starts,
CSS follows the system preference, so a different saved preference can briefly appear after
the page finishes loading.

A Material dialog is an overlay that can outlive its opening component. The shared page-dialog helper registers cleanup so it closes when that page is destroyed. This is used by admin, teacher and student pages.

## 7. Student feature — Assigned exams, answering, timer, recovery and results

All student pages inherit authGuard, roleGuard and roleActivationGuard. The attempt page additionally uses canDeactivateGuard.

### 7.1 Assigned Exams

Folder [features/student/assigned-exams/](src/app/features/student/assigned-exams/).

| File | Responsibility |
| --- | --- |
| assigned-exams.ts/.html/.scss | Exam card list, grouping by availability, start/resume/review/result controls, loading/error/empty states |
| assigned-exams-api.service.ts | getAssignedExams() calls GET /me/exams, getHistory() calls GET /me/attempts |
| core/models/assigned-exams.model.ts | Exam details, time window, attempt and result summary |
| core/models/exam-instructions-dialog.model.ts | Data provided to instructions dialog and start/cancel result |
| core/dialogs/exam-instructions-dialog/exam-instructions-dialog.ts/.html/.scss | Shows rules, duration and marks, confirms start |

`refresh()` requests exams and stores the response, including serverTime. The page maintains a scoped local clock to update availability without continuously polling the backend. getSectionId() looks at existing attempt status, expiry and exam schedule.

| Section | Logic |
| --- | --- |
| Available | Published and currently open with no attempt |
| Upcoming | Opens later, cannot start yet |
| In progress | Existing attempt, Resume |
| Expired | Existing attempt at deadline, Review and submit |
| Completed | Already submitted, View result |
| Closed | No new attempt allowed |

Click Start, then `showInstructions(exam)` opens the instructions dialog. Confirm calls `startAttempt(exam)`, sending POST /exams/:id/start. The API checks eligibility and schedule and creates or returns the existing attempt. `resumeAttempt()` reads an existing attempt. A lost start response is checked using `reconcileStartOutcome()` (exam/attempt GET requests) before another start is considered.

`navigateToAttempt()` sends the browser to /student/exams/:examId/attempt?attemptId=... and can include the already-loaded response in transient Router info. This avoids an immediate duplicate GET when starting or resuming.

### 7.2 Exam attempt — all files

Folder [features/student/exam-attempt/](src/app/features/student/exam-attempt/).

| File | Responsibility |
| --- | --- |
| exam-attempt-page/exam-attempt-page.ts/.html/.scss | Main attempt UI and coordination of the state, recovery, timer, submission and navigation |
| attempt-state.service.ts | Page-scoped state owner. Questions, current index, local answers, review flags, progress, editing, submission status and payload |
| student-exam-attempt-api.service.ts | HTTP methods for start, get attempt, submit, result and exam detail |
| exam-timer/exam-timer.service.ts | Timer ticks, local deadline based on server remaining time, warnings and stop/expiry |
| exam-timer/exam-timer.ts | Countdown display |
| question-renderer/question-renderer.ts/.html/.scss | Single choice radios, multiple choice checkboxes, True/False, short text and clear |
| question-renderer/short-text-question/short-text-question.ts | Text input and typed output |
| question-navigator/question-navigator.ts | Previous and Next buttons with navigation inputs and events |
| question-palette/question-palette.ts/.html/.scss | Numbered buttons, answered/review colours and question navigation |
| attempt-recovery/attempt-recovery.service.ts | Coordinates recovery data persistence, restore and conflicts |
| attempt-recovery/attempt-recovery-storage.service.ts | IndexedDB open/read/write/delete and transaction sequencing |
| attempt-submission.service.ts | Confirms student intent, sends answers, checks failures/duplicates and navigates to result |
| core/dialogs/attempt-submit-dialog/attempt-submit-dialog.ts/.html/.scss | Confirm submission including unanswered/review counts |
| core/dialogs/attempt-leave-dialog/attempt-leave-dialog.ts/.html/.scss | Confirm leaving active attempt |
| core/models/question.models.ts | Question, option, answer and answer update types |
| core/models/exam-attempt.model.ts | Attempt and submission response types and runtime parsers |
| core/models/attempt-recovery.model.ts | Recovery record shape and validation |
| core/models/attempt-dialogs.model.ts | Data and result types for leave/submit dialogs |

The attempt page explicitly provides AttemptStateService, AttemptRecoveryService, AttemptRecoveryStorageService, AttemptSubmissionService and ExamTimerService. Those instances belong to the attempt page.

#### UI section and logic

| Page section | TypeScript connection |
| --- | --- |
| Header and back link | RouterLink, canDeactivate() and leave dialog |
| Loading and startup failure | beginInitialization(), failInitialization() and state |
| Exam status details | Exam metadata and time values in state |
| Countdown | ExamTimerService updates remainingSeconds, countdown component displays it |
| Progress and counts | computed() values in AttemptStateService |
| Recovery information | Recovery service checking/saved/error/conflict state |
| Time expired | hasExpired() and editing flag |
| Question card | Current question and local answer bound to QuestionRenderer |
| Clear answer | Renderer output → page.clearCurrentAnswer() → state.clearLocalAnswer() |
| Previous/Next | QuestionNavigator output → state navigation methods |
| Mark for review | state.toggleCurrentQuestionReview() |
| Palette number | questionSelected emits ID → state.goToQuestion() |
| Submit exam | page.submitAttempt() → submission.submit() |

#### What happens when an attempt loads?

```text
ExamAttemptPage
  -> readAttemptRoute() obtains exam and attempt IDs
  -> resetForInitialization() stops old services and resets state
  -> initializeAttempt() reuses valid navigation response or GET /attempts/:id
  -> checks attempt/exam identity
  -> state.initializeAttempt(response)
  -> examTimer.start(response)
  -> recovery.initialize(userId, attemptId)
  -> submission.activate(attemptId)
```

The page uses switchMap for route changes so older initialization work is cancelled. A browser refresh has no navigation response, so the page retrieves the authoritative attempt from the API before restoring local answers.

#### Answer flow and green/red palette

For example, selecting False in a True/False question produces `{ value: false }`.

1. QuestionRenderer receives the student's action and emits the answerChange output.
2. ExamAttemptPage.updateAnswer() gets the current question ID.
3. AttemptStateService.updateLocalAnswer(questionId, answer) validates that editing is allowed, the question exists and the answer matches its type.
4. State stores the value under the question ID. False is an answered value.
5. State recomputes answered count, review count and questionProgress().
6. QuestionPalette receives the progress as input. Its HTML adds the green answered class when answered and unmarked, or the red review class when marked. SCSS supplies the colours.
7. State emits a recovery change, which causes local IndexedDB persistence.

Navigation only changes the current question index. The answers are stored as a question-ID record, which prevents navigating to another question from replacing an earlier answer.

#### Refresh recovery

```mermaid
flowchart TD
   U["Student changes answer"] --> S["AttemptState local answers"]
   S --> E["Recovery change event"]
   E --> R["AttemptRecoveryService"]
   R --> D["IndexedDB attempt-recovery store"]
   F["Refresh"] --> G["GET /attempts/:id"]
   G --> I["Initialize server attempt and deadline"]
   I --> J["Read student + attempt IndexedDB key"]
   J --> C["Validate saved record and compare server baseline"]
   C --> L["Restore local answers and review flags"]
```

The database is named quizarena and its store is attempt-recovery. Its compound key contains student ID and attempt ID. The record stores a revision, pending answer changes, review changes and a confirmed server baseline for detecting conflicts.

Follow an edit from `AttemptStateService.notifyRecoveryStateChanged()` to `AttemptRecoveryService.saveChanges()`. It builds a record from changed answers, review flags and the original server answers. Identical changes are skipped. Clearing the last change deletes the local record. Only the storage service queues IndexedDB transactions. A newer revision supersedes an older queued edit.

On refresh, `initialize()` reads the record for the student and attempt. It checks the record against the questions before restoring it. On confirmed submission, `cleanupAfterConfirmedSubmission()` clears the record only if there are no unresolved answers.

StorageService serializes writes/deletes and validates stored record shape. RecoveryService handles higher-level decisions, including a warning if browser storage is unavailable, or explicit conflict resolution if stored local values disagree with newer server data.

#### Timer and manual submission

ExamTimerService converts the server's remainingSeconds into a local deadline, checks time periodically and on browser visibility/focus events, warns near the end and calls state.expireAttempt() at zero. That sets hasExpired, which makes canEditAnswers() false. The question renderer, clear answer and review button become disabled.

The timer never calls submitAttempt(). The student can still navigate and confirm submission while the attempt remains in progress.

```text
Student clicks Submit exam
 -> AttemptSubmissionService.submit()
 -> AttemptSubmitDialog
 -> Student confirms
 -> beginSubmission() locks editing
 -> sendSubmission()
 -> POST /attempts/:id/submit
 -> Backend stores all answers and grades exam
 -> state.confirmSubmission()
 -> Stop timer, remove recovery data, open result
```

The payload is calculated by AttemptStateService.answersForSubmission(). It includes all collected local answers and explicit answer-clearing changes. Each answer is referenced by question ID.

If the server response is lost or an error occurs, checkSubmission() reads the attempt status using GET /attempts/:id. If it is submitted, that confirms the final state. If submission is still unconfirmed, the UI offers Retry submission and asks for confirmation again. Recovery data is preserved while submission is uncertain.

The page uses canDeactivate to warn before leaving an active attempt, and beforeunload to warn on refresh/close when appropriate. Its destruction stops recovery and removes the listener. Page-scoped timer/subscriptions clean themselves up. The backend verifies the attempt belongs to the authenticated student. Editing at expiry is enforced by the frontend, and the mock API accepts manual submission after expiry.

### 7.3 Student Results and History

| File group | Responsibility |
| --- | --- |
| `features/student/results/results-page.ts/.html/.scss` | Result summary, awarded marks and expandable question-wise answer review |
| `core/models/result.model.ts` | ExamResult and ResultQuestion typed response, also used by teacher manual review |
| `features/student/history/history-page.ts/.html/.scss` | Previous submitted attempts, server sorting/pagination and result links |

ResultsPage reads attemptId from route. load() validates the number, calls GET /attempts/:id/result through StudentExamAttemptApiService and checks that the response matches the ID. The page displays error/loading or score, total, percentage, provisional/final pass/fail and time. It converts each ResultQuestion into the QuestionRenderer input and reuses the renderer in read-only mode. The correct answers and marks are visible after submission. Refresh result reads the latest grade.

HistoryPage.load() calls AssignedExamsApiService.getHistory() (GET /me/attempts). The default sort is submission date descending. Sort and paginator events update requested page/limit. Material's zero-based pageIndex is converted to the API's one-based page. The table links to the corresponding result.

## 8. Teacher feature — questions, exam builder, results and review

All teacher pages inherit the app's auth and role guards. The question editor and exam builder additionally use canDeactivateGuard.

### 8.1 Question Bank

Folder [features/teacher/question-bank/](src/app/features/teacher/question-bank/).

| File | Responsibility |
| --- | --- |
| question-bank-page.ts/.html/.scss | Search, filters, table, pagination, sorting, New/Edit, archive, unarchive and delete |
| question-editor-page.ts/.html/.scss | Shared create/edit form, dynamic question-type fields, save/retry |
| question-bank-api.service.ts | Subject and question API calls, runtime parsers and cached subject reference data |
| core/models/question-bank.model.ts | Typed teacher question union, query, mutation and response models |

The list's constructor watches queryParamMap and reactive form filters. Search uses debounceTime. onPage() and onSort() update query information. readQuery() validates URL query parameters, acceptQuery() updates form controls, navigateWithQuery() updates the URL and loadQuestions() requests the matching backend page.

Filters include search, subject, topic, difficulty, question type and active/archived status. As these filters are stored in the URL, refresh and Browser Back preserve the applied list state. The stable subject list is cached in QuestionBankApiService and reused by the question editor and builder.

confirmQuestionAction() opens the shared confirmation dialog for archive/unarchive/delete. executeQuestionAction() sends the API request, and uncertain errors can trigger reconciliation by reading the latest question before retry. Backend rejects deletion of a question frozen into a published exam.

#### Question editor form

| Section | Logic |
| --- | --- |
| Subject and topic | Subject determines topics |
| Difficulty and marks | Validated metadata |
| Question text | Required text |
| Type | Determines answer controls |
| Single/multiple choice options | Dynamic FormArray, option IDs and correctness |
| True/False | Correct Boolean answer |
| Short text | Accepted answer strings and case sensitivity |
| Save/Cancel | Typed create/update request or leave protection |

The same editor detects whether a questionId is present. For edit, loadQuestion() fetches that question and initializeForm() fills the form. toMutation() converts editable values to the appropriate type-specific API payload. POST /questions creates, PUT /questions/:id updates. Backend checks the payload and returns the saved record. Failed saves retain form values and display errors.

The teacher question bank is shared across teachers in the existing mock API. createdBy records the creator. Teacher role is required, but individual bank questions are not restricted to their creator. Published snapshots remain stable when questions later change.

### 8.2 Teacher Exams list

Open `features/teacher/exams/teacher-exams-page.ts/.html/.scss`. Sections include Create exam, search, class/status/state filters, list with sorting/pagination, and Edit/Results links.

The list uses URL-backed query state, as the question bank does. loadExams() requests a page through TeacherExamsApiService. loadClasses() retrieves the teacher's assigned classes to populate the filter. The server returns exams owned by the current teacher.

### 8.3 Exam builder

Folder [features/teacher/exams/](src/app/features/teacher/exams/). Read exam-builder-page.html next to exam-builder-page.ts and exam-builder-page.scss.

| Form section | Code responsibility |
| --- | --- |
| Title and instructions | Typed Reactive Form |
| Duration and pass percentage | Range validation |
| Opens/Closes | Validates schedule and window length, converts browser-local datetime values to ISO |
| Assigned classes | loadClasses() loads teacher's eligible classes |
| Shuffle/negative marking | Typed settings group |
| Question bank picker | loadSubjects() and loadPickerQuestions(), using QuestionBankApiService |
| Selected questions | FormArray stores questionId and marks, prevents duplicate selections |
| Reorder and remove | addQuestion(), removeQuestion(), reorderQuestion(), moveQuestion() |
| Total marks/questions | Derived from selected controls |
| Publish readiness | Validation checks for all required configuration |
| Save draft | saveDraft() → saveCurrentExam() |
| Publish | publish() → confirmation → save current draft → publishDraftById() |
| Published exam fields | acceptExam() and disablePublishedFields() restrict edits after publication |
| Retry and error | Reconciles server state if response is unclear |

toMutation() transforms the form into the API payload, using only permitted fields for published exams. Drafts can be created with POST and updated with PUT. Publishing calls POST /exams/:id/publish only after saving the current draft successfully. Backend validates details, schedule, classes, questions and marks, freezes the question snapshot and changes status to published. Existing bank edits cannot change that snapshot.

If publishing or saving appears to fail because a response was lost, the page checks persisted server state instead of blindly repeating a mutation. It permits retry only based on that check.

### 8.4 Teacher unsaved-changes service

`features/teacher/routing/unsaved-changes-protection.service.ts` is provided separately by the question editor and builder. Each configures a dirty-form condition and a confirmation message. canDeactivateGuard delegates to the page's method, which calls this service. It can attach beforeunload for refresh/close, removes that listener during cleanup, and supports leaving after successful save or forced authentication invalidation.

### 8.5 Exam results and manual answer review

| File | Responsibility |
| --- | --- |
| exam-results-page.ts/.html/.scss | Loads exam, overall backend stats and student attempt table |
| core/dialogs/answer-review-dialog/answer-review-dialog.ts/.html/.scss | Loads detailed result, displays pending answers and accepted answers, validates and saves manual marks |
| teacher-exams-api.service.ts | Exam listing, classes, exam read/create/update/publish, stats, student attempts and awardMarks() |
| core/models/teacher-exams.model.ts | Exam summary/detail, settings, selections, query and mutation contracts, response parsers |
| core/models/exam-results.model.ts | ExamStats, StudentAttempt, attempt page and result status contracts |

ExamResultsPage reads examId and calls loadExam() (GET /exams/:id). Once the published exam is loaded, loadStats() calls GET /exams/:id/stats and loadRows() calls GET /exams/:id/attempts. Statistics are separate from the filtered student table, so searching one student does not change the whole-exam average.

UI sections include the exam title, overall submissions/statistics, student name and class search, status/result/review filters, sortable attempt rows, paginator and Pending review action. Earlier list requests are cancelled when filters change.

The parent opens AnswerReviewDialog for a pending student. The dialog calls StudentExamAttemptApiService.getResult() to fetch detailed answer review. It renders the student response and accepted answers in sections. save(question) validates finite marks from zero to the question maximum and TeacherExamsApiService.awardMarks() sends PATCH /attempts/:attemptId/answers/:questionId/marks.

The refreshed result removes reviewed questions from the pending list and updates its summary. resultChanged emits to the parent, which reloads attempts and statistics. The student refreshes the same result API and sees the revised score.

Remember that a student marking a question for review only sets a navigation reminder. Teacher manual review occurs for unmatched non-empty short-text answers after submission.

## 9. Admin feature

Admin pages inherit authGuard and both role guards. User/class mutations are also checked by the API's admin permission.

### 9.1 Users

Folder [features/admin/users/](src/app/features/admin/users/).

| File | Responsibility |
| --- | --- |
| users-page.ts/.html/.scss | Add user, search, role filter, table, sorting, paginator, Edit and Deactivate/Reactivate |
| core/dialogs/user-form-dialog/user-form-dialog.ts/.html | Shared add/edit user form. Styles are inline |
| users-api.service.ts | list(), create(), update(), changeStatus() |

UsersPage.load() sends GET /users with q, role, sort, order, page and limit. It unsubscribes an older request before a new filter query, then updates users and total from the response. Search uses debounceTime. Loading and errors get their own UI state.

openForm(user) passes null for add and existing AuthUser for edit. UserFormDialog uses that data to initialize its typed controls. New user requires name, email, teacher/student role and password; class is optional for students. Classes with no teacher assignment are disabled. Existing account edits update name/email. Save chooses POST /users or PATCH /users/:id. Duplicate email and API field errors are displayed on the relevant controls. A successful save closes the dialog with true and the parent reloads the list.

confirmStatus(user) uses the shared dialog, then changeStatus() chooses the activate/deactivate endpoint. Deactivation preserves the record and results. The backend rejects login and subsequent authenticated requests from an inactive account. Reactivation permits login again.

### 9.2 Classes

Folder [features/admin/classes/](src/app/features/admin/classes/).

| File | Responsibility |
| --- | --- |
| classes-page.ts/.html/.scss | New class form, list of classes, selected class, assigned teacher controls, available and enrolled student lists |
| classes-api.service.ts | Paginated list/get/create, assignTeachers(), addStudent(), removeStudent() and people() using UsersApiService |

load() retrieves class summaries, teachers and unassigned student options, then the selected class detail. Selecting a different class fetches that class detail. The reusable loadPages() method reads all required pages, cancels on destruction, and retries temporary failures individually.

create() validates name, POSTs it, updates the class list from the returned class and selects it. assignTeachers() confirms and PATCHes teacherIds. addStudent() confirms and POSTs studentId; removeStudent() confirms and DELETEs enrollment. Successful operations update the selected class and available student list.

One class per student is enforced by the backend by using a single classId on the user and rejecting a student who already belongs to another class. The teacher-first restriction and restriction against removing the last teacher with students enrolled are enforced in the current frontend. The backend does not enforce those specific extra rules.

Class assignment affects other features. Teacher class assignment determines their available classes in the exam builder. Student class assignment determines newly eligible exams. Previously started and submitted attempts have their own visibility rules.

## 10. Complete frontend API map

All paths below omit the common /api prefix. All protected endpoints receive the Bearer token via the auth interceptor.

| Frontend API service | Methods and endpoint | Callers |
| --- | --- | --- |
| AuthApiService | login POST /auth/login, getCurrentUser GET /auth/me | AuthService |
| UsersApiService | list GET /users, create POST /users, update PATCH /users/:id, changeStatus POST /users/:id/deactivate or /reactivate | UsersPage, UserFormDialog, ClassesApiService |
| ClassesApiService | list GET /classes, get GET /classes/:id, create POST /classes, assignTeachers PATCH /classes/:id, addStudent POST /classes/:id/students, removeStudent DELETE /classes/:id/students/:studentId | ClassesPage and UserFormDialog |
| QuestionBankApiService | getSubjects GET /subjects, getQuestions GET /questions, getQuestion GET /questions/:id, createQuestion POST /questions, updateQuestion PUT /questions/:id, archiveQuestion POST /questions/:id/archive, unarchiveQuestion POST /questions/:id/unarchive, deleteQuestion DELETE /questions/:id | QuestionBankPage, QuestionEditorPage and ExamBuilderPage |
| TeacherExamsApiService | getExams GET /exams, getClasses GET /classes, getExam GET /exams/:id, createExam POST /exams, updateExam PUT /exams/:id, publishExam POST /exams/:id/publish | TeacherExamsPage, ExamBuilderPage, ExamResultsPage |
| TeacherExamsApiService | getAttempts GET /exams/:id/attempts, getStats GET /exams/:id/stats, awardMarks PATCH /attempts/:id/answers/:questionId/marks | ExamResultsPage, AnswerReviewDialog |
| AssignedExamsApiService | getAssignedExams GET /me/exams, getHistory GET /me/attempts | AssignedExams, HistoryPage |
| StudentExamAttemptApiService | startExam POST /exams/:id/start, getStudentExam GET /me/exams/:id, getAttempt GET /attempts/:id, submitAttempt POST /attempts/:id/submit, getResult GET /attempts/:id/result | AssignedExams, ExamAttemptPage, recovery/submission services, ResultsPage and teacher AnswerReviewDialog |

Run `npm run check:reactive` to check that explicit subscriptions stay in constructors or ngOnInit. Angular subscribes to guard results and lazy routes. PageRequests uses one constructor subscription per owner, with mergeAll for independent work and takeUntilDestroyed for cancellation. IndexedDB uses concatAll so queued writes finish in order before the database closes.

Each API method returns a typed Observable. Paginated admin reads use `expand` to fetch successive pages and `reduce` to combine them. Some API services receive HTTP JSON as unknown and validate it in their model parser before returning a typed contract. Other API services rely on the declared response type and any feature-level checks.

The backend supports extra endpoints that the current UI does not call in its normal workflows, including GET /health, GET /users/:id, DELETE /classes/:id, GET /questions/random, DELETE /exams/:id, PATCH /attempts/:id/answers and POST /attempts/:id/events. In the student exam flow, the legacy answer PATCH route is unused. The frontend stores answers locally, then sends them during manual submission.

## 11. How the backend actually works

The API is JavaScript Express, while the frontend is strict TypeScript. The backend checks permissions, validates data, calculates marks and writes records.

Folder [backend/src/](backend/src/).

| File/folder | Role |
| --- | --- |
| server.js | Startup, generate missing demo database, migrate historical attempts, launch HTTP listener |
| config.js, core/settings.js | Port, token TTL, mock error/delay settings |
| paths.js | Database file paths |
| app.js | Creates Express app, token authentication middleware, error handlers and route registration under /api |
| core/db.js | Reads JSON and supplies collection operations for get/filter/insert/update/remove and persistence |
| core/auth.js | Password hashing/verification, signed JWT issuance/validation, identify, requireAuth and requireRole |
| core/chaos.js | Simulates temporary errors/delays for API resilience testing |
| core/http.js and core/errors.js | Standard response error formatting, request logging and not-found handling |
| core/validation.js | Input validators |
| core/listing.js | Query parsing, sorting, filtering and page formation |
| core/time.js and core/random.js | Time and seeded random utilities |
| domain.js | Domain constants and state helpers |
| features/auth.js | Login and current-user route |
| features/users.js | User list, create, edit, deactivate/reactivate |
| features/classes.js | Classes, teacher assignment and student enrollment |
| features/questions.js | Question bank and subject data |
| features/exams.js | Teacher exams and publish, result listings and stats, student exam eligibility and start |
| features/attempts.js | Student attempt, submission, history, result and teacher manual marks |
| attempt-service.js | Creates an attempt with its absolute expiry, question order and optional shuffled option order |
| snapshot.js | Freezes exam question content at publication |
| marking.js | Automatic matching, totals, pending review, pass/fail and finalization |
| views.js | Converts stored data to appropriate client response views |
| restore-manual-attempts.js | Historical auto-submission records migrated into submitted history and archived for preservation |
| seed/seed.js and seed/content.js | Generates demo accounts, classes, questions, exams and attempts |

### Backend authorization

`app.js` registers auth.identify after JSON parsing. The middleware in core/auth.js parses the Bearer token, verifies its signature and expiration, finds the current database user and checks active status. Feature route handlers then use requireAuth or requireRole and, where needed, compare ownership.

| Who | Backend permissions |
| --- | --- |
| Unauthenticated | Login, health |
| Admin | User and class management plus staff class/subject reads |
| Teacher | Shared question bank, assigned classes, own exams, own exam results and manual grading |
| Student | Eligible assigned exams, own attempts, own result/history |

When a teacher opens exam ID 12, the API checks that exam.createdBy is the authenticated teacher. When a student opens attempt ID 45, the API checks attempt.studentId. Changing numbers in a URL cannot legitimately provide access to another user's records.

### Database relationships

```mermaid
erDiagram
    USER }o--o| CLASS : belongs_to
    USER }o--o{ CLASS : teaches
    USER ||--o{ EXAM : creates
    CLASS }o--o{ EXAM : assigned_to
    EXAM }o--o{ QUESTION : includes_snapshot
    EXAM ||--o{ ATTEMPT : receives
    USER ||--o{ ATTEMPT : takes
```

The mock database stores JSON collections. Users have classId and role. Classes have teacherIds. Exams have classIds, createdBy, question selections and a snapshot after publishing. Attempts store examId, studentId, question order, deadline, answers and eventually an embedded result.

When the backend starts an attempt, attempt-service.js calculates expiresAt as the earlier of the exam's closing time and the student's start time plus the configured duration. For a five-minute exam that closes in two minutes, the student has two minutes. It stores the chosen question and option order with the attempt so those values survive a refresh.

For example, assigning a student updates their classId; publishing an exam stores the question snapshot and status; starting an exam creates their attempt/deadline; manual submission writes answers and calculates the result; manual review updates one breakdown entry and recalculates the final score.

### Exam marking

Open [backend/src/marking.js](backend/src/marking.js). The grading function autoMark() evaluates the response against the frozen snapshot.

| Question/answer | Result |
| --- | --- |
| Single choice | Full marks for matching option set |
| Multiple choice | Full marks for exact matching set, no partial selection credit |
| True/False | Full marks for matching Boolean |
| Short text matching an accepted answer | Full marks |
| Non-empty unmatched short text | Pending review, provisional zero marks |
| Unanswered | Zero marks |

Text normalization trims whitespace, collapses repeated spaces and respects case sensitivity. Negative marking applies to wrong objective answers if enabled, and the overall score is floored at zero.

computeResult() iterates over the snapshot and calculates total score/total marks, percentage, pass/fail and question breakdown. It preserves manually awarded marks. finalizeAttempt() changes the status to submitted, records submittedAt and time taken and computes those results. A pending result remains provisional until the teacher awards marks to every pending question. Both screens use values returned by the API.

## 12. Dependencies between features

| Change or action | Follow-on effect |
| --- | --- |
| Login/logout/session expiry | AuthService changes state, guards determine access, interceptors attach tokens and AppShell handles redirects |
| Admin deactivates account | Backend rejects that person's login and later authenticated requests. Error interceptor and AuthService clear the matching rejected session |
| Teacher assigned to class | Class API returns the teacher's eligible classes in exam builder |
| Student assigned to class | Student exams endpoint can return newly eligible exams |
| Teacher makes/edits question | Bank and picker read it. Existing published snapshot remains unchanged |
| Teacher publishes exam | Eligible student sees it when open |
| Student enters answer | Local state changes question colours/counts and triggers IndexedDB save |
| Student confirms submission | Backend saves answers and result. Student result/history and teacher results/statistics become available |
| Teacher saves manual marks | Backend recomputes result. Teacher reloads stats/table and student result can refresh |
| Theme toggled | ThemeService changes the document data-theme attribute. The global SCSS applies the chosen colour scheme. |

## 13. How to study the code

Follow a UI action end to end. Avoid trying to memorize all files at once.

1. Trace main.ts → app.config.ts → app.routes.ts. Open a URL and identify its component.
2. Read the two error pages. Then open login.html and find onSubmit() in login.ts.
3. Trace login.ts → AuthService → AuthApiService → backend auth route. Open the core guard files and understand when each runs.
4. Trace one API request through the two interceptors. Observe the page loading indicator and a server error.
5. Study UsersPage and UserFormDialog. Create an account and follow its request.
6. Study ClassesPage. Assign a teacher, enroll a student and inspect the record relationships.
7. Study QuestionBankPage and QuestionEditorPage. Create each question type and inspect the payload.
8. Study ExamBuilderPage. Save a draft and publish it, which are two separate API mutations.
9. Study AssignedExams, then exam-attempt-page, state service, renderer, question palette and timer.
10. Study recovery service and storage service. Refresh mid-exam and inspect local recovery.
11. Study AttemptSubmissionService, ResultsPage and HistoryPage. Submit manually and confirm only one attempt was finalized.
12. Study Teacher ExamResultsPage and AnswerReviewDialog. Award marks and refresh the student result. Finally read backend marking.js and trace the persisted result.

### DevTools exercises

Open the browser Developer Tools Network panel and select Fetch/XHR. Observe the request URL, HTTP method, payload, response and status.

- Sign in and inspect POST /api/auth/login. Then refresh and look for GET /api/auth/me.
- Search users or questions and inspect the query parameters.
- Save and publish a draft. Observe POST /api/exams followed by POST /api/exams/:id/publish.
- Start the exam and observe POST /api/exams/:id/start.
- Answer two questions. In Application > IndexedDB > quizarena > attempt-recovery, inspect the local record. No answer PATCH or submit POST should occur yet.
- Refresh, verify GET /api/attempts/:id and inspect restored values.
- Manually submit and inspect POST /api/attempts/:id/submit. Verify that both question IDs appear in its answer payload.
- Mark a pending answer as teacher and watch PATCH /api/attempts/:id/answers/:questionId/marks, followed by table/stat requests. Refresh the student result.

### Self-check questions

- Can you explain why authentication, route role checks and backend record checks are separate?
- Can you trace a login click from HTML to the backend and then to the correct page?
- Can you explain how a feature manages its own loading state and API errors?
- Where does an answer live before the student submits?
- Which file controls the timer, and why can an expired attempt still be submitted manually?
- Why is a false True/False answer counted as answered?
- How does a teacher's manual mark change the result shown to the student?
- Why does the teacher's overall average use the statistics endpoint even when the student list is filtered?
- What subscriptions, timer and recovery resources are page-scoped?
- Could you explain when to put a file inside core, layouts or one feature?



