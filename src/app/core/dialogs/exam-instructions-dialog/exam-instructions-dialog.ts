import { DatePipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';

import type {
  ExamInstructionsDialogData,
  ExamInstructionsDialogResult,
} from '../../models/exam-instructions-dialog.model';

@Component({
  selector: 'app-exam-instructions-dialog',
  imports: [DatePipe, MatButtonModule, MatDialogModule],
  templateUrl: './exam-instructions-dialog.html',
  styleUrl: './exam-instructions-dialog.scss',
})
export class ExamInstructionsDialog {
  private readonly dialogRef =
    inject<MatDialogRef<ExamInstructionsDialog, ExamInstructionsDialogResult>>(MatDialogRef);
  private readonly data = inject<ExamInstructionsDialogData>(MAT_DIALOG_DATA);

  protected readonly exam = this.data.exam;

  protected cancel(): void {
    this.dialogRef.close('cancel');
  }

  protected confirmStart(): void {
    this.dialogRef.close('start');
  }
}
