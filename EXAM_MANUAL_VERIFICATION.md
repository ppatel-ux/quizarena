# Student Exam Manual Verification

Run the backend in calm mode and use a student account assigned to the selected exam. Reset demo
data when a scenario mutates an attempt. Record each scenario as **Passed**, **Failed**, or **Not
Tested**; do not infer runtime behavior from a successful compile.

## Results

| Area | Result | Notes |
| --- | --- | --- |
| Current TypeScript/template diagnostics | Passed | No diagnostics were reported for the changed attempt feature files. |
| Angular production build | Not Tested | The build command was denied by the environment. |
| Lint | Not Tested | No lint script or lint configuration is defined in `package.json`. |
| Browser/API scenarios below | Not Tested | Require a running browser and backend. |

## Start, resume and questions

- [ ] Start an available exam; confirm only one attempt is created.
- [ ] Refresh and resume the same attempt; verify the server deadline does not reset.
- [ ] Render and answer single-choice, multiple-choice, true/false (both values), and short-text
  questions. Confirm text is preserved exactly.
- [ ] Navigate Previous/Next and use the palette; verify answers and review marks persist.
- [ ] Clear answers and verify answered/unanswered/review counts.

## Autosave and recovery

- [ ] Inspect browser storage and confirm database `quizarena` and store `attempt-recovery` are
  created with compound user/attempt keys.
- [ ] Edit each question type, clear an answer, and change review marks. Confirm recovery records
  contain pending changes and no credentials or answer-key data.
- [ ] Refresh or close/reopen with pending changes. Confirm the page checks the backend before
  restoring and resumes autosave only for compatible changes.
- [ ] Change a question in another tab/device before recovery. Confirm a baseline conflict leaves
  the server answer active until the student explicitly chooses local recovery.
- [ ] Simulate backend autosave failure, then recover connectivity. Confirm local recovery remains
  independent and is removed only after server confirmation.
- [ ] Test storage blocked, unavailable, quota, and transaction-abort conditions. Confirm the UI
  warns that local recovery is not guaranteed while backend autosave continues where possible.
- [ ] Log out or expire the session with pending answers; sign in as the same student and resume.
  Confirm another user and another attempt cannot read the record.

## Timer, navigation and submission

- [ ] Verify deadline accuracy after refresh, backgrounding, device sleep, and a client clock
  change. Confirm the 30-second backend grace is not shown as extra answering time.
- [ ] Navigate away during an active attempt. Confirm the dialog reports that the timer does not
  pause and shows pending/failed-save information. Verify forced authentication navigation is not
  blocked.
- [ ] Refresh or close an active attempt and verify the browser-native warning where supported.
- [ ] Submit manually with answered, unanswered, and review-marked questions. Confirm counts and
  pending-save warnings; successful submission should navigate to results with history replaced.
- [ ] Leave pending changes unconfirmed and submit manually. Confirm submission is stopped and
  editing is restored only while the server still reports an active attempt.
- [ ] Let the timer expire. Confirm the client does not send a submission request, editing stops
  immediately, and unconfirmed recovery data is retained. Verify server-side deadline finalization
  separately through the authoritative attempt status.
- [ ] Simulate lost submission responses, `ALREADY_SUBMITTED`, `ATTEMPT_EXPIRED`, network failure,
  and authentication expiration. Confirm the client checks `GET /attempts/:id` before retrying or
  reporting submission success.
- [ ] Open a submitted attempt by direct URL, refresh it, and use browser Back. Confirm the
  server-confirmed terminal attempt cannot be reopened and the result route replaces the attempt.

## Cleanup and accessibility

- [ ] Confirm recovery cleanup waits behind earlier IndexedDB writes and happens only after a
  server-confirmed terminal status. Expiration alone must not delete pending data.
- [ ] Confirm only one timer/submission flow runs per active attempt and component teardown removes
  timers, subscriptions, dialog listeners, and `beforeunload` listeners.
- [ ] Keyboard-operate the question controls, submission dialog, route-leave dialog, and recovery
  actions at viewport widths of 360px and above. Check light and dark themes.

## Teacher question bank, exam builder, and publishing (Tasks 25–32)

Run the backend in calm mode and sign in with a teacher account. These are manual browser/API
scenarios; implementation and source-contract inspection do not count as runtime verification.

