# QuizArena

QuizArena is an Angular exam-management application with three roles. Administrators manage users and classes, teachers create exams and review results, and students take assigned exams and view their grades. A local Node.js/Express mock API provides authentication, exam scheduling, grading, and JSON-file persistence.

## Run locally

Use Node.js 24 LTS and npm 11. The project was verified with Node.js 24.22.1 and npm 11.19.1.

Clone the repository and install the Angular dependencies.

```bash
git clone https://github.com/ppatel-ux/quizarena.git
cd quizarena
npm ci
```

### Start the backend (terminal 1)

From the repository root:

```bash
cd backend
npm ci
npm run start:calm
```

The API runs at `http://localhost:3001/api`. On first startup it creates demo data in `backend/data/db.json`. Calm mode disables the mock server's random failures and delays for a reliable demo.

To exercise error handling, stop the server and run `npm start` from the backend directory instead. A short session can be tested using `npm run start:short-session`. For fresh demo records, stop the server before running `npm run reset`. Reset replaces the local demo database.

### Start the frontend (terminal 2)

From the repository root:

```bash
npm start
```

Open [http://localhost:4200](http://localhost:4200). Angular's development proxy forwards `/api` to port 3001. Check [http://localhost:3001/api/health](http://localhost:3001/api/health) if the frontend cannot reach the backend.

### Demo accounts

The seeded accounts all use the local demo password `Password@123`.

| Email | Role |
| --- | --- |
| admin@quizarena.test | Admin |
| meera@quizarena.test | Teacher (Class 10-A and 10-B) |
| rohan@quizarena.test | Student (Class 10-A) |
| ayaan@quizarena.test | Deactivated student for login rejection tests |

Use separate browser tabs for the teacher and student during the demo. Each tab has its own login session. Duplicating a tab copies its current session, and signing out of either tab leaves the other signed in.

## Project status

### Implemented

| Area | Features |
| --- | --- |
| Authentication | Login, logout, role-based routing, independent tab sessions, session restoration and expiration |
| Admin | Create and edit users, deactivate and reactivate accounts, server-side search/filter/sort/pagination, create classes, assign teachers and enroll or remove students |
| Teacher | Question bank with single choice, multiple choice, true/false and short text, draft and publish exams, student results, whole-exam statistics and manual review |
| Student | Assigned exams, start and resume, countdown, question navigation, review markers, local answer recovery on refresh, manual submission, answer review and exam history |
| UI | Angular Material, responsive navigation, light/dark theme, loading, empty and error states |

Students' answers are saved locally in IndexedDB while taking an exam. Submission sends the answers only when the student confirms. Timer expiry locks editing, and students can still submit manually. A short-text response that differs from the accepted answers enters teacher review and the score remains provisional until all pending answers are marked.

### Not implemented or known limitations

- Public registration, password recovery and email verification. Admin creates student and teacher accounts.
- Production deployment, production authentication and a persistent database service. The supplied local API uses JSON storage and demo credentials. The frontend stores authentication in JavaScript-readable sessionStorage.
- Server-side enforcement of requiring a teacher before adding students to a class. The frontend enforces this requirement in its class and user screens.
- Tamper-resistant timer enforcement for the final answer payload. The frontend locks answers at expiry, and the mock API accepts manual submission after expiry.
- Guaranteed offline recovery, storage quota recovery and simultaneous editing of one attempt in multiple browser tabs. IndexedDB provides best-effort local recovery.
- Full automated frontend test suite, cross-browser/device coverage and long-running heap profiling.
- The production build passes with a warning because the initial bundle exceeds the configured 500 KB budget.

## Folder structure

```text
quizarena/
|-- backend/                 # Express mock API, seed data and regression tests
|-- src/
|   +-- app/
|       |-- core/            # Common infrastructure, centralized models and dialogs
|       |   |-- models/      # All application data models and validation helpers
|       |   +-- dialogs/     # Reusable and feature-specific dialog components
|       |-- features/
|       |   |-- auth/        # Login
|       |   |-- admin/       # Users and classes
|       |   |-- teacher/     # Question bank, exam builder, results and review
|       |   |-- student/     # Assigned exams, attempts, history and results
|       |   +-- errors/      # Access denied and not found
|       |-- layouts/         # App shell and role navigation
|       |-- app.config.ts
|       +-- app.routes.ts
|-- README.md
|-- DEMO.md
|-- CHALLENGES.md
|-- PROJECT_WALKTHROUGH.md
+-- EXAM_MANUAL_VERIFICATION.md
```

Feature routes are lazy-loaded. Pages own the UI, typed Reactive Forms handle input, feature API services handle HTTP, and Signals represent UI state. Exam attempt services are scoped to the page so their timer, recovery and submission state has the correct lifetime. Models and validation live in `core/models/`, and dialog components in `core/dialogs/`. Feature pages and API services remain in their role folders. Two HTTP interceptors attach authentication and normalize API errors. Each page manages its loading indicators and error feedback. Common services, including notifications and theme preferences, live in `core/services/`.

## Verification

Run these commands from the repository root.

```bash
npm run build
npx ngc -p tsconfig.app.json --noEmit
node --test backend/test/manual-submission.test.js
```

The manual submission regression tests use an isolated database. The app was also exercised through browser and API workflows for admin user/class management, teacher publishing and manual review, student refresh recovery, timer expiry, submission retry and results. See [verification results and scenarios](EXAM_MANUAL_VERIFICATION.md).

## Submission material

- [10-minute demo walkthrough](DEMO.md)
- [Three technical challenges and solutions](CHALLENGES.md)
- [Complete project walkthrough](PROJECT_WALKTHROUGH.md)
- [Technical decisions](DECISIONS.md)
- [Frontend coding conventions](.github/copilot-instructions.md)

For production hosting, the generated Angular site requires an API endpoint or a reverse proxy for `/api`. The local mock API is intended for development and demonstration.
