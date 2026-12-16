# QuizArena mock API

A ready-made REST API for the QuizArena Angular capstone. It runs on your own machine and keeps its data in a JSON file. It behaves like a real server: responses take time, some requests fail, sessions expire, the exam clock runs on the server, and the business rules are enforced by the server too.

You only build the Angular front-end. Nothing in this folder needs to change.

**Contents**

1. [Run it](#1-run-it)
2. [Demo accounts and data](#2-demo-accounts-and-data)
3. [How the API works](#3-how-the-api-works)
4. [Endpoints](#4-endpoints)
5. [Business rules](#5-business-rules)
6. [Response examples](#6-response-examples)
7. [Testing with Postman](#7-testing-with-postman)

---

## 1. Run it

You need **Node.js 20 or newer**.

```bash
npm install
npm start
```

The API is now at **http://localhost:3001/api**. The first start creates demo data in `data/db.json`.

| Command | What it does |
| --- | --- |
| `npm start` | Normal mode: every request waits 300-1500 ms and about 1 in 15 requests fail |
| `npm run start:calm` | No delays and no random failures |
| `npm run start:short-session` | Sessions expire after 2 minutes, to test what happens when a session ends during an exam |
| `npm run reset` | Replaces all data with fresh demo data. Stop the server first, then start it again |

Settings can be combined after `--`, for example `npm start -- --port=3006 --token-ttl=5`.

| Option | Default | Meaning |
| --- | --- | --- |
| `--port` | `3001` | Port to listen on |
| `--chaos=off` | on | Turns off delays and random failures |
| `--min-delay`, `--max-delay` | `300`, `1500` | Delay range in milliseconds |
| `--fail-rate` | `0.0667` | Share of requests that fail, from 0 to 1 |
| `--token-ttl` | `60` | Session length in minutes (minimum 0.1) |

The same settings work as environment variables: `PORT`, `CHAOS`, `MIN_DELAY_MS`, `MAX_DELAY_MS`, `FAIL_RATE`, `TOKEN_TTL_MINUTES`.

Exam dates in the demo data (open, upcoming, closed) are calculated when the data is created. Run `npm run reset` before a demo so they are current.

**Where the data lives.** There is no database to install. All data is kept in `data/db.json`. The server reads the file when it starts and writes it back after every change, so data survives restarts. Each copy of this folder has its own data.

---

## 2. Demo accounts and data

The password for every demo account is **`Password@123`**. There is no sign-up page: the admin creates teacher and student accounts.

| Email | Role | What is interesting about it |
| --- | --- | --- |
| `admin@quizarena.test` | admin | Manages users and classes |
| `meera@quizarena.test` | teacher | Teaches Class 10-A and 10-B. Owns exams 1, 2, 4 and 7 |
| `arjun@quizarena.test` | teacher | Teaches Class 10-A and 11-Science. Owns exams 3, 5 and 6 |
| `kavita@quizarena.test` | teacher | Teaches Class 10-B and 11-Science. Owns exam 8 |
| `rohan@quizarena.test` | student | Class 10-A. Has finished exam 1, missed exam 5, and can take exams 2 and 3 |
| `aisha@quizarena.test` | student | Class 10-A. Has already submitted exam 2 |
| `kabir@quizarena.test` | student | Class 10-A. Was taking exam 2 when the data was created; the server submits it when time runs out |
| `mira@quizarena.test` | student | Not in any class, so she sees no exams |
| `ayaan@quizarena.test` | student | Deactivated: cannot log in |

Every other student can log in with their first name, for example `tara@quizarena.test`.

**Classes:** Class 10-A, Class 10-B and Class 11-Science, with 8 students each.

**Question bank:** 73 questions in Mathematics, Science, Computer Science and English, using all four question types. One question is archived.

**Exams:**

| Id | Title | Classes | State after a reset |
| --- | --- | --- | --- |
| 1 | Science Unit Test 1 | 10-A, 10-B | Closed. 14 attempts, 3 with typed answers waiting for review, 2 students missed it |
| 2 | Mathematics Weekly Quiz | 10-A | Open for 6 more days. Questions and options are shuffled per student |
| 3 | Quick Check: Web Basics (5 minutes) | 10-A, 11-Science | Open. A 5-minute timer and negative marking, handy for testing the timer and automatic submission |
| 4 | English Grammar Test | 10-A, 10-B | Opens in 2 days |
| 5 | Computer Science Mid-term | 10-A | Closed. Rohan missed it |
| 6 | Databases Practice Test | 11-Science | Draft with missing fields, so publishing it fails |
| 7 | Chemistry Quiz | 10-A | Draft that is complete and ready to publish |
| 8 | English Vocabulary Quiz | 10-B, 11-Science | Closed |

---

## 3. How the API works

### Base URL

`http://localhost:3001/api`. Requests from any origin are allowed (CORS is open).

If you prefer to call the API through the Angular dev server, add `proxy.conf.json` to the Angular project and start it with `ng serve --proxy-config proxy.conf.json`:

```json
{ "/api": { "target": "http://localhost:3001", "secure": false } }
```

### Logging in

`POST /auth/login` returns:

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "tokenType": "Bearer",
  "expiresAt": "2026-12-15T16:13:59.000Z",
  "user": { "id": 5, "name": "Rohan Sharma", "email": "rohan@quizarena.test", "role": "student", "active": true, "classId": 1, "className": "Class 10-A", "createdAt": "2026-07-02T03:30:00.000Z" }
}
```

Send the token on every later request in the header `Authorization: Bearer <accessToken>`.

- The token is a JWT and lasts 60 minutes by default. When it has expired, every endpoint that receives it answers `401` with the code `TOKEN_EXPIRED`.
- When an admin deactivates an account, its sessions stop working at once: `401 ACCOUNT_DEACTIVATED`.
- Login ignores the Authorization header, so an old token never blocks logging in again.

### Dates

- Date-times are ISO 8601 in UTC, for example `"2026-12-16T05:30:00.000Z"`. When you send one, include a time zone (`toISOString()` output is fine) or send local time without one.
- Responses about attempts and student exams include `serverTime`. The server's clock decides when an exam opens, closes and runs out of time.

### Lists

Endpoints that return many records use pages:

```json
{ "data": [ ... ], "meta": { "page": 1, "limit": 10, "total": 72, "totalPages": 8 } }
```

| Query parameter | Meaning |
| --- | --- |
| `page` | Page number, from 1 |
| `limit` | Records per page (each endpoint lists its default and maximum) |
| `sort` | Field to sort by (each endpoint lists the allowed fields) |
| `order` | `asc` or `desc` |

Filters that accept several values take them repeated or comma-separated: `difficulty=easy&difficulty=hard` or `difficulty=easy,hard`. A value outside a fixed list, an unknown sort field or an invalid number returns `400 INVALID_QUERY`.

### Errors

Every error has the same shape:

```json
{
  "status": 400,
  "code": "EXAM_NOT_READY",
  "message": "The exam cannot be published yet. Fix the listed fields.",
  "fieldErrors": {
    "opensAt": "Opening time is required.",
    "questions": "Add at least one question."
  }
}
```

`fieldErrors` appears when specific fields are wrong. Nested fields use paths such as `options[1].text` or `answers.12.optionIds`. `details` appears when there is more to know.

| Status | Code | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | One or more fields are invalid (see `fieldErrors`) |
| 400 | `EXAM_NOT_READY` | An exam is missing something it needs before publishing (see `fieldErrors`) |
| 400 | `INVALID_QUERY` | A query parameter has an invalid value |
| 400 | `INVALID_JSON` | The request body is not valid JSON |
| 401 | `UNAUTHENTICATED` | No token was sent to an endpoint that needs one |
| 401 | `TOKEN_EXPIRED` | The session has expired |
| 401 | `INVALID_TOKEN` | The token is malformed or was not issued by this server |
| 401 | `ACCOUNT_DEACTIVATED` | The account was deactivated during the session |
| 401 | `INVALID_CREDENTIALS` | Wrong email or password |
| 403 | `ACCOUNT_DEACTIVATED` | Login to a deactivated account |
| 403 | `FORBIDDEN` | Wrong role, or the record belongs to someone else |
| 404 | `NOT_FOUND` | The record does not exist |
| 404 | `ROUTE_NOT_FOUND` | No endpoint matches the method and path |
| 409 | see [section 5](#5-business-rules) | A business rule blocked the action |
| 500 | `SERVER_ERROR` | A simulated random failure. Nothing was changed, so it is safe to try again |

### Slow and failing requests

In normal mode, every request under `/api` waits 300-1500 ms, and about 1 in 15 fail with `500 SERVER_ERROR` before anything is saved. `GET /api/health` is never delayed.

To test a specific failure, send the header `X-Simulate-Error` with a status code, for example `X-Simulate-Error: 503`. That one request fails with that status and the code `SIMULATED_ERROR`. To test "network down", stop the server.

---

## 4. Endpoints

All paths start with `/api`.

### Auth

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| POST | `/auth/login` | anyone | `{ email, password }` |
| GET | `/auth/me` | logged in | The current user, with class name for students |

### Users (admin)

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/users` | admin | `q` (name or email), `role`, `active=true\|false`, `classId` (a class id, or `none` for students without a class), `sort=name\|email\|role\|createdAt`. Default limit 10, maximum 100 |
| GET | `/users/:id` | admin | One user |
| POST | `/users` | admin | `{ name, email, password, role: "teacher" \| "student", classId }`. `classId` is optional and only for students. Returns `201` |
| PATCH | `/users/:id` | admin | `{ name, email }`. The role cannot change, and classes are changed through the class endpoints |
| POST | `/users/:id/deactivate` | admin | The user can no longer log in |
| POST | `/users/:id/reactivate` | admin | Undo a deactivation |

Passwords need at least 8 characters, with at least one letter and one number. Emails are not case-sensitive.

### Classes

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/classes` | admin, teacher | Admins see all classes, teachers see the classes they teach. `q`, `sort=name\|createdAt`. Default limit 50 |
| GET | `/classes/:id` | admin, the class's teachers | Class with its students |
| POST | `/classes` | admin | `{ name, teacherIds }`. Returns `201` |
| PATCH | `/classes/:id` | admin | `{ name, teacherIds }`, either or both |
| DELETE | `/classes/:id` | admin | Returns `204` |
| POST | `/classes/:id/students` | admin | `{ studentId }`. Adding a student who is already in this class changes nothing |
| DELETE | `/classes/:id/students/:studentId` | admin | Remove a student from the class |

### Question bank (teacher)

All teachers share one question bank.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/subjects` | admin, teacher | `[{ id, name, topics }]` |
| GET | `/questions` | teacher | `q` (text), `subjectId`, `topic`, `difficulty`, `type`, `status=active` (default), `archived` or `all`, `sort=createdAt` (default, newest first), `updatedAt`, `difficulty`, `marks`, `topic`. Default limit 10, maximum 100 |
| GET | `/questions/:id` | teacher | One question, with `usage` (how many draft and published exams use it) |
| POST | `/questions` | teacher | Create a question. Bodies below. Returns `201` |
| PUT | `/questions/:id` | teacher | Replace the whole question (same body as creating) |
| POST | `/questions/:id/archive` | teacher | Archived questions stay in old exams but cannot be added to new ones |
| POST | `/questions/:id/unarchive` | teacher | |
| DELETE | `/questions/:id` | teacher | Returns `{ "deleted": true, "removedFromDraftExams": [...] }` |
| GET | `/questions/random` | teacher | `subjectId` and `count` (1-50) are required. Optional: `topic`, `difficulty`, `exclude` (question ids). Returns the picked questions |

Question bodies. `subjectId` comes from `/subjects`, and `topic` must be one of that subject's topics. `difficulty` is `easy`, `medium` or `hard`. `marks` is 1-10.

```json
{
  "subjectId": 3, "topic": "Web Development", "difficulty": "easy", "marks": 1,
  "type": "single",
  "text": "Which HTML tag creates a link?",
  "options": [ { "text": "<a>", "isCorrect": true }, { "text": "<link>" }, { "text": "<href>" } ]
}
```

- `single`: 2-6 options, exactly one with `"isCorrect": true`.
- `multiple`: 2-6 options, at least one correct.
- `truefalse`: no options; send `"correctAnswer": true` or `false`.
- `text`: no options; send `"acceptedAnswers": ["cold"]` (1-10 answers) and `"caseSensitive": false`.

The server gives each option an id (`o1`, `o2`...). When you edit a question, send the options back with their `id` to keep them; options without an id are new. This lets options be reordered without losing track of which is which.

### Exams (teacher)

Teachers see and change only the exams they created.

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/exams` | teacher | `status=draft\|published\|all` (default all), `state=draft\|upcoming\|open\|closed`, `classId`, `q`, `sort=createdAt` (default, newest first), `updatedAt`, `opensAt`, `closesAt`, `title`. Default limit 10, maximum 100 |
| GET | `/exams/:id` | teacher | The exam with its questions and total marks |
| POST | `/exams` | teacher | Creates a draft. Only `title` is required. Returns `201` |
| PUT | `/exams/:id` | teacher | Saves the whole exam form. For drafts, fields you leave out are cleared, so send every field |
| DELETE | `/exams/:id` | teacher | Drafts only. Returns `204` |
| POST | `/exams/:id/publish` | teacher | Checks the exam and makes it visible to its classes |
| GET | `/exams/:id/attempts` | teacher | One row per student of the assigned classes, including students who have not started. Parameters below |
| GET | `/exams/:id/stats` | teacher | Counts, pass rate, average, highest and lowest scores, most-missed questions and performance per topic. Published exams only |

Exam body:

```json
{
  "title": "Physics Quick Test",
  "instructions": "Answer all questions.",
  "durationMinutes": 15,
  "passPercentage": 50,
  "opensAt": "2026-12-16T04:30:00.000Z",
  "closesAt": "2026-12-18T12:30:00.000Z",
  "classIds": [1, 2],
  "questions": [ { "questionId": 23, "marks": 1 }, { "questionId": 24, "marks": 2 } ],
  "settings": {
    "shuffleQuestions": true,
    "shuffleOptions": true,
    "negativeMarking": { "enabled": true, "deduction": 0.5 }
  }
}
```

- `durationMinutes`: 1-300. `passPercentage`: 0-100. Marks per question: 1-20 (the question's own marks if left out). `deduction`: 0.25-10.
- The total marks of an exam is the sum of its question marks.

`GET /exams/:id/attempts` parameters:

| Parameter | Meaning |
| --- | --- |
| `status` | `not-started`, `in-progress`, `submitted`, `auto-submitted` |
| `resultStatus` | `final` or `pending-review` |
| `passed` | `true` or `false` |
| `classId` | Only students of one class |
| `q` | Part of the student's name or email |
| `sort` | `name` (default), `score`, `percentage`, `submittedAt`, `timeTaken`, `status` |
| `page`, `limit` | Default 1 and 50. Maximum limit 200 |

### Taking an exam (student)

| Method | Path | Who | Notes |
| --- | --- | --- | --- |
| GET | `/me/exams` | student | `{ serverTime, data }`: the published exams of the student's class, sorted by opening time. Each has `state` (`upcoming`, `open`, `closed`) and `attempt` (`null` if not started) |
| GET | `/me/exams/:id` | student | One exam with its instructions, before starting |
| POST | `/exams/:id/start` | student | Starts the exam: `201` with a new attempt. If the student already started it and time is not up, `200` with the same attempt |
| GET | `/attempts/:id` | the student | The attempt: time left, questions (without correct answers) and saved answers |
| PATCH | `/attempts/:id/answers` | the student | Save one or more answers. Format below |
| POST | `/attempts/:id/events` | the student | `{ "type": "focus-lost" }`: count one time the exam tab lost focus |
| POST | `/attempts/:id/submit` | the student | Submit the exam |
| GET | `/attempts/:id/result` | the student, or the exam's teacher | Available after submission |
| GET | `/me/attempts` | student | Finished attempts with scores. `sort=submittedAt` (default, newest first) or `percentage`. Default limit 20 |
| PATCH | `/attempts/:id/answers/:questionId/marks` | the exam's teacher | `{ "marksAwarded": 2 }`, from 0 to the question's marks. Used for typed answers that need review, or to change any mark |

Saving answers (these question ids belong to exam 2):

```json
{
  "answers": {
    "1": { "optionIds": ["o3"] },
    "3": { "text": "12" },
    "7": { "optionIds": ["o2"], "markedForReview": true },
    "10": null
  }
}
```

- The keys are question ids of the exam.
- `single`: `{ "optionIds": ["o3"] }` with one id. `multiple`: `{ "optionIds": ["o1", "o4"] }` with any number of ids. `truefalse`: `{ "value": true }`. `text`: `{ "text": "12" }`, up to 500 characters.
- `markedForReview` can be sent with any answer, or alone; the rest of the saved answer stays.
- `null` clears the answer to that question.
- The response has every saved answer, `savedAt` and `remainingSeconds`.

---

## 5. Business rules

The server enforces these rules even if the app forgets to.

**Accounts and classes**

- Only admins create accounts. Emails are unique: `409 EMAIL_TAKEN`.
- Deactivated users cannot log in, and their open sessions stop working. Admin accounts cannot be deactivated: `409 CANNOT_DEACTIVATE_ADMIN`.
- A student belongs to one class at a time. Adding a student who is in another class: `409 STUDENT_IN_ANOTHER_CLASS`, with `details.currentClass`. Remove them from that class first.
- Class names are unique: `409 CLASS_NAME_TAKEN`. `teacherIds` must belong to teacher accounts.
- A class can be deleted only when it has no students (`409 CLASS_NOT_EMPTY`) and no exams (`409 CLASS_IN_USE`).

**Questions**

- Two options of a question cannot have the same text.
- A question used in a published exam cannot be deleted: `409 QUESTION_IN_USE`. Archive it instead. Deleting a question removes it from draft exams.
- Published exams keep their own copy of their questions. Editing or archiving a question later never changes an exam that was already published.
- Archived questions cannot be added to an exam.

**Exams**

- Teachers can assign an exam only to classes they teach.
- A draft can be saved incomplete. Publishing needs: instructions, duration, pass percentage, opening and closing times, at least one class and at least one question. The closing time must be after the opening time and in the future, and the window between them must be at least as long as the duration. Otherwise `400 EXAM_NOT_READY`, with every problem in `fieldErrors`.
- After publishing, only the title, instructions and closing time can change: `409 EXAM_PUBLISHED`, with `details.lockedFields`. Published exams cannot be deleted.

**Attempts and time**

- A student can start an exam only while it is open: `409 EXAM_NOT_OPEN` (with `details.opensAt`) or `409 EXAM_CLOSED`. The exam must be assigned to their class: `403`.
- One attempt per student and exam. After submitting, starting again returns `409 ALREADY_SUBMITTED`.
- An attempt ends at its `expiresAt`: the start time plus the duration, or the exam's closing time if that comes first. The server's clock decides, and `serverTime` is included so the app can allow for a difference with the computer's clock.
- Answers and submissions are still accepted for 30 seconds after `expiresAt`, so a request that was already on its way is not lost.
- After that, the server submits the attempt itself with the answers saved so far, and its status becomes `auto-submitted`. Saving then returns `409 ATTEMPT_EXPIRED`. The server does this every 10 seconds even if the student never comes back.
- A submitted attempt cannot be changed: `409 ATTEMPT_SUBMITTED`. Submitting twice returns `409 ALREADY_SUBMITTED`.
- When shuffling is on, each student gets their own order of questions and options. The order stays the same after a reload.
- Students never receive correct answers before they submit. The result shows them afterwards.

**Marking**

- `single` and `truefalse`: full marks when correct.
- `multiple`: full marks only when the chosen options are exactly the correct ones. There are no partial marks.
- `text`: the answer is trimmed, repeated spaces are reduced to one, and it is compared with the accepted answers, ignoring capital letters unless the question is case-sensitive. If nothing matches, the answer gets 0 marks and the outcome `pending-review` until a teacher marks it.
- Negative marking takes the deduction off each wrong `single`, `multiple` or `truefalse` answer. Unanswered questions and typed answers never lose marks. The total never goes below 0.
- `percentage` is the score divided by the total marks, times 100, rounded to 2 decimals. `passed` is true when the percentage is at least the pass percentage.
- `resultStatus` is `pending-review` while any typed answer waits for a teacher, then `final`. Marks a teacher gives are kept, and the total is recalculated at once.
- Students see `classAveragePercentage` (the average of all finished attempts of the exam). Only teachers see `focusLossCount`.

---

## 6. Response examples

A student's exam list (`GET /me/exams`), with one exam shown:

```json
{
  "serverTime": "2026-12-15T15:13:59.617Z",
  "data": [
    {
      "id": 2,
      "title": "Mathematics Weekly Quiz",
      "instructions": "Answer every question. Each question shows its marks...",
      "durationMinutes": 20,
      "passPercentage": 50,
      "totalMarks": 15,
      "questionCount": 10,
      "opensAt": "2026-12-14T02:30:00.000Z",
      "closesAt": "2026-12-21T14:30:00.000Z",
      "state": "open",
      "negativeMarking": { "enabled": false, "deduction": 0 },
      "attempt": null
    }
  ]
}
```

An attempt in progress (`POST /exams/2/start` or `GET /attempts/38`), with two of its questions shown:

```json
{
  "id": 38,
  "examId": 2,
  "status": "in-progress",
  "startedAt": "2026-12-15T15:13:59.629Z",
  "expiresAt": "2026-12-15T15:33:59.629Z",
  "submittedAt": null,
  "serverTime": "2026-12-15T15:13:59.632Z",
  "remainingSeconds": 1200,
  "exam": {
    "id": 2,
    "title": "Mathematics Weekly Quiz",
    "instructions": "Answer every question...",
    "durationMinutes": 20,
    "passPercentage": 50,
    "totalMarks": 15,
    "questionCount": 10,
    "negativeMarking": { "enabled": false, "deduction": 0 }
  },
  "lastSavedAt": null,
  "questions": [
    {
      "id": 20,
      "number": 1,
      "type": "single",
      "text": "A fair die is rolled once. What is the probability of getting a number greater than 4?",
      "marks": 2,
      "options": [
        { "id": "o2", "text": "2/3" },
        { "id": "o4", "text": "1/2" },
        { "id": "o1", "text": "1/6" },
        { "id": "o3", "text": "1/3" }
      ]
    },
    { "id": 3, "number": 2, "type": "text", "text": "What is 144 ÷ 12? Write only the number.", "marks": 1 }
  ],
  "answers": {}
}
```

After saving answers (`PATCH /attempts/38/answers`):

```json
{
  "savedAt": "2026-12-15T15:14:30.120Z",
  "serverTime": "2026-12-15T15:14:30.120Z",
  "remainingSeconds": 1170,
  "answers": {
    "3": { "text": "12", "savedAt": "2026-12-15T15:14:30.120Z" },
    "20": { "optionIds": ["o2"], "markedForReview": true, "savedAt": "2026-12-15T15:14:30.120Z" }
  }
}
```

One question in a result (`GET /attempts/38/result`):

```json
{
  "questionId": 20,
  "number": 1,
  "type": "single",
  "text": "A fair die is rolled once. What is the probability of getting a number greater than 4?",
  "subject": "Mathematics",
  "topic": "Probability",
  "difficulty": "medium",
  "marks": 2,
  "options": [
    { "id": "o2", "text": "2/3", "isCorrect": false },
    { "id": "o4", "text": "1/2", "isCorrect": false },
    { "id": "o1", "text": "1/6", "isCorrect": false },
    { "id": "o3", "text": "1/3", "isCorrect": true }
  ],
  "yourAnswer": { "optionIds": ["o2"] },
  "correctAnswer": { "optionIds": ["o3"] },
  "outcome": "wrong",
  "marksAwarded": 0
}
```

`outcome` is `correct`, `wrong`, `unanswered`, `pending-review` or `manually-marked`. The result also has `score`, `totalMarks`, `percentage`, `passed`, `resultStatus`, `timeTakenSeconds` and `classAveragePercentage`.

One row of the teacher's student list (`GET /exams/1/attempts`):

```json
{
  "student": { "id": 6, "name": "Aisha Khan", "email": "aisha@quizarena.test", "active": true, "classId": 1, "className": "Class 10-A" },
  "attemptId": 2,
  "status": "submitted",
  "startedAt": "2026-12-10T06:14:40.763Z",
  "submittedAt": "2026-12-10T06:34:43.730Z",
  "timeTakenSeconds": 1203,
  "score": 12,
  "totalMarks": 14,
  "percentage": 85.71,
  "passed": true,
  "resultStatus": "final",
  "pendingReviewCount": 0,
  "focusLossCount": 0
}
```

Exam statistics (`GET /exams/1/stats`), with one of the most-missed questions shown:

```json
{
  "examId": 1,
  "totalMarks": 14,
  "passPercentage": 40,
  "assignedStudents": 16,
  "notStarted": 2,
  "inProgress": 0,
  "submitted": 14,
  "pendingReview": 3,
  "passedCount": 12,
  "failedCount": 2,
  "passRate": 85.71,
  "averagePercentage": 58.16,
  "highestPercentage": 85.71,
  "lowestPercentage": 21.43,
  "averageScore": 8.14,
  "highestScore": 12,
  "lowestScore": 3,
  "mostMissedQuestions": [
    { "questionId": 23, "text": "What is the SI unit of force?", "topic": "Physics", "attempted": 13, "wrong": 8, "unanswered": 1, "wrongPercentage": 57.14 }
  ],
  "topicPerformance": [
    { "topic": "Physics", "percentage": 51.19 },
    { "topic": "Chemistry", "percentage": 58.57 },
    { "topic": "Biology", "percentage": 71.43 }
  ]
}
```

---

## 7. Testing with Postman

1. In Postman, choose **Import** and select `postman/QuizArena.postman_collection.json`.
2. Open the folder **1. Start here** and send the login requests. They save the tokens that the other folders use.
3. Send any request.

Every request has a check in its Tests tab. To run the whole collection with **Run collection** and see every check pass, stop the server, run `npm run reset`, start it with `npm run start:calm`, then run the collection. The student folder starts and submits exam 2 as Rohan, so reset again before running it a second time.

Ideas for testing the app:

- **Timer and automatic submission:** log in as Rohan and start exam 3, which lasts 5 minutes. Refresh the page or close the tab during it, then wait until the time runs out.
- **Session ending during an exam:** start the server with `npm run start:short-session` and take an exam for longer than 2 minutes.
- **Teacher and student at once:** log in as Meera in one browser window and as a student in a private window.
