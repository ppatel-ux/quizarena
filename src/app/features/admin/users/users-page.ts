import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, switchMap, debounceTime, catchError, EMPTY, finalize, forkJoin } from 'rxjs';

import { PageRequests } from '../../../core/http/page-requests';
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';

import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTabsModule } from '@angular/material/tabs';

import { AuthUser, UserRole } from '../../../core/models/auth.models';
import { NewUser, UserFormData, UserTab } from '../../../core/models/user-management.model';
import { ApiError } from '../../../core/models/api-error.model';
import { ClassSummary, hasActiveAssignedTeacher } from '../../../core/models/class.model';
import { NotificationService } from '../../../core/services/notification.service';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { ConfirmationDialogData } from '../../../core/models/confirmation-dialog.model';
import { ConfirmationDialog } from '../../../core/dialogs/confirmation-dialog';
import { TeacherClassesDialog } from '../../../core/dialogs/teacher-classes-dialog';
import { UserFormDialog } from '../../../core/dialogs/user-form-dialog/user-form-dialog';
import { UsersApiService } from './users-api.service';
import { ClassesApiService } from '../classes/classes-api.service';

@Component({
  selector: 'app-users-page',
  imports: [
    DatePipe,
    ReactiveFormsModule,
    MatButtonModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSortModule,
    MatTabsModule,
  ],
  templateUrl: './users-page.html',
  styleUrl: './users-page.scss',
})
export class UsersPage {
  private readonly requests = new PageRequests();
  private readonly api = inject(UsersApiService);
  private readonly classesApi = inject(ClassesApiService);
  private readonly dialog = inject(MatDialog);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly loadRequests = new Subject<number>();

  readonly search = new FormControl('', { nonNullable: true });
  readonly statusControl = new FormControl<boolean | 'all'>(true, { nonNullable: true });
  readonly role = signal<NewUser['role']>(UserRole.Teacher);
  readonly tabs: UserTab[] = [
    { label: 'Teachers', role: UserRole.Teacher },
    { label: 'Students', role: UserRole.Student },
  ];
  readonly users = signal<AuthUser[]>([]);
  readonly teacherClasses = signal<ClassSummary[] | null>(null);
  readonly loadingTeacherClasses = signal(false);
  readonly teacherClassesError = signal(false);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly changingStatus = signal(false);
  readonly error = signal('');
  sort: Sort = { active: 'createdAt', direction: 'desc' };
  pageIndex = 0;
  pageSize = 10;

