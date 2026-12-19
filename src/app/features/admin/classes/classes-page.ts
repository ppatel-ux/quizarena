import { Component, inject, signal } from '@angular/core';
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
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom, Observable } from 'rxjs';
import { AuthUser } from '../../../core/auth/models/auth.models';
import { ApiError } from '../../../core/models/api-error.model';
import { NotificationService } from '../../../core/services/notification.service';
import { ConfirmationDialog } from '../../teacher/dialogs/confirmation-dialog';
import { TeacherClass } from '../../teacher/exams/models/teacher-exams.model';
import { ClassDetail, ClassesApiService, Student } from './classes-api.service';

@Component({
  selector: 'app-classes-page',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  templateUrl: './classes-page.html',
  styleUrl: './classes-page.scss',
})
export class ClassesPage {
  private readonly api = inject(ClassesApiService);
  private readonly dialog = inject(MatDialog);
  private readonly notifications = inject(NotificationService);

  readonly classes = signal<TeacherClass[]>([]);
  readonly selected = signal<ClassDetail | null>(null);
  readonly teachers = signal<AuthUser[]>([]);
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
    this.busy.set(true);
    this.error.set('');
    try {
      if (!id) {
        const [classes, teachers] = await Promise.all([
          this.api.list(),
          this.api.people('teacher'),
        ]);
        this.classes.set(classes);
        this.teachers.set(teachers);
      }
      const classId = id ?? this.classes()[0]?.id;
      if (!classId) {
        this.selected.set(null);
        return;
      }
      const [detail, students] = await Promise.all([
        firstValueFrom(this.api.get(classId)),
        this.api.people('student'),
      ]);
      this.available.set(students);
      this.showClass(detail);
      this.teacherIds.reset([...detail.teacherIds]);
    } catch (error) {
      this.error.set(error instanceof ApiError ? error.message : 'Unable to load classes.');
    } finally {
      this.busy.set(false);
    }
  }

  private showClass(detail: ClassDetail) {
    this.selected.set(detail);
    this.classes.update((items) => items.map((item) => (item.id === detail.id ? detail : item)));
    this.student.reset();
  }

  async create(form: FormGroupDirective) {
    this.name.setValue(this.name.value.trim());
    this.name.markAsTouched();
    if (this.name.invalid || this.busy()) return;

    this.busy.set(true);
    try {
      const created = await firstValueFrom(this.api.create(this.name.value));
      form.resetForm();
      this.notifications.success('Class created.');
      this.classes.update((items) =>
        [...items, created].sort((a, b) => a.name.localeCompare(b.name)),
      );
      await this.load(created.id);
    } catch (error) {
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
    const ids = this.teacherIds.value;
    const names = this.teachers()
      .filter((t) => ids.includes(t.id))
      .map((t) => t.name);
    const message = names.length
      ? 'Assign ' + names.join(', ') + ' to ' + group.name + '?'
      : 'Remove all teachers from ' + group.name + '?';
    const saved = await this.confirm(
      'Save teachers',
      message,
      this.api.assignTeachers(group.id, ids),
    );
    if (saved) this.teacherIds.reset([...saved.teacherIds]);
  }

  async addStudent(group: ClassDetail) {
    const student = this.student.value;
    if (!student) return;
    const saved = await this.confirm(
      'Add student',
      'Add ' + student.name + ' to ' + group.name + '?',
      this.api.addStudent(group.id, student.id),
    );
    if (saved) this.available.update((items) => items.filter((item) => item.id !== student.id));
  }

  async removeStudent(group: ClassDetail, student: Student) {
    const saved = await this.confirm(
      'Remove student',
      'Remove ' + student.name + ' from ' + group.name + '?',
      this.api.removeStudent(group.id, student.id),
    );
    if (saved)
      this.available.update((items) =>
        [...items, student].sort((a, b) => a.name.localeCompare(b.name)),
      );
  }

  private async confirm(action: string, message: string, request: Observable<ClassDetail>) {
    const dialog = this.dialog.open(ConfirmationDialog, {
      data: { title: action, message, confirmLabel: action },
    });
    if (!(await firstValueFrom(dialog.afterClosed()))) return;

    this.busy.set(true);
    try {
      const updated = await firstValueFrom(request);
      this.showClass(updated);
      this.notifications.success('Class updated.');
      return updated;
    } catch (error) {
      this.notifications.error(
        error instanceof ApiError ? error.message : 'Unable to update class.',
      );
      if (error instanceof ApiError && error.code === 'STUDENT_IN_ANOTHER_CLASS') {
        await this.load(this.selected()?.id);
      }
      return;
    } finally {
      this.busy.set(false);
    }
  }
}
