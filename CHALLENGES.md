# Three hardest problems

## 1. Preserving answers and the timer across refresh

Refreshing during an exam could lose the current answers or restart an incorrectly managed countdown. I used IndexedDB to persist the local answer changes and review markers by student and attempt ID. On refresh, the app retrieves the authoritative attempt from the API and restores the local data. The timer uses the original deadline. This preserves progress without adding a backend autosave flow. Browser tests verified answer and review-marker recovery, continued countdown, and recovery cleanup after submission.

## 2. Manual submission, network failures and timer expiry

An exam could be finalized automatically when its timer expired, and a failed submission could create uncertainty about whether it had reached the server. The manual submission flow now locks answer editing at expiry and keeps the Submit exam action available. The explicit confirmation sends the collected answers together. The UI blocks repeated clicks and checks attempt status after an uncertain response before allowing a manual retry. Regression tests verified manual submission at zero seconds and rejection of duplicate submissions. The mock backend's manual-submission behavior is required by this flow.

## 3. Keeping grading and results consistent for both roles

Short-text answers may be correct even when they differ from the exact accepted wording. The grading logic automatically marks the objective questions and matching text answers, and sends other non-empty text responses to pending review. The teacher can award marks between zero and the question maximum. Saving recalculates the attempt score, percentage and pass/fail status. The teacher refreshes overall statistics from the API, and the student can refresh their result. API and browser tests verified the pending-to-final transition, invalid marks, retry and duplicate-click handling.
