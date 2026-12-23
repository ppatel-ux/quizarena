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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, Observable } from 'rxjs';
import { AuthUser } from '../../../core/models/auth.models';
import { ApiError } from '../../../core/models/api-error.model';
import { NotificationService } from '../../../core/services/notification.service';
import { closeDialogOnDestroy } from '../../../core/dialogs/page-dialog';
import { ConfirmationDialogData } from '../../../core/models/confirmation-dialog.model';
import { ConfirmationDialog } from '../../../core/dialogs/confirmation-dialog';
import { ClassDetail, ClassSummary, hasActiveAssignedTeacher, Student } from '../../../core/models/class.model';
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
      (student) => student.name.toLowerCase().includes(search) || student.email.toLowerCase().includes(search),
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

  async load(id?: number) {
    if (this.destroyRef.destroyed) return;
    this.busy.set(true);
    this.error.set('');
    try {
      if (!id) {
        const [classes, teachers, students] = await Promise.all([
          this.api.list(this.destroyRef),
          this.api.people('teacher', this.destroyRef),
          this.api.people('student', this.destroyRef),
        ]);
        this.classes.set(classes);
        this.searchClasses('');
        this.teachers.set(teachers);
        this.available.set(students);
      }
      const classId = id ?? this.classes()[0]?.id;
      if (!classId) {
        this.selected.set(null);
        return;
      }
      this.showClass(await firstValueFrom(this.api.get(classId).pipe(takeUntilDestroyed(this.destroyRef))));
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      this.error.set(error instanceof ApiError ? error.message : 'Unable to load classes.');
    } finally {
      this.busy.set(false);
    }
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
    return selectedIds.length !== group.teacherIds.length ||
      selectedIds.some((id) => !group.teacherIds.includes(id));
  }

  async create(form: FormGroupDirective) {
    this.name.setValue(this.name.value.trim());
    this.name.markAsTouched();
    if (this.name.invalid || this.busy() || this.error()) return;

    this.busy.set(true);
    try {
      const created = await firstValueFrom(this.api.create(this.name.value).pipe(takeUntilDestroyed(this.destroyRef)));
      form.resetForm();
      this.notifications.success('Class created.');
      this.classes.update((items) =>
        [...items, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      this.classSearch.set('');
      const index = this.classes().findIndex((group) => group.id === created.id);
      this.classPage.set(Math.floor(index / this.classPageSize));
      this.showClass(created);
    } catch (error) {
      if (this.destroyRef.destroyed) return;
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
    } finally {
      this.busy.set(false);
    }
  }

  async assignTeachers(group: ClassDetail) {
    if (this.busy() || !this.teachersChanged(group)) return;
    const ids = this.teacherIds.value;
    if (!this.validateTeacherAssignment(group, ids)) return;
    const names = this.teacherOptions()
      .filter((t) => ids.includes(t.id))
      .map((t) => this.personLabel(t, this.teacherOptions()));
    const message = names.length
      ? 'Assign ' + names.join(', ') + ' to ' + group.name + '?'
      : 'Remove all teachers from ' + group.name + '?';
    await this.confirm(
      'Save teachers',
      message,
      this.api.assignTeachers(group.id, ids),
      !ids.length,
    );
  }

  async removeTeacher(group: ClassDetail, teacher: AuthUser) {
    if (this.busy()) return;
    const ids = this.teacherIds.value.filter((id) => id !== teacher.id);

    // Keep existing unsaved selection changes together until Save teachers is clicked.
    if (this.teachersChanged(group)) {
      this.teacherIds.setValue(ids);
      return;
    }

    if (!this.validateTeacherAssignment(group, ids)) return;
    await this.confirm(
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

  async deleteClass(group: ClassDetail) {
    if (this.busy() || group.studentCount) return;

    const confirmed = await this.askConfirmation(
      'Delete class',
      `Delete ${group.name}? This cannot be undone.`,
      true,
    );
    if (!confirmed || this.destroyRef.destroyed || this.busy()) return;

    this.busy.set(true);
    try {
      await firstValueFrom(this.api.delete(group.id).pipe(takeUntilDestroyed(this.destroyRef)));
      this.classes.update(items => items.filter(item => item.id !== group.id));
      this.selected.set(null);
      this.studentSearch.set('');
      this.searchClasses('');
      this.teacherIds.reset();
      this.student.reset();
      this.notifications.success('Class deleted.');

      const nextClass = this.classes()[0];
      if (nextClass) await this.load(nextClass.id);
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      this.notifications.error(error instanceof ApiError ? error.message : 'Unable to delete class.');
      if (error instanceof ApiError && error.code === 'CLASS_NOT_EMPTY') {
        await this.load(group.id);
      }
    } finally {
      this.busy.set(false);
    }
  }

  async addStudent(group: ClassDetail) {
    const student = this.student.value;
    if (!student?.active || !this.hasActiveTeacher(group)) return;
    const saved = await this.confirm(
      'Add student',
      'Add ' + this.personLabel(student, this.available()) + ' to ' + group.name + '?',
      this.api.addStudent(group.id, student.id),
    );
    if (saved) this.available.update((items) => items.filter((item) => item.id !== student.id));
  }

  async removeStudent(group: ClassDetail, student: Student) {
    const saved = await this.confirm(
      'Remove student',
      'Remove ' + this.personLabel(student, group.students) + ' from ' + group.name + '?',
      this.api.removeStudent(group.id, student.id),
      true,
    );
    if (saved && student.active)
      this.available.update((items) =>
        [...items, student].sort((a, b) => a.name.localeCompare(b.name)),
      );
  }

  private askConfirmation(action: string, message: string, destructive: boolean) {
    const dialog = closeDialogOnDestroy(
      this.dialog.open<ConfirmationDialog, ConfirmationDialogData, boolean>(ConfirmationDialog, {
        data: { title: action, message, confirmLabel: action, destructive },
      }),
      this.destroyRef,
    );
    return firstValueFrom(
      dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)),
      { defaultValue: false },
    );
  }

  private async confirm(action: string, message: string, request: Observable<ClassDetail>, destructive = false) {
    const confirmed = await this.askConfirmation(action, message, destructive);
    if (!confirmed || this.destroyRef.destroyed) return;

    this.busy.set(true);
    try {
      const updated = await firstValueFrom(request.pipe(takeUntilDestroyed(this.destroyRef)));
      this.showClass(updated);
      this.notifications.success('Class updated.');
      return updated;
    } catch (error) {
      if (this.destroyRef.destroyed) return;
      this.notifications.error(
        error instanceof ApiError ? error.message : 'Unable to update class.',
      );
      if (error instanceof ApiError && error.code === 'STUDENT_IN_ANOTHER_CLASS') {
        await this.load();
      }
      return;
    } finally {
      this.busy.set(false);
    }
  }
}
