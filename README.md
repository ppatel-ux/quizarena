# QuizArena

QuizArena is a role-based online examination platform developed using Angular. The application provides separate functionality for administrators, teachers and students and communicates with a provided mock REST API.

Frontend implementation rules are maintained in [ANGULAR_RULES.md](./ANGULAR_RULES.md), the single source of truth for current and future Angular/TypeScript work.

Architecture and backend-contract decisions are documented in [DECISIONS.md](./DECISIONS.md).
Student and teacher workflow scenarios, including their current verification results, are tracked
in [EXAM_MANUAL_VERIFICATION.md](./EXAM_MANUAL_VERIFICATION.md).

## Technology Stack

- Angular 22
- TypeScript with strict type checking
- Angular Material
- Angular CDK
- SCSS and CSS custom properties
- RxJS and Angular Signals
- npm

## Technical Decisions

- Standalone Angular architecture
- Zoneless change detection
- Client-side rendering
- Lazy-loaded feature routes
- Light and dark theme support
- Server-side pagination, filtering and sorting where supported by the API
- Local Material and CDK imports
- No external state management library

## Application Architecture

QuizArena uses feature-based organization with application-wide infrastructure and layouts.

### Directory Structure

```text
src/app/
├── core/
│   ├── auth/
│   ├── guards/
│   ├── http/
│   ├── loading/
│   ├── models/
│   ├── notification/
│   ├── routing/
│   └── theme/
├── features/
│   ├── auth/
│   ├── admin/
│   ├── errors/
│   ├── student/
│   └── teacher/
├── layouts/
│   └── app-shell/
├── app.ts
├── app.html
├── app.scss
├── app.config.ts
└── app.routes.ts
```

### Core

Contains cross-feature infrastructure organized by responsibility, including authentication,
guards, HTTP, loading, notifications, routing, and theme. The project does not maintain a
separate `shared/` folder.

### Features

Contains business functionality organized into feature areas. Components, services, and exported
feature contracts remain with their owner; feature model contracts are grouped in `models/`
folders.

- **Auth:** Login and authentication workflow.
- **Admin:** User and class management.
- **Teacher:** Question bank and examination management.
- **Student:** Examination participation and results.
- **Errors:** Access denied and page not found screens.

### Layouts

Contains application-wide page shells. Feature routes lazy-load their own pages and use core
routing components where a route placeholder is needed.

## Architecture Principles

- Maintain separation between UI logic, API communication and complex feature state wherever justified.
- Keep related feature files together.
- Avoid circular dependencies between features.
- Keep application-wide functionality in `core/` and avoid a separate maintained shared folder.
- Avoid unnecessary abstractions and generic CRUD base classes.
- Create reusable components only when meaningful reuse is identified.
- Use Angular Material directly for standard UI components.
- Build custom components for business-specific functionality.
- Create folders and files only when required.
- Maintain strict TypeScript and avoid explicit `any`.

## Getting Started

Install dependencies:

```bash
npm ci
```

Start the development server:

```bash
npm start
```

Open http://localhost:4200 in the browser.

Create a production build:

```bash
npm run build
```

## Project Status

The application includes student exam attempts and teacher question-bank, exam-listing, draft
builder, and exam-publishing workflows. Publishing makes an exam visible to students assigned to
its classes, subject to the backend schedule. Exam results/history and Teacher/Admin workflows
outside the implemented scope remain separate work. Current verification results are tracked in
[EXAM_MANUAL_VERIFICATION.md](./EXAM_MANUAL_VERIFICATION.md).

## TypeScript Models and API Contracts

QuizArena defines typed API contracts based on the supplied mock backend implementation.

- Interfaces represent plain API request and response objects.
- Type aliases represent literal unions, discriminated unions and type transformations.
- Runtime constants use `as const` when both runtime values and compile-time types are required.
- API error contracts are maintained in `core/models/`; pagination contracts are maintained by
  the teacher feature that consumes them.
- Authentication API contracts are maintained in `core/auth/models/auth.models.ts`.
- Feature-specific API contracts are maintained in their feature `models/` folders.
- Request and response contracts remain separate.
- Optional and nullable properties reflect actual backend behavior.
- ISO date-time strings remain strings in API DTOs and are explicitly converted before calculations.
- Runtime validation is introduced at critical data boundaries.
- Explicit `any`, unnecessary model duplication and universal response wrappers are avoided.

The backend README and source implementation are the source of truth for API contracts.

