import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';

import type {
  AttemptSubmitDialogData,
  AttemptSubmitDialogResult,
} from '../../models/attempt-dialogs.model';

@Component({
  selector: 'app-attempt-submit-dialog',
  imports: [MatButtonModule, MatDialogModule],
  templateUrl: './attempt-submit-dialog.html',
  styleUrl: './attempt-submit-dialog.scss',
})
export class AttemptSubmitDialog {
  private readonly dialogRef =
    inject<MatDialogRef<AttemptSubmitDialog, AttemptSubmitDialogResult>>(MatDialogRef);
  protected readonly data = inject<AttemptSubmitDialogData>(MAT_DIALOG_DATA);

  protected cancel(): void {
    this.dialogRef.close('cancel');
  }

  protected submit(): void {
    this.dialogRef.close('submit');
  }
}
