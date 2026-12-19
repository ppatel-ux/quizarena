# Technical Decisions

## Exam recovery storage

Exam recovery uses the browser's native IndexedDB API. The database is `quizarena`, version 1,
with an `attempt-recovery` object store and the compound key `[userId, attemptId]`.

The store keeps only schema and revision metadata, pending answer updates (including explicit
clears), pending review changes, and the server-confirmed answer baseline needed to detect
conflicts. It never stores authentication credentials, correct answers, accepted answers, or a
countdown value. A write is considered complete only after its readwrite transaction completes.
Writes and deletion are serialized; a monotonically increasing record revision and operation
ordering prevent a stale same-tab write from replacing a newer record or recreating a record
deleted by a later operation.

On restoration, the frontend first gets authoritative attempt state from the backend. A recovered
change is applied automatically only if that question's current server answer still matches its
stored confirmed baseline. If it does not, the server value remains active and the student must
explicitly choose to restore the conflicting local value. Client timestamps are diagnostic only;
they do not decide which answer is newer.

### Advantages

- Asynchronous reads and writes avoid blocking the UI during short-text entry.
- Structured records and IndexedDB transactions suit larger, typed recovery snapshots better than
  synchronous key/value storage.
- Compound keys isolate one student's attempt from other users and attempts.
- Transaction completion, schema upgrades, and version-change events have explicit lifecycle
  semantics.

### Disadvantages and limitations

- Browser storage can be disabled, cleared, evicted, or exhausted; IndexedDB is not a guaranteed
  backup and records are not encrypted.
- Database upgrades may be blocked by another open QuizArena tab. Version-change handling closes
  this tab's connection, but the student may need to close another tab and retry.
- The revision guard prevents stale writes within this application context. Separate tabs do not
  coordinate edit ownership or provide conflict-free simultaneous editing; server-baseline
  comparison detects many conflicts, but a change made concurrently after the comparison can
  still race a save.
- Browsers can terminate a page before an asynchronous write completes. Continuous persistence
  reduces this window but cannot eliminate it.

### Alternatives considered

- **localStorage:** rejected for exam answers because it is synchronous, string-only, and shares
  the authentication/theme storage namespace. Existing authentication and theme storage remain
  unchanged.
- **Backend-only autosave:** remains authoritative, but does not recover edits that were not yet
  confirmed by the server during a refresh or temporary network failure.
- **IndexedDB wrapper dependency:** not selected; the small feature-specific storage service uses
  the native API and adds no dependency.

## Exam submission and navigation

- `POST /attempts/:id/submit` is the only submission mutation. Its response is an attempt summary,
  so the frontend follows it with `GET /attempts/:id` and changes the UI only after validating the
  server's terminal state.
- A timeout or uncertain submission response is reconciled with `GET` before any safe retry.
  Submission retries are bounded. The server's 30-second grace accepts in-flight requests; it
  does not extend the student's answering deadline.
- Manual submission waits up to five seconds for autosave settlement and does not submit if pending
  changes remain unconfirmed. At timer expiration, the client locks editing and does not send a
  submission request. It checks authoritative server status and retains unconfirmed recovery data;
  the backend applies its existing deadline finalization after the in-flight request grace period.
- Angular route changes use the attempt component's `canDeactivate` contract. Browser unload
  protection uses the native `beforeunload` prompt only while an attempt is active. The prompt
  cannot show custom Angular UI, and browsers—especially mobile browsers—may omit it.
- Confirmed terminal attempts replace the attempt URL with the result route. Direct access to a
  finished attempt is checked against the backend and redirected.

## Teacher question and exam workflows

- Question and exam tables use backend pagination, filtering, and sorting. Their applied query
  state is stored in URL parameters so refresh and browser Back/Forward restore the same view.
  Backend pages are one-based; Material paginator indexes are converted at the UI boundary.
- `GET /questions` supports `q`, `subjectId`, `topic`, `difficulty`, `type`, and `status` filters.
  Sorting is limited to `createdAt`, `updatedAt`, `difficulty`, `marks`, and `topic`; the API
  defaults to active questions, `createdAt` descending, and a page size of 10 (maximum 100).
- Question create/update requests are discriminated by type. Choice questions send option IDs,
  text and correctness; true/false sends a boolean; short text sends accepted answers and
  case-sensitivity. Irrelevant type-specific fields are omitted. Existing option IDs are retained
  when editing. Editing a bank question does not change frozen copies in published exams.
- A question in a published exam cannot be deleted (`409 QUESTION_IN_USE`); archiving is the
  supported alternative. Existing drafts may retain archived questions, but archived questions
  are not offered as new selections.
- `GET /exams` supports `status` (`draft`, `published`, `all`), lifecycle `state` (`draft`,
  `upcoming`, `open`, `closed`), `classId`, and title search. Sort fields are `createdAt`,
  `updatedAt`, `opensAt`, `closesAt`, and `title`. Exam listing state follows the same URL-backed,
  server-side pagination approach as the question bank.
- Draft `POST /exams` may create an incomplete exam with only a title. Draft `PUT /exams/:id`
  replaces the draft configuration, so the builder sends the complete draft form. Published exams
  lock duration, pass percentage, opening time, classes, questions, and settings; title,
  instructions, and closing time remain editable.
- Exam times are entered as browser-local `datetime-local` values and converted to ISO UTC for API
  requests. Draft saves allow incomplete or not-yet-valid schedules; publication readiness is
  checked separately. Backend limits include duration 1–300 minutes, pass percentage 0–100, at
  most 100 questions, per-question marks 1–20, and negative-mark deduction 0.25–10.
- Question selection remains server-paginated and separate from the selected-question FormArray.
  Selected IDs and marks survive picker filtering and paging; the FormArray is reordered as a unit
  so marks remain attached to their question. Keyboard move controls provide an alternative to
  drag-and-drop.
- Teacher editor routes use the feature-neutral unsaved-changes protection service. It coordinates
  `canDeactivate`, one confirmation dialog at a time, conditional native `beforeunload`, and
  explicit bypass after successful saves or authentication redirects.
- Mutations that may have reached the server are reconciled by reading authoritative state before
  retry. A failed or uncertain mutation preserves form values and does not display a success state.
- `POST /exams/:id/publish` takes no payload and validates the already-saved draft: instructions,
  duration, pass percentage, opening and closing times, a valid exam window, at least one assigned
  class, at least one question, and questions that still exist and are active. Draft saving runs
  first with the complete current form; only after the save response matches the intended draft is
  publication attempted.
- Publication returns exam details, but the client follows it with `GET /exams/:id` and treats the
  exam as published only after that authoritative read confirms the status. `EXAM_NOT_READY` field
  errors remain visible; an uncertain publish is checked before retry. If saving a new draft has
  an uncertain create outcome, the client does not repeat the create or publish request because
  the response may contain the only exam ID.
- Backend simulated failures are injected before the route mutation. Save retries remain manual;
  publish errors still reconcile with `GET /exams/:id` before the UI offers a safe retry. No
  automatic publish retry is used.
- A confirmed publication freezes the backend question snapshots. Students see a published exam
  only when assigned to one of its classes (or when they already have an attempt); the backend
  enforces the opening and closing times when starting. Published exams allow only title,
  instructions, and closing-time edits.
