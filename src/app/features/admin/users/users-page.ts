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
import { catchError, debounceTime, EMPTY, finalize, firstValueFrom, Subject, switchMap } from 'rxjs';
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
  private readonly loadRequests = new Subject<number>();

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
    // A newer search or page request cancels the previous request.
    this.loadRequests
      .pipe(switchMap((pageIndex) => this.fetchUsers(pageIndex)), takeUntilDestroyed())
      .subscribe((response) => {
        this.users.set(response.data);
        this.total.set(response.meta.total);
      });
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
    this.loadRequests.next(pageIndex);
  }

  private fetchUsers(pageIndex: number) {
    this.pageIndex = pageIndex;
    this.loading.set(true);
    this.error.set('');
    return this.api
      .list({
        q: this.search.value.trim(),
        role: this.role.value,
        sort: this.sort.active,
        order: this.sort.direction,
        page: pageIndex + 1,
        limit: this.pageSize,
      })
      .pipe(
        catchError((error: ApiError) => {
          this.error.set(error.message || 'Unable to load users.');
          return EMPTY;
        }),
        finalize(() => this.loading.set(false)),
      );
  }

  async openForm(user: AuthUser | null = null) {
    const dialog = closeDialogOnDestroy(
      this.dialog.open<UserFormDialog, AuthUser | null, boolean>(UserFormDialog, {
        data: user, width: '460px', maxWidth: '94vw',
      }),
      this.destroyRef,
    );
    const saved = await firstValueFrom(
      dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)),
      { defaultValue: false },
    );
    if (!saved || this.destroyRef.destroyed) return;
    this.notifications.success(user ? 'User updated.' : 'User added.');
    this.load(user ? this.pageIndex : 0);
  }

  async confirmStatus(user: AuthUser) {
    const action = user.active ? 'Deactivate' : 'Reactivate';
    const dialog = closeDialogOnDestroy(
      this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(ConfirmationDialog, {
        data: {
          title: action + ' user?',
          message: action + ' ' + user.name + ' (' + user.email + ')?',
          confirmLabel: action,
          destructive: user.active,
        },
      }),
      this.destroyRef,
    );
    const confirmed = await firstValueFrom(
      dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)),
      { defaultValue: false },
    );
    if (confirmed && !this.destroyRef.destroyed) await this.changeStatus(user);
  }

  private async changeStatus(user: AuthUser) {
    this.changingStatus.set(true);
    try {
      const updated = await firstValueFrom(
        this.api.changeStatus(user).pipe(takeUntilDestroyed(this.destroyRef)),
        { defaultValue: undefined },
      );
      if (!updated || this.destroyRef.destroyed) return;
      this.notifications.success(updated.active ? 'User reactivated.' : 'User deactivated.');
      this.load();
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        this.notifications.error(
          (error instanceof Error && error.message) || 'Unable to change account status.',
        );
      }
    } finally {
      this.changingStatus.set(false);
    }
  }
}