## API Configuration and Development Connectivity

The application uses Angular HttpClient for REST API communication.

### Running the Backend

Inside the supplied `quizarena-api` directory:

```bash
npm install
npm run start:calm
```

The backend runs at `http://localhost:3001/api`.

### Running the Frontend

Inside the Angular project:

```bash
npm ci
npm start
```

The frontend runs at `http://localhost:4200`.

### Development Proxy

The Angular development proxy forwards `/api/**` requests to `http://localhost:3001`.

Backend connectivity can be verified using:

- Direct backend: `http://localhost:3001/api/health`
- Angular proxy: `http://localhost:4200/api/health`

### API Service Conventions

- API configuration is centralized through environment files and the `API_BASE_URL` injection token.
- Feature-specific API services use Angular HttpClient and strongly typed Observables.
- API services do not subscribe internally.
- Query parameters use typed models and HttpParams.
- Functional loading, authentication and error interceptors are registered centrally in that order. Global loading tracks active HTTP subscriptions; requests can opt out with `SKIP_GLOBAL_LOADING` in `HttpContext`.
- Normalized `ApiError` values preserve the HTTP status, backend code, message, field errors and details. Feature consumers remain responsible for field-level and business-specific handling.
- `NotificationService` centralizes accessible Material snackbars. Global notifications are limited to unexpected network/server failures and session invalidations; requests with feature-level feedback can opt out using `SKIP_GLOBAL_NOTIFICATIONS`.
- Automatic retries and response caching are introduced only when justified.
- Failed API requests must not be represented as successful empty responses.

### Production Configuration

The Angular development proxy is not available in production builds.

The production hosting server must forward `/api` requests to the deployed backend, or the production environment must specify the deployed API URL with appropriate CORS configuration.

Angular environment files must not contain secrets because their values are included in the client application bundle.

## Authentication Decisions and Limitations

- `AuthService` owns authentication state, startup restoration, login/logout, session expiration and invalidation. It exposes readonly Signals; derived invalidation reason is computed from the invalidation event.
- Startup restoration validates a persisted session with the backend. The session expiration timer is one-shot and uses the absolute `expiresAt`; visibility and focus events recheck it. The backend decides whether a locally expired token is still valid.
- Authentication persistence uses only the `quizarena:auth:session` localStorage key. Cross-tab changes to that key trigger restoration or invalidation. Clearing the auth key does not delete IndexedDB exam-recovery data.
- Login, restoration and expiration-check requests can be cancelled on invalidation. Storage read/write/removal failures are surfaced through authentication state or the persistence warning.
- No refresh-token flow is implemented because the mock backend does not support one.
- The access token is stored in JavaScript-readable localStorage, not an HttpOnly cookie. This is a known security limitation; the frontend must not store secrets in environment files, and production deployment should reassess token storage with backend support.
- `/login`, `/no-access`, the root redirect and a wildcard not-found route are configured. Admin, teacher and student route trees are lazy-loaded behind role matching and activation guards. Student Assigned Exams is implemented; the other business routes remain temporary placeholders.
- Guest and authentication guards wait for session initialization. Protected routes preserve an intended destination; return URLs are parsed as Angular UrlTrees and restricted to the approved internal routes for the current role.
- Logout and invalidation events are centralized in `AuthService`. The shell redirects invalidated sessions to login without preserving a return URL for deliberate logout. The login page and shell provide retry UI for temporary session-verification failures.
- The student attempt route uses a feature-level `CanDeactivateFn` decision and a conditional browser-native `beforeunload` warning. Forced authentication redirects are not blocked.
- The authentication interceptor attaches tokens only to requests on the configured QuizArena API origin and path, excluding login. Known session-rejection codes invalidate only the session version associated with that request; unrelated 401/403 responses do not trigger logout.
- No blanket automatic retries are implemented. Unexpected network/server failures and session invalidations use deduplicated global notifications; authenticated business API behavior and context-specific error handling remain feature-level responsibilities.
- No automated authentication test runner is configured. Browser, backend-mode and storage-failure scenarios require manual verification; an Angular build alone does not verify runtime behavior.

## Application Layout and Theme

