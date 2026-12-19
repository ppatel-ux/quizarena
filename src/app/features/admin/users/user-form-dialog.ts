import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { finalize } from 'rxjs';
import { AuthUser, UserRole } from '../../../core/auth/models/auth.models';
import { ApiError } from '../../../core/models/api-error.model';
import { UsersApiService } from './users-api.service';

@Component({
  selector: 'app-user-form-dialog',
  imports: [ReactiveFormsModule, MatButtonModule, MatDialogModule, MatInputModule, MatSelectModule],
  templateUrl: './user-form-dialog.html',
  styles: `
    mat-form-field {
      width: 100%;
      margin-top: 10px;
    }
    [role='alert'] {
      color: var(--qa-color-error);
    }
    fieldset {
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }
  `,
})
export class UserFormDialog {
  private readonly api = inject(UsersApiService);
  private readonly ref = inject(MatDialogRef<UserFormDialog, boolean>);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder).nonNullable;
  readonly user = inject<AuthUser | null>(MAT_DIALOG_DATA);
  readonly saving = signal(false);
  readonly error = signal('');
  readonly classes = signal<{ id: number; name: string }[]>([]);
  readonly classError = signal(false);
  readonly loadingClasses = signal(false);

  readonly form = this.fb.group({
    name: [
      this.user?.name ?? '',
      [Validators.required, Validators.minLength(2), Validators.maxLength(60)],
    ],
    email: [
      this.user?.email ?? '',
      [
        Validators.required,
        Validators.email,
        Validators.pattern(/@.+\./),
        Validators.maxLength(100),
      ],
    ],
    role: this.fb.control<UserRole.Student | UserRole.Teacher>(UserRole.Student),
    classId: this.fb.control<number | null>(null),
    password: [
      '',
      this.user
        ? []
        : [
            Validators.required,
            Validators.minLength(8),
            Validators.pattern(/[a-z]/i),
            Validators.pattern(/\d/),
          ],
    ],
  });

  constructor() {
    if (!this.user) this.loadClasses();
  }

  loadClasses(page = 1) {
    this.loadingClasses.set(true);
    this.classError.set(false);
    this.api
      .classes(page)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ data, meta }) => {
          this.classes.update((items) => (page === 1 ? data : [...items, ...data]));
          if (page < meta.totalPages) this.loadClasses(page + 1);
          else this.loadingClasses.set(false);
        },
        error: () => {
          this.loadingClasses.set(false);
          this.classError.set(true);
        },
      });
  }

  save() {
    if (this.saving()) return;
    const controls = this.form.controls;
    controls.name.setValue(controls.name.value.trim());
    controls.email.setValue(controls.email.value.trim());
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const { name, email, role, password, classId } = this.form.getRawValue();
    const request = this.user
      ? this.api.update(this.user.id, { name, email })
      : this.api.create({
          name,
          email,
          role,
          password,
          classId: role === UserRole.Student ? classId : null,
        });

    this.error.set('');
    this.saving.set(true);
    this.ref.disableClose = true;
    request
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.saving.set(false);
          this.ref.disableClose = false;
        }),
      )
      .subscribe({
        next: () => this.ref.close(true),
        error: (error: ApiError) => {
          if (error.code === 'EMAIL_TAKEN') {
            controls.email.setErrors({ server: 'This email is already in use.' });
            return;
          }
          for (const [field, message] of Object.entries(error.fieldErrors ?? {})) {
            this.form.get(field)?.setErrors({ server: message });
          }
          this.error.set(error.message || 'Unable to save this user. Please try again.');
        },
      });
  }
}
