import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import type { ClassSummary } from '../models/class.model';

@Component({
  selector: 'app-teacher-classes-dialog',
  imports: [MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>Assigned classes</h2>
    <mat-dialog-content>
      <ul class="class-list" tabindex="0" aria-label="Assigned classes">
        @for (group of classes; track group.id) {
          <li>{{ group.name }}</li>
        }
      </ul>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close type="button">Close</button>
    </mat-dialog-actions>
  `,
  styles: `
    .class-list {
      max-height: min(40vh, 300px);
      overflow-y: auto;
      margin: 0;
      padding: 0;
      list-style: none;
      border: 1px solid var(--qa-color-border);
      border-radius: var(--qa-radius-md);
    }
    li {
      padding: 12px 14px;
      overflow-wrap: anywhere;
    }
    li + li {
      border-top: 1px solid var(--qa-color-border);
    }
  `,
})
export class TeacherClassesDialog {
  readonly classes = inject<readonly ClassSummary[]>(MAT_DIALOG_DATA);
}