- The authenticated shell owns the responsive Material toolbar and sidenav. Role-specific links are defined in one typed navigation configuration; route guards remain responsible for access control.
- Teacher results remain reachable through `/teacher/exams/:examId/results`. There is no generic results link because that route requires an exam ID and the current exam page is a temporary placeholder.
- The sidenav is persistent on desktop and overlays content on handset widths. Successful mobile navigation closes it; the shell uses a skip link and visible keyboard focus.
- `ThemeService` applies the saved `quizarena:theme` preference before application routes render. It validates `light`/`dark`, otherwise falls back to the system preference. Storage failures leave the active theme usable for the current visit and surface a warning.
- Material's color-scheme theme tokens drive semantic colors for app surfaces and overlays. Theme preference is stored separately from authentication and is preserved on logout.

## Student Exam Start and Resume

- `/student/exams` loads the authenticated student's exam list from `GET /me/exams`. The backend returns published exams assigned to the student's class and any published exams for which the student already has an attempt, along with availability state and `serverTime`.
- Availability is displayed using backend timestamps and a monotonic elapsed-time estimate based on `serverTime`. A local UI clock updates classifications; it does not poll the API.
- Starting an available exam requires confirmation in an exam-specific Material dialog. Only the confirmed action calls `POST /exams/:id/start`; the backend remains authoritative for eligibility and availability.
- The backend returns a new attempt (`201`) or the existing in-progress attempt (`200`). The UI navigates only when the response identifies the selected exam and an active attempt with time remaining.
- Resuming calls `GET /attempts/:id` and uses the returned status and remaining time. Submitted or expired attempts are not reopened. Network/server failures during start are reconciled with `GET /me/exams/:id` and, when needed, `GET /attempts/:id`; the start mutation is not blindly retried.
- The attempt route carries only `examId` in the path and `attemptId` as a query identifier. Successful start/resume navigation may provide its already-received response as transient Router `info`; direct navigation and refresh load the authoritative response from `GET /attempts/:id`.
- `AttemptStateService` is provided by the attempt page, not at root scope. It resets on route identity changes and keeps mutable local answers separate from the last server-confirmed answers. Review flags are stored with their answer, and derived counts use question-type-aware answer checks.
- Attempt response parsing retains only the student-visible fields. Correct answers and teacher grading data are not represented in student-facing models or page state.
- The attempt page restores server-saved answers and displays the current question through the shared renderer. `ExamTimerService` is scoped to the page and derives remaining time from the server's `expiresAt`; it never decrements a stored counter.
- The backend sets `expiresAt` to the earlier of `startedAt + durationMinutes` and the exam's `closesAt`. The student timer locks editing at that deadline. The backend's 30-second grace accepts in-flight writes but does not extend answering time; after grace, the backend auto-submits, with its sweep running every 10 seconds.
- Timer synchronization estimates the server clock at response receipt from `serverTime` and half the measured request round-trip, then advances that reference using `performance.now()`. It recalculates on each tick and on visibility/focus changes. A detected wall/monotonic clock discrepancy triggers one authoritative `GET /attempts/:id`; failures do not pause or extend the local deadline. Network asymmetry and time spent in the server response path leave a small synchronization error.
- Five-minute and one-minute warnings are emitted once per active page attempt lifecycle; if restoration or inactivity skips both thresholds, only the most urgent warning is shown. At zero, the timer stops, local answers and pending changes remain intact, editing is disabled, and expiration remains distinct from server-confirmed submission.
- `PATCH /attempts/:id/answers` receives `{ answers: { "<questionId>": answer | null } }`. Single/multiple choice use `optionIds`, true/false uses `value`, short text uses `text`, and `markedForReview` may accompany an answer or be sent alone. `null` clears a saved answer; other updates merge with the existing server answer. The response includes all saved answers, `savedAt`, `serverTime` and `remainingSeconds`.
- `AttemptAutosaveService` is attempt-page scoped. Local answer changes debounce for 650 ms with a 2-second maximum wait, then a `concatMap` queue serializes saves and coalesces triggers. Each request captures the latest immutable pending snapshot; newer local values remain separate until the full server answer response confirms them. `flushPendingChanges()` provides a settlement observable for future submission coordination.
- Known `SERVER_ERROR`/`SIMULATED_ERROR` failures occur before backend mutation and receive at most two bounded automatic retries. Network or otherwise uncertain outcomes first reconcile through `GET /attempts/:id`; manual retry also reconciles when needed. Validation, authorization and terminal-attempt errors are not retried. Background saves suppress global loading and error notifications; status and failures stay visible inline.
- Expiration blocks new edits and new answer-save retries while allowing an already in-flight save to settle. Unconfirmed local changes remain pending and visible; the deadline is never extended.
- `AttemptRecoveryStorageService` uses native IndexedDB database `quizarena`, object store `attempt-recovery`, and a compound user/attempt key. It persists only pending answer/review changes, their server-confirmed baseline, and revisions. It never persists credentials, answer keys, or timer seconds.
- Recovery first retrieves authoritative attempt data. It restores changes automatically only when the server answer for each touched question still matches the stored confirmed baseline; conflicts remain stored and require an explicit student choice. Recovery storage failure is visible inline and does not prevent server autosave.
- Same-tab recovery writes and deletions are serialized and revision-protected. IndexedDB may be unavailable, evicted, blocked by another tab, or terminated before a browser closes; it is best-effort recovery, not a backup. Cross-tab simultaneous editing is not fully coordinated.
- `POST /attempts/:id/submit` returns an attempt summary. The frontend follows it with `GET /attempts/:id` and navigates to `/student/results/:attemptId` with `replaceUrl` only after terminal state is confirmed. Uncertain outcomes are reconciled before bounded retries.
- Manual submission waits up to five seconds for pending autosave changes and stops if they remain unconfirmed. At timer expiration, the client locks editing and does not send a submission request; it checks authoritative server status and preserves unconfirmed IndexedDB data. The backend applies its existing deadline finalization after the in-flight request grace period.
- The backend accepts in-flight answer and submission requests for 30 seconds after `expiresAt`; this is not extra answering time. Browser unload warnings are browser-controlled and may not appear in all mobile/browser lifecycle cases.

