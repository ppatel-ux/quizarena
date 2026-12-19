# QuizArena ? 10-minute live demo

## Before the presentation

- Start the backend using `npm run start:calm` from the `backend` folder and the frontend using `npm start` from the root.
- Open the app in two separate browser profiles. Sign in as Meera (teacher) and Rohan (student). Both accounts use `Password@123`.
- Check that Rohan belongs to Class 10-A and Meera teaches that class.
- Prepare a title that is unique, such as **Demo ? Science Quiz** with today's time appended if necessary.
- Use a duration of five minutes, an opening time of one minute ago, and a closing time at least one hour ahead. Keep question and option shuffling and negative marking off for predictable scoring.
- In the teacher question bank, choose a subject and topic that support the following two sample questions. Prepare them in advance if time is tight.

| Question | Type | Configuration |
| --- | --- | --- |
| What is 2 + 2? | Single choice | Options 3, 4, 5. Correct answer 4. Two marks. |
| What is the unit of electrical resistance? | Short text | Accepted answer `ohm`, case-insensitive. Three marks. |

The expected demonstration score is **2/5 (40%)** before review and **5/5 (100%)** after review. Use a 50% pass mark.

## Presentation timeline

| Time | Action and talking points |
| --- | --- |
| 0:00?0:45 | Introduce QuizArena and the three roles. Show the teacher navigation. Mention that the Angular app uses an Express API and the role-based route structure. |
| 0:45?2:15 | Open Question bank. Show the single-choice question and short-text question, marks, correct/accepted answers and validation. Create one question if starting with an empty bank. |
| 2:15?4:00 | Open Exams ? Create exam. Enter title, instructions, five-minute duration, 50% pass mark, opening/closing dates and Class 10-A. Add the two questions and set their marks to 2 and 3. Save as draft, then publish and confirm. Show its Published/Open state. |
| 4:00?4:40 | Switch to Rohan. Refresh the Assigned Exams page. Locate the newly published exam and start it through the confirmation dialog. |
| 4:40?5:50 | Select 4 for the single-choice answer. Mark one question for review, then enter `The unit is ohm` for the text response. Explain the green answered and red review states. |
| 5:50?6:50 | Wait briefly for local recovery storage to finish, then refresh the browser page. Show the same attempt with both answers and review flag preserved. Point out that the timer continued, and show that navigation works. Explain the answers are saved in IndexedDB and the server receives them on confirmed submission. |
| 6:50?7:35 | Click Submit exam. Show the confirmation, cancel once if time permits, then confirm. Show 2/5 (40%), provisional failure and the pending short-text response on Student Results. |
| 7:35?8:45 | Switch to Meera. Open the same exam's Results page and find Rohan. Show Pending review, current score and statistics. Open Review answers, compare the student's response to the accepted answer and award three marks. Save. |
| 8:45?9:25 | Show Rohan's final 5/5, 100% and Passed in the teacher results. Switch back to Rohan and click Refresh result. Show the final result and question-wise marks, then open Exam history. |
| 9:25?10:00 | Summarize the technical challenges, including refresh recovery, manual-only submission, and consistent marking. Show the GitHub README and point out the verification checklist and known limitations. |

## Edge-case backup

If you finish early, demonstrate an expired attempt with a one-minute exam or show a simulated API error using the backend's normal chaos mode. When time reaches zero, all answer edits should be disabled and Submit exam should remain available.

If the planned exam is no longer available, confirm the configured opening and closing times and Class 10-A assignment. Create a new draft with a fresh title and schedule. If an existing attempt has already been submitted, use another newly published exam for a repeat demonstration.

## Completion checklist

- [ ] The teacher published an exam visible to the correct student.
- [ ] The student answered at least two questions and refreshed mid-exam.
- [ ] The selected answer, written answer, review flag and running timer survived the refresh.
- [ ] The student confirmed submission manually and saw a provisional result.
- [ ] The teacher reviewed the unmatched answer and updated the score.
- [ ] Both roles displayed the same final score.
- [ ] The GitHub README and challenges note were shown.

For this demonstration, a browser refresh is the central recovery test. Keep the two roles in different browser profiles so signing in as one role does not replace the other's local session.
