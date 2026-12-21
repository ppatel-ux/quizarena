import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { debounceTime, finalize, Subscription } from 'rxjs';
import { AuthUser, UserRole } from '../../../core/models/auth.models';
import { ApiError } from '../../../core/models/api-error.model';
import { NotificationService } from '../../../core/services/notification.service';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { ConfirmationDialogData } from '../../../core/models/confirmation-dialog.model';
import { ConfirmationDialog } from '../../../core/dialogs/confirmation-dialog';
import { UserFormDialog } from '../../../core/dialogs/user-form-dialog/user-form-dialog';
import { UsersApiService } from './users-api.service';

@Component({
  selector: 'app-users-page',
  imports: [
    DatePipe,
    TitleCasePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSortModule,
  ],
  templateUrl: './users-page.html',
  styleUrl: './users-page.scss',
})
export class UsersPage {
  private readonly api = inject(UsersApiService);
  private readonly dialog = inject(MatDialog);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private request?: Subscription;

  readonly search = new FormControl('', { nonNullable: true });
  readonly role = new FormControl('', { nonNullable: true });
  readonly roles = Object.values(UserRole);
  readonly users = signal<AuthUser[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly changingStatus = signal(false);
  readonly error = signal('');
  sort: Sort = { active: 'name', direction: 'asc' };
  pageIndex = 0;
  pageSize = 10;

  constructor() {
    this.search.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.load(0));
    this.role.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.load(0));
    this.load();
  }

  changePage(event: PageEvent) {
    this.pageSize = event.pageSize;
    this.load(event.pageIndex);
  }

  load(pageIndex = this.pageIndex) {
    // Ignore older results when filters change before a request finishes.
    this.request?.unsubscribe();
    this.pageIndex = pageIndex;
    this.loading.set(true);
    this.error.set('');
    this.request = this.api
      .list({
        q: this.search.value.trim(),
        role: this.role.value,
        sort: this.sort.active,
        order: this.sort.direction,
        page: pageIndex + 1,
        limit: this.pageSize,
      })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.loading.set(false)),
      )
      .subscribe({
        next: (response) => {
          this.users.set(response.data);
          this.total.set(response.meta.total);
        },
        error: (error: ApiError) => this.error.set(error.message || 'Unable to load users.'),
      });
  }

  openForm(user: AuthUser | null = null) {
    closeDialogOnDestroy(
      this.dialog.open<UserFormDialog, AuthUser | null, boolean>(UserFormDialog, {
        data: user, width: '460px', maxWidth: '94vw',
      }),
      this.destroyRef,
    ).afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (!saved) return;
        this.notifications.success(user ? 'User updated.' : 'User added.');
        this.load(user ? this.pageIndex : 0);
      });
  }

  confirmStatus(user: AuthUser) {
    const action = user.active ? 'Deactivate' : 'Reactivate';
    closeDialogOnDestroy(
      this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(ConfirmationDialog, {
        data: {
          title: action + ' user?',
          message: action + ' ' + user.name + ' (' + user.email + ')?',
          confirmLabel: action,
          destructive: user.active,
        },
      }),
      this.destroyRef,
    ).afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed) this.changeStatus(user);
      });
  }

  private changeStatus(user: AuthUser) {
    this.changingStatus.set(true);
    this.api
      .changeStatus(user)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.changingStatus.set(false)),
      )
      .subscribe({
        next: (updated) => {
          this.notifications.success(updated.active ? 'User reactivated.' : 'User deactivated.');
          this.load();
        },
        error: (error: ApiError) =>
          this.notifications.error(error.message || 'Unable to change account status.'),
      });
  }
}
