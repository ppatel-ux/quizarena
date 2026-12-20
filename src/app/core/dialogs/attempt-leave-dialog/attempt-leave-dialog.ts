import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';

import type {
  AttemptLeaveDialogData,
  AttemptLeaveDialogResult,
} from '../../models/attempt-dialogs.model';

@Component({
  selector: 'app-attempt-leave-dialog',
  imports: [MatButtonModule, MatDialogModule],
  templateUrl: './attempt-leave-dialog.html',
  styleUrl: './attempt-leave-dialog.scss',
})
export class AttemptLeaveDialog {
  private readonly dialogRef =
    inject<MatDialogRef<AttemptLeaveDialog, AttemptLeaveDialogResult>>(MatDialogRef);
  protected readonly data = inject<AttemptLeaveDialogData>(MAT_DIALOG_DATA);

  protected stay(): void {
    this.dialogRef.close('stay');
  }

  protected leave(): void {
    this.dialogRef.close('leave');
  }
}
