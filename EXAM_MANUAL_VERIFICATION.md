# QuizArena verification and manual scenarios

Run the backend in calm mode and use an account assigned to the selected exam. Prefer a disposable
copy of the demo database for repeatable tests. The results below summarize isolated browser/API
checks and regression tests. The unchecked items are a reusable manual checklist, including cases
that still need individual verification.

## Results

| Area | Result | Notes |
| --- | --- | --- |
| Strict TypeScript and Angular templates | Passed | Angular compiler completed with no diagnostics. |
| Angular production build | Passed | Initial bundle 573.02 KB, above the configured 500 KB warning budget. |
| Manual submission regression tests | Passed | Two tests cover legacy-history migration and timer expiry/manual-only submission. |
| API and database workflow checks | Passed | 69 asserted HTTP responses across roles and 16 concurrent requests with simulated random failures. |
| Admin browser workflow | Passed | Users, duplicate email, edit, deactivate/reactivate, classes, teacher assignment, student add/remove and search. |
| Student browser workflow | Passed | Selection, text input, review marker, IndexedDB, refresh, timer expiry, submission retry and results. |
| Teacher browser workflow | Passed | Question validation and creation, unsaved changes, exam publishing, result statistics and manual marking. |
| Session and permissions | Passed | Expired session, invalid role access and deactivated accounts. |
| HTTP interceptor checks | Passed | Token attachment for protected API calls, public/external request exclusion, absolute and relative API addresses, error normalization, authentication rejection and stale-response protection. |
| Actual device and cross-browser tests | Not Tested | Headless Edge was used at desktop and narrow viewport widths. |
| Prolonged offline, storage exhaustion and long-running heap profiling | Not Tested | Additional browser testing required. |
| Lint | Not Tested | No lint script or configuration. |

## Start, resume and questions

- [ ] Start an available exam; confirm only one attempt is created.
- [ ] Refresh and resume the same attempt; verify the server deadline does not reset.
- [ ] Render and answer single-choice, multiple-choice, true/false (both values), and short-text
  questions. Confirm text is preserved exactly.
- [ ] Navigate Previous/Next and use the palette; verify answers and review marks persist.
- [ ] Clear answers and verify answered/unanswered/review counts.

## Local recovery

- [ ] Inspect browser storage and confirm database `quizarena` and store `attempt-recovery` are
  created with compound user/attempt keys.
- [ ] Edit each question type, clear an answer, and change review marks. Confirm recovery records
  contain pending changes and no credentials or answer-key data.
- [ ] Refresh or close/reopen with pending changes. Confirm the page checks the backend before
  restoring compatible changes.
- [ ] Change a question in another tab/device before recovery. Confirm a baseline conflict leaves
  the server answer active until the student explicitly chooses local recovery.
- [ ] Verify editing sends no automatic answer or submission requests.
- [ ] Test storage blocked, unavailable, quota, and transaction-abort conditions. Confirm the UI
  warns that local recovery is not guaranteed and manual submission remains available.
- [ ] Log out or expire the session with pending answers; sign in as the same student and resume.
  Confirm another user and another attempt cannot read the record.

## Timer, navigation and submission

- [ ] Verify deadline accuracy after refresh, backgrounding, device sleep, and a client clock
  change. Confirm editing stops at zero.
- [ ] Navigate away during an active attempt. Confirm the dialog reports that the timer does not
  pause and shows pending/failed-save information. Verify forced authentication navigation is not
  blocked.
- [ ] Refresh or close an active attempt and verify the browser-native warning where supported.
- [ ] Submit manually with answered, unanswered, and review-marked questions. Confirm counts and
  verify that pending answers are included in the request and results open after confirmation.
- [ ] Let time expire. Verify the exam remains in progress after restarting the API. Reopen it for review and submit manually.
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
| Backend contract inspection | Passed | Question, exam, publication and results contracts inspected. |
| Production build | Passed | Angular production compilation completed. |
| Teacher listing, authoring, builder and publishing | Passed | Isolated browser and API tests. |
| Student refresh and submission | Passed | Local recovery, timer lock, confirmed submission and retry. |
| Teacher and student final results | Passed | Manual marks update the score, result status and statistics. |
| Complete cross-role rehearsal | Passed | Teacher published a new two-question exam. Student answered, refreshed, and submitted manually. Teacher reviewed the text answer and both roles displayed the final 4/4 (100%) score. Database records were verified. |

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
