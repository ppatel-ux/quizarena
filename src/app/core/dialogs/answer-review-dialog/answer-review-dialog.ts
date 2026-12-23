import { PageRequests } from '../../http/page-requests';
import { Component, inject, output, signal } from '@angular/core';

import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';

import { ApiError } from '../../models/api-error.model';
import { StudentExamAttemptApiService } from '../../../features/student/exam-attempt/student-exam-attempt-api.service';
import { ExamResult, ResultQuestion } from '../../models/result.model';
import { StudentAttempt } from '../../models/exam-results.model';
import { TeacherExamsApiService } from '../../../features/teacher/exams/teacher-exams-api.service';

@Component({
  selector: 'app-answer-review-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDialogModule,
    MatInputModule,
    MatProgressBarModule,
  ],
  templateUrl: './answer-review-dialog.html',
  styleUrl: './answer-review-dialog.scss',
})
export class AnswerReviewDialog {
  private readonly requests = new PageRequests();
  private readonly results = inject(StudentExamAttemptApiService);
  private readonly exams = inject(TeacherExamsApiService);
  private readonly dialog = inject(MatDialogRef<AnswerReviewDialog>);
  readonly row = inject<StudentAttempt>(MAT_DIALOG_DATA);
  readonly resultChanged = output<void>();

  readonly result = signal<ExamResult | null>(null);
  readonly loading = signal(false);
  readonly savingId = signal<number | null>(null);
  readonly error = signal('');
  readonly message = signal('');
  readonly marks: Record<number, FormControl<number | null>> = {};

  constructor() {
    this.load();
  }

  load() {
    if (!this.row.attemptId || this.loading() || this.savingId() !== null) return;
    this.loading.set(true);
    this.error.set('');
    this.message.set('');
    this.requests.run(this.results.getResult(this.row.attemptId), {
      next: (result) => {
        if (!result) return;
        const previous = this.result()?.pendingReviewCount ?? this.row.pendingReviewCount;
        this.showResult(result);
        if (previous !== result.pendingReviewCount) this.resultChanged.emit();
      },
      error: (error) =>
        this.error.set((error instanceof Error && error.message) || 'Unable to load answers.'),
      finalize: () => this.loading.set(false),
    });
  }

  private showResult(result: ExamResult) {
    if (result.attemptId !== this.row.attemptId) {
      this.error.set('The result does not match this attempt.');
      return;
    }
    // Keep unsaved marks for the other questions when one answer is graded.
    for (const question of result.questions) {
      if (question.outcome === 'pending-review') {
        this.marks[question.questionId] ??= new FormControl<number | null>(null, [
          Validators.required,
          Validators.min(0),
          Validators.max(question.marks),
        ]);
      }
    }
    this.result.set(result);
  }

  save(question: ResultQuestion) {
    const id = question.questionId;
    const control = this.marks[id];
    if (this.loading() || this.savingId() !== null || this.error() || !this.row.attemptId) return;
    if (!this.result()?.questions.includes(question) || question.outcome !== 'pending-review')
      return;
    control.markAsTouched();
    if (control.invalid || control.value === null || !Number.isFinite(control.value)) return;

    this.savingId.set(id);
    this.dialog.disableClose = true;
    this.message.set('');
    this.requests.run(this.exams.awardMarks(this.row.attemptId, id, control.value), {
      next: (result) => {
        if (!result) return;
        this.showResult(result);
        this.message.set('Marks saved for question ' + question.number + '.');
        this.resultChanged.emit();
      },
      error: (error) => {
        const fieldError =
          error instanceof ApiError ? error.fieldErrors?.['marksAwarded'] : undefined;
        if (fieldError) {
          control.setErrors({ server: fieldError });
        } else {
          // A lost response may still mean the marks were saved. Reload before retrying.
          this.error.set(
            (error instanceof Error && error.message) || 'Could not confirm the saved marks.',
          );
        }
      },
      finalize: () => {
        this.savingId.set(null);
        this.dialog.disableClose = false;
      },
    });
  }
}