| Area | Result | Notes |
| --- | --- | --- |
| Backend contract inspection | Passed | Question/exam listing, draft, publish, and student visibility routes and response views were inspected. |
| Last completed production build | Failed | It reported student-service and teacher compile errors before the publishing changes. |
| Build including Tasks 31–32 | Not Tested | The requested rerun was denied, so the current publishing implementation is unverified. |
| Lint | Not Tested | No lint script or lint configuration is defined in `package.json`. |
| Teacher listing, authoring, builder, and publishing runtime | Not Tested | No browser/backend flow was run for these changes. |
| Teacher publish → eligible student start/answer/submit | Not Tested | The cross-role end-to-end flow was not run. |

### Question bank and editor

- [ ] Search, filter by subject/topic/difficulty/type/status, sort, and page. Confirm requests use
  server-side values and the URL survives refresh and Back/Forward.
- [ ] Enter invalid query parameters and change a filter while on a later page. Confirm the URL is
  normalized and the page resets without client-side repagination.
- [ ] Create and edit single-choice, multiple-choice, true/false (including `false`), and short-text
  questions. Confirm validation rules and payloads include only fields for the selected type.
- [ ] Edit a choice question and confirm existing option IDs remain stable. Confirm a change to the
  bank question does not alter a published exam's frozen question.
- [ ] Delete an unused question and attempt to delete one used by a published exam. Confirm the
  latter reports the backend conflict; archive/unarchive through the status filter instead.
- [ ] Confirm archived questions cannot be newly selected while an existing draft that references
  one remains editable.
- [ ] Simulate field validation, authorization, conflict, network, and uncertain mutation
  outcomes. Confirm values remain in the form and uncertain results are reconciled before retry.
- [ ] Navigate away with dirty form values and refresh/close the browser. Confirm route confirmation
  and conditional native `beforeunload`; verify successful save and forced auth navigation bypass
  the warning.

### Exam listing and draft builder

- [ ] Filter exams by draft/published status, upcoming/open/closed state, class and search; sort and
  paginate. Confirm URL restoration and server-side paging.
- [ ] Create an incomplete draft, then create/edit a configured draft. Verify schedule ordering,
  duration, percentage, class assignments, settings, and local-time-to-UTC conversion.
- [ ] Edit a published exam. Confirm locked settings/questions/classes/duration/opening time cannot
  change while title, instructions, and closing time remain editable.
- [ ] Search/filter/page the question picker, select questions on multiple pages, and confirm the
  selection persists without duplicate IDs. Test removing, changing marks, drag reorder, and
  keyboard reorder; verify marks remain attached and total marks/count update.
- [ ] Edit a draft with selected questions and confirm order and marks restore. Test an archived
  existing selection and confirm it is retained but unavailable for new selection.
- [ ] Simulate backend validation, published restriction, network failure, and uncertain create/update
  outcomes. Confirm no duplicate mutation is issued and server state is checked before retry.
- [ ] Check question and exam tables/forms at narrow viewport widths and in light/dark themes.
  Keyboard-test filters, paginator, dialogs, question selection, and reorder controls.

### Exam publication and student visibility

- [ ] Try publishing an incomplete draft. Confirm the UI names missing instructions, duration,
  pass percentage, opening/closing times, class assignment, questions, and invalid marks/settings.
- [ ] Test invalid schedule order, a window shorter than the duration, and a closing time in the
  past. Confirm drafts can still be saved while publication is blocked.
- [ ] Publish a valid draft. Confirm the Material dialog summarizes the impact, the latest full
  draft is saved first, and only one publish mutation is sent.
- [ ] Simulate a save failure before publication. Confirm publishing is not attempted and retry
  performs the save before publishing.
- [ ] Simulate `EXAM_NOT_READY` and field errors. Confirm the saved draft remains editable and
  backend field errors are displayed.
- [ ] Simulate a publish network/5xx outcome, lost publish response, and `EXAM_ALREADY_PUBLISHED`.
  Confirm `GET /exams/:id` is used before success or retry, and retries are offered only after the
  server confirms an unchanged draft.
- [ ] Confirm a newly published exam appears as published in the refreshed teacher list and its
  question snapshot is immutable. Verify the allowed title, instructions, and closing-time edits.
- [ ] With an eligible student assigned to the exam's class, confirm the published exam appears in
  `GET /me/exams`; verify start is rejected before opening and after closing, and succeeds during
  the schedule. Answer questions and submit through the existing student flow.
- [ ] Verify keyboard use of the publish confirmation and status/retry controls, responsive layout,
  and light/dark themes.
