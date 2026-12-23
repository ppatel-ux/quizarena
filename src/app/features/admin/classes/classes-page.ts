import { of, forkJoin, switchMap, EMPTY, Observable } from 'rxjs';

import { PageRequests } from '../../../core/http/page-requests';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import {
  FormControl,
  FormGroup,
  FormGroupDirective,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';

import { AuthUser } from '../../../core/models/auth.models';
import { ApiError } from '../../../core/models/api-error.model';
import { NotificationService } from '../../../core/services/notification.service';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { ConfirmationDialogData } from '../../../core/models/confirmation-dialog.model';
import { ConfirmationDialog } from '../../../core/dialogs/confirmation-dialog';
import {
  ClassDetail,
  ClassSummary,
  hasActiveAssignedTeacher,
  Student,
} from '../../../core/models/class.model';
import { ClassesApiService } from './classes-api.service';

@Component({
  selector: 'app-classes-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  templateUrl: './classes-page.html',
  styleUrl: './classes-page.scss',
})
export class ClassesPage {
  private readonly requests = new PageRequests();
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = inject(ClassesApiService);
  private readonly dialog = inject(MatDialog);
  private readonly notifications = inject(NotificationService);

  readonly classes = signal<ClassSummary[]>([]);
  readonly selected = signal<ClassDetail | null>(null);
  readonly classSearch = signal('');
  readonly classPage = signal(0);
  readonly classPageSize = 10;
  readonly filteredClasses = computed(() => {
    const search = this.classSearch().trim().toLowerCase();
    return this.classes().filter((group) => group.name.toLowerCase().includes(search));
  });
  readonly visibleClasses = computed(() => {
    const start = this.classPage() * this.classPageSize;
    return this.filteredClasses().slice(start, start + this.classPageSize);
  });
  readonly studentSearch = signal('');
  readonly visibleStudents = computed(() => {
    const search = this.studentSearch().trim().toLowerCase();
    return (this.selected()?.students ?? []).filter(
      (student) =>
        student.name.toLowerCase().includes(search) || student.email.toLowerCase().includes(search),
    );
  });
  readonly teachers = signal<AuthUser[]>([]);
  readonly teacherOptions = computed(() =>
    this.teachers().filter(
      (teacher) => teacher.active || this.selected()?.teacherIds.includes(teacher.id),
    ),
  );
  readonly available = signal<Student[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');

  readonly name = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.minLength(2), Validators.maxLength(40)],
  });
  readonly createForm = new FormGroup({ name: this.name });
  readonly teacherIds = new FormControl<number[]>([], { nonNullable: true });
  readonly student = new FormControl<Student | null>(null);

  constructor() {
    this.load();
  }

  load(id?: number) {
    if (this.destroyRef.destroyed) return;
    this.busy.set(true);
    this.error.set('');
    const request = id ? this.api.get(id) : this.loadClassDirectory();
    this.requests.run(request, {
      next: (detail) => {
        if (detail) this.showClass(detail);
        else this.selected.set(null);
      },
      error: (error) =>
        this.error.set(error instanceof ApiError ? error.message : 'Unable to load classes.'),
      finalize: () => this.busy.set(false),
    });
  }

  private loadClassDirectory() {
    return forkJoin({
      classes: this.api.list(),
      teachers: this.api.people('teacher'),
      students: this.api.people('student'),
    }).pipe(
      switchMap(({ classes, teachers, students }) => {
        this.classes.set(classes);
        this.searchClasses('');
        this.teachers.set(teachers);
        this.available.set(students);
        const firstClass = classes[0];
        return firstClass ? this.api.get(firstClass.id) : of(null);
      }),
    );
  }

  private showClass(detail: ClassDetail) {
    if (this.selected()?.id !== detail.id) this.studentSearch.set('');
    this.selected.set(detail);
    this.teacherIds.reset([...detail.teacherIds]);
    this.classes.update((items) => items.map((item) => (item.id === detail.id ? detail : item)));
    this.student.reset();
  }

  searchClasses(search: string): void {
    this.classSearch.set(search);
    this.classPage.set(0);
  }

  changeClassPage(event: PageEvent): void {
    this.classPage.set(event.pageIndex);
  }

  selectedTeachers(): AuthUser[] {
    return this.teacherOptions().filter((teacher) => this.teacherIds.value.includes(teacher.id));
  }

  discardTeacherChanges(group: ClassDetail): void {
    this.teacherIds.reset([...group.teacherIds]);
  }

  personLabel(person: Student, people: readonly Student[]): string {
    const name = person.name.trim().toLowerCase();
    const duplicate = people.some(
      (other) => other.id !== person.id && other.name.trim().toLowerCase() === name,
    );
    return duplicate ? `${person.name} (${person.email})` : person.name;
  }

  hasActiveTeacher(group: ClassDetail): boolean {
    return hasActiveAssignedTeacher(group.teacherIds, this.teachers());
  }

  teachersChanged(group: ClassDetail): boolean {
    const selectedIds = this.teacherIds.value;
    return (
      selectedIds.length !== group.teacherIds.length ||
      selectedIds.some((id) => !group.teacherIds.includes(id))
    );
  }

  create(form: FormGroupDirective) {
    this.name.setValue(this.name.value.trim());
    this.name.markAsTouched();
    if (this.name.invalid || this.busy() || this.error()) return;

    this.busy.set(true);
    this.requests.run(this.api.create(this.name.value), {
      next: (created) => {
        form.resetForm();
        this.notifications.success('Class created.');
        this.classes.update((items) =>
          [...items, created].sort((a, b) => a.name.localeCompare(b.name)),
        );
        this.classSearch.set('');
        const index = this.classes().findIndex((group) => group.id === created.id);
        this.classPage.set(Math.floor(index / this.classPageSize));
        this.showClass(created);
      },
      error: (error) => {
        if (
          error instanceof ApiError &&
          (error.fieldErrors?.['name'] || error.code === 'CLASS_NAME_TAKEN')
        ) {
          this.name.setErrors({
            server: error.fieldErrors?.['name'] || 'This class name is already used.',
          });
        } else {
          this.notifications.error(
            error instanceof ApiError ? error.message : 'Unable to create class.',
          );
        }
      },
      finalize: () => this.busy.set(false),
    });
  }

  assignTeachers(group: ClassDetail) {
    if (this.busy() || !this.teachersChanged(group)) return;
    const ids = this.teacherIds.value;
    if (!this.validateTeacherAssignment(group, ids)) return;
    const names = this.selectedTeachers().map((teacher) =>
      this.personLabel(teacher, this.teacherOptions()),
    );
    const message = names.length
      ? 'Assign ' + names.join(', ') + ' to ' + group.name + '?'
      : 'Remove all teachers from ' + group.name + '?';
    this.confirmAndUpdateClass(
      'Save teachers',
      message,
      this.api.assignTeachers(group.id, ids),
      !ids.length,
    );
  }

  removeTeacher(group: ClassDetail, teacher: AuthUser) {
    if (this.busy()) return;
    const ids = this.teacherIds.value.filter((id) => id !== teacher.id);

    // Keep existing unsaved selection changes together until Save teachers is clicked.
    if (this.teachersChanged(group)) {
      this.teacherIds.setValue(ids);
      return;
    }

    if (!this.validateTeacherAssignment(group, ids)) return;
    this.confirmAndUpdateClass(
      'Remove teacher',
      'Remove ' + this.personLabel(teacher, this.teacherOptions()) + ' from ' + group.name + '?',
      this.api.assignTeachers(group.id, ids),
      true,
    );
  }

  private validateTeacherAssignment(group: ClassDetail, ids: number[]): boolean {
    if (group.studentCount && !hasActiveAssignedTeacher(ids, this.teachers())) {
      this.notifications.error('Keep at least one active teacher while students are enrolled.');
      return false;
    }
    return true;
  }

  deleteClass(group: ClassDetail) {
    if (this.busy() || group.studentCount) return;

    const deletion = this.confirmRequest(
      'Delete class',
      `Delete ${group.name}? This cannot be undone.`,
      this.api.delete(group.id),
      true,
    );
    this.requests.run(deletion, {
      next: () => {
        this.busy.set(false);
        this.classes.update((items) => items.filter((item) => item.id !== group.id));
        this.selected.set(null);
        this.studentSearch.set('');
        this.searchClasses('');
        this.teacherIds.reset();
        this.student.reset();
        this.notifications.success('Class deleted.');

        const nextClass = this.classes()[0];
        if (nextClass) this.load(nextClass.id);
      },
      error: (error) => {
        this.busy.set(false);
        this.notifications.error(
          error instanceof ApiError ? error.message : 'Unable to delete class.',
        );
        if (error instanceof ApiError && error.code === 'CLASS_NOT_EMPTY') this.load(group.id);
      },
    });
  }

  addStudent(group: ClassDetail) {
    const student = this.student.value;
    if (!student?.active || !this.hasActiveTeacher(group)) return;
    this.confirmAndUpdateClass(
      'Add student',
      'Add ' + this.personLabel(student, this.available()) + ' to ' + group.name + '?',
      this.api.addStudent(group.id, student.id),
      false,
      () => this.available.update((items) => items.filter((item) => item.id !== student.id)),
    );
  }

  removeStudent(group: ClassDetail, student: Student) {
    this.confirmAndUpdateClass(
      'Remove student',
      'Remove ' + this.personLabel(student, group.students) + ' from ' + group.name + '?',
      this.api.removeStudent(group.id, student.id),
      true,
      () => {
        if (student.active)
          this.available.update((items) =>
            [...items, student].sort((a, b) => a.name.localeCompare(b.name)),
          );
      },
    );
  }

  private confirmRequest<T>(
    action: string,
    message: string,
    request: Observable<T>,
    destructive: boolean,
  ) {
    const dialog = closeDialogOnDestroy(
      this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(ConfirmationDialog, {
        data: { title: action, message, confirmLabel: action, destructive },
      }),
      this.destroyRef,
    );
    return dialog.afterClosed().pipe(
      switchMap((confirmed) => {
        if (!confirmed || this.busy()) return EMPTY;
        this.busy.set(true);
        return request;
      }),
    );
  }

  private confirmAndUpdateClass(
    action: string,
    message: string,
    request: Observable<ClassDetail>,
    destructive = false,
    onSaved?: () => void,
  ) {
    this.requests.run(this.confirmRequest(action, message, request, destructive), {
      next: (updated) => {
        this.busy.set(false);
        this.showClass(updated);
        this.notifications.success('Class updated.');
        onSaved?.();
      },
      error: (error) => {
        this.busy.set(false);
        this.notifications.error(
          error instanceof ApiError ? error.message : 'Unable to update class.',
        );
        if (error instanceof ApiError && error.code === 'STUDENT_IN_ANOTHER_CLASS') this.load();
      },
    });
  }
}