## Reusable Question Rendering

- Attempt question and answer contracts live in `features/student/exam-attempt/models/`; the
  question renderer and attempt state remain within that student feature.
- `QuestionRenderer` is a stateless, signal-input/output component with dedicated single-choice, multiple-choice, true/false and short-text controls. It renders plain text only and does not depend on student state, authentication or HTTP.
- The attempt page binds the current question and its state-owned answer to the renderer. Answer changes and clearing are forwarded to `AttemptStateService`; controls do not keep a second copy of answer state.
- The student attempt page owns question navigation, the question palette and mark-for-review interactions through `AttemptStateService`. The palette derives answered, unanswered, marked and current indicators independently.
- Answer completion and review counts are computed from local attempt answers. Pending updates omit server-only `savedAt` metadata and use the backend answer shape. If a saved answer is cleared while its review flag is retained, autosave sends `null` first and then restores the flag with a mark-only update.

## State Management Strategy

QuizArena follows a hybrid state management approach using Angular Signals, RxJS, focused services and typed Reactive Forms.

### State Ownership

- Component-level state is managed locally.
- Application-wide state is managed through focused root-provided services.
- Complex temporary feature state is managed through appropriately scoped services.
- Form values and validation are managed through typed Reactive Forms.
- Applied question bank filters are maintained in Router query parameters.
- The backend remains the authoritative source of business data.

### State Management Conventions

- Use Signals for synchronous reactive state.
- Use RxJS for asynchronous operations, HTTP requests, cancellation, search and autosaving.
- Keep service-owned writable signals private and expose readonly signals.
- Use computed() for derived state.
- Use effect() selectively for external synchronization.
- Use linkedSignal() only for dependent writable state.
- Maintain immutable state updates and a single source of truth.
- Avoid unnecessary Observable and Signal conversions.
- Distinguish idle, loading, success and error states.
- Do not introduce blanket caching or automatic retries.
- Use lifecycle-aware subscription and timer cleanup.
- Persist only state that requires recovery across browser refreshes or restarts.

### Exam Attempt State

A dedicated AttemptStateService is scoped to the active exam-taking component.

It manages attempt information, questions, local and saved answers, pending changes, navigation,
review markers, deadlines and progress; feature services coordinate autosaving and submission.

Recovery information is stored through a validated user-and-attempt-specific storage boundary.
Remaining exam time is derived from deadline-related information rather than a persisted countdown.

Question rendering stays inside the student exam-attempt feature and communicates answer changes
through its state service.

### Form Management

Typed Reactive Forms will be used for login, user management, question creation and exam creation. FormArray will be used for dynamic controls where appropriate.

Editable form values will not be duplicated in independent writable signals. Programmatic form updates must remain compatible with zoneless change detection.

### Dependencies

No external state management library is required. State contracts and services will be introduced progressively according to actual feature requirements.