  constructor() {
    // A newer search or page request cancels the previous request.
    this.loadRequests
      .pipe(
        switchMap((pageIndex) => this.fetchUsers(pageIndex)),
        takeUntilDestroyed(),
      )
      .subscribe((response) => {
        this.users.set(response.data);
        this.total.set(response.meta.total);
        if (
          response.data.some((user) => user.role === UserRole.Teacher) &&
          !this.teacherClasses() &&
          !this.teacherClassesError()
        ) {
          this.loadTeacherClasses();
        }
      });
    this.search.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe(() => this.load(0));
    this.statusControl.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.users.set([]);
      this.total.set(0);
      this.load(0);
    });
    this.load();
  }

  selectRole(role: NewUser['role']) {
    if (this.role() === role) return;
    this.role.set(role);
    this.statusControl.setValue(true, { emitEvent: false });
    this.users.set([]);
    this.total.set(0);
    this.load(0);
  }

  changePage(event: PageEvent) {
    this.pageSize = event.pageSize;
    this.load(event.pageIndex);
  }

  load(pageIndex = this.pageIndex) {
    this.loadRequests.next(pageIndex);
  }

  loadTeacherClasses() {
    if (this.loadingTeacherClasses()) return;
    this.loadingTeacherClasses.set(true);
    this.teacherClassesError.set(false);
    this.requests.run(this.classesApi.list(), {
      next: (classes) => this.teacherClasses.set(classes),
      error: () => {
        this.teacherClassesError.set(true);
      },
      finalize: () => this.loadingTeacherClasses.set(false),
    });
  }

  assignedClasses(teacherId: number): ClassSummary[] {
    return (this.teacherClasses() ?? []).filter((group) => group.teacherIds.includes(teacherId));
  }

  openAssignedClasses(classes: ClassSummary[]) {
    closeDialogOnDestroy(
      this.dialog.open<TeacherClassesDialog, readonly ClassSummary[]>(TeacherClassesDialog, {
        data: classes,
        width: '440px',
        maxWidth: '94vw',
      }),
      this.destroyRef,
    );
  }

  private fetchUsers(pageIndex: number) {
    const status = this.statusControl.value;
    this.pageIndex = pageIndex;
    this.loading.set(true);
    this.error.set('');
    return this.api
      .list({
        q: this.search.value.trim(),
        role: this.role(),
        ...(status === 'all' ? {} : { active: status }),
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

  openForm(user: AuthUser | null = null) {
    const dialog = closeDialogOnDestroy(
      this.dialog.open<UserFormDialog, UserFormData, AuthUser>(UserFormDialog, {
        data: { user, initialRole: this.role() },
        width: '460px',
        maxWidth: '94vw',
      }),
      this.destroyRef,
    );
    this.requests.run(dialog.afterClosed(), {
      next: (saved) => {
        if (!saved) return;
        this.notifications.success(user ? 'User updated.' : 'User added.');
        if (user) {
          this.load();
        } else {
          this.search.setValue('', { emitEvent: false });
          this.sort = { active: 'createdAt', direction: 'desc' };
          const role = saved.role === UserRole.Teacher ? UserRole.Teacher : UserRole.Student;
          if (this.role() === role) {
            this.statusControl.setValue(true, { emitEvent: false });
            this.load(0);
          } else {
            this.selectRole(role);
          }
        }
      },
    });
  }

  confirmStatus(user: AuthUser) {
    const action = user.active ? 'Deactivate' : 'Reactivate';
    let message = action + ' ' + user.name + ' (' + user.email + ')?';
    if (user.active && user.role === UserRole.Teacher) {
      message +=
        ' Before deactivating, ensure the teacher has no upcoming or ongoing exams or pending answer reviews.';
    }
    const dialog = closeDialogOnDestroy(
      this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(ConfirmationDialog, {
        data: {
          title: action + ' user?',
          message,
          confirmLabel: action,
          destructive: user.active,
        },
      }),
      this.destroyRef,
    );
    this.requests.run(dialog.afterClosed(), {
      next: (confirmed) => {
        if (confirmed) this.changeStatus(user);
      },
    });
  }

  private updateAccountStatus(user: AuthUser) {
    if (!user.active || user.role !== UserRole.Teacher) return this.api.changeStatus(user);

    // A class with students must keep at least one active teacher.
    return forkJoin([this.classesApi.list(), this.classesApi.people('teacher')]).pipe(
      switchMap(([classes, teachers]) => {
        this.teacherClasses.set(classes);
        this.teacherClassesError.set(false);

        const otherTeachers = teachers.filter((teacher) => teacher.id !== user.id);
        const affectedClasses = classes.filter(
          (group) =>
            group.studentCount > 0 &&
            group.teacherIds.includes(user.id) &&
            !hasActiveAssignedTeacher(group.teacherIds, otherTeachers),
        );
        if (affectedClasses.length) {
          const names = affectedClasses.map((group) => group.name).join(', ');
          this.notifications.error(
            'Assign another active teacher to ' + names + ' before deactivating this account.',
          );
          return EMPTY;
        }

        return this.api.changeStatus(user);
      }),
    );
  }

  private changeStatus(user: AuthUser) {
    this.changingStatus.set(true);
    this.requests.run(this.updateAccountStatus(user), {
      next: (updated) => {
        this.notifications.success(updated.active ? 'User reactivated.' : 'User deactivated.');
        this.load(0);
      },
      error: (error) => {
        this.notifications.error(
          (error instanceof Error && error.message) || 'Unable to change account status.',
        );
      },
      finalize: () => this.changingStatus.set(false),
    });
  }
}
