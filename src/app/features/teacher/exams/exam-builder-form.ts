import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { isNonBlank, trimmedLength } from '../../../core/forms/form-validators';
import type {
  ExamBuilderControls,
  ExamBuilderForm,
  ExamDraftRequest,
  ExamQuestionInfo,
  NegativeMarkingControls,
  PublishedExamRequest,
  SelectionControls,
  SelectionGroup,
  SettingsControls,
  TeacherExamDetail,
} from '../../../core/models/teacher-exams.model';

export const MAX_EXAM_QUESTIONS = 100;
const MAX_EXAM_QUESTION_MARKS = 20;

function boundedOptionalNumber(
  min: number,
  max: number,
  integer: boolean,
): (control: AbstractControl) => ValidationErrors | null {
  return (control) => {
    const value = control.value;
    if (value === null || value === '') {
      return null;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { number: true };
    }
    if (integer && !Number.isInteger(value)) {
      return { integer: true };
    }
    return value < min || value > max ? { range: { min, max } } : null;
  };
}

function parseLocalDate(value: string): number | null {
  if (!value) {
    return null;
  }
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function optionalLocalDate(control: AbstractControl): ValidationErrors | null {
  return !control.value || parseLocalDate(control.value) !== null
    ? null
    : { invalidDateTime: true };
}

function futureLocalDate(control: AbstractControl): ValidationErrors | null {
  const parsed = parseLocalDate(control.value);
  return parsed !== null && parsed <= Date.now() ? { pastDateTime: true } : null;
}

function examBuilderValidator(control: AbstractControl): ValidationErrors | null {
  const form = control as ExamBuilderForm;
  const values = form.getRawValue();
  const errors: ValidationErrors = {};
  const opensAt = parseLocalDate(values.opensAt);
  const closesAt = parseLocalDate(values.closesAt);

  const questionIds = values.questions.map((question) => question.questionId);
  if (questionIds.length > MAX_EXAM_QUESTIONS) {
    errors['questionLimit'] = true;
  }
  if (new Set(questionIds).size !== questionIds.length) {
    errors['duplicateQuestions'] = true;
  }

  if (
    values.settings.negativeMarking.enabled &&
    (values.settings.negativeMarking.deduction === null ||
      values.settings.negativeMarking.deduction < 0.25 ||
      values.settings.negativeMarking.deduction > 10)
  ) {
    errors['negativeMarkingDeduction'] = true;
  }
  if (opensAt !== null && closesAt !== null && closesAt <= opensAt) {
    errors['closingBeforeOpening'] = true;
  }

  return Object.keys(errors).length ? errors : null;
}

export function toLocalDateTime(value: string | null): string {
  if (!value) {
    return '';
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return '';
  }
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000); 
  // Convert to local time by adjusting for the timezone offset
  return local.toISOString().slice(0, 19);
}

export function fromLocalDateTime(value: string): string | null {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

export function createExamForm(): ExamBuilderForm {
  return new FormGroup<ExamBuilderControls>(
    {
      title: new FormControl('', {
        nonNullable: true,
        validators: [isNonBlank, trimmedLength(3, 120)],
      }),
      instructions: new FormControl('', {
        nonNullable: true,
        validators: [trimmedLength(0, 2000)],
      }),
      durationMinutes: new FormControl<number | null>(null, boundedOptionalNumber(1, 300, true)),
      passPercentage: new FormControl<number | null>(null, boundedOptionalNumber(0, 100, false)),
      opensAt: new FormControl('', {
        nonNullable: true,
        validators: [optionalLocalDate, futureLocalDate],
      }),
      closesAt: new FormControl('', {
        nonNullable: true,
        validators: [optionalLocalDate, futureLocalDate],
      }),
      classIds: new FormControl<number[]>([], { nonNullable: true }),
      settings: new FormGroup<SettingsControls>({
        shuffleQuestions: new FormControl(false, { nonNullable: true }),
        shuffleOptions: new FormControl(false, { nonNullable: true }),
        negativeMarking: new FormGroup<NegativeMarkingControls>({
          enabled: new FormControl(false, { nonNullable: true }),
          deduction: new FormControl<number | null>(null, boundedOptionalNumber(0.25, 10, false)),
        }),
      }),
      questions: new FormArray<SelectionGroup>([]),
    },
    { validators: examBuilderValidator },
  );
}

export function createSelection(questionId: number, marks: number): SelectionGroup {
  return new FormGroup<SelectionControls>({
    questionId: new FormControl(questionId, { nonNullable: true }),
    marks: new FormControl<number | null>(marks, [
      Validators.required,
      boundedOptionalNumber(1, MAX_EXAM_QUESTION_MARKS, true),
    ]),
  });
}

export function getPublishReadiness(
  form: ExamBuilderForm,
  questionDetails: ReadonlyMap<number, ExamQuestionInfo>,
): string[] {
  const values = form.getRawValue();
  const errors: string[] = [];
  if (form.controls.title.invalid) {
    errors.push('A valid title (3–120 characters)');
  }
  if (!values.instructions.trim()) {
    errors.push('Instructions');
  } else if (form.controls.instructions.invalid) {
    errors.push('Instructions of at most 2,000 characters');
  }
  if (values.durationMinutes === null) {
    errors.push('Duration');
  } else if (form.controls.durationMinutes.invalid) {
    errors.push('A whole-number duration from 1 to 300 minutes');
  }
  if (values.passPercentage === null) {
    errors.push('Pass percentage');
  } else if (form.controls.passPercentage.invalid) {
    errors.push('A pass percentage from 0 to 100');
  }
  const opensAt = parseLocalDate(values.opensAt);
  const closesAt = parseLocalDate(values.closesAt);
  if (!values.opensAt) errors.push('Opening time');
  else if (opensAt === null || form.controls.opensAt.hasError('invalidDateTime')) {
    errors.push('A valid opening time');
  } else if (opensAt <= Date.now()) {
    errors.push('A future opening time');
  }
  if (!values.closesAt) errors.push('Closing time');
  else if (closesAt === null || form.controls.closesAt.hasError('invalidDateTime')) {
    errors.push('A valid closing time');
  } else if (closesAt <= Date.now()) {
    errors.push('A future closing time');
  }
  if (opensAt !== null && closesAt !== null) {
    if (closesAt <= opensAt) {
      errors.push('Closing time after opening time');
    } else if (
      values.durationMinutes !== null &&
      closesAt - opensAt < values.durationMinutes * 60_000
    ) {
      errors.push('An exam window at least as long as the duration');
    }
  }
  if (values.classIds.length === 0) {
    errors.push('At least one class');
  }
  if (values.questions.length === 0) {
    errors.push('At least one question');
  }
  if (values.questions.length > MAX_EXAM_QUESTIONS) {
    errors.push('At most 100 questions');
  }
  if (form.errors?.['duplicateQuestions']) errors.push('No duplicate questions');
  if (form.controls.questions.controls.some((question) => question.controls.marks.invalid)) {
    errors.push('Valid question marks (whole numbers from 1 to 20)');
  }
  if (form.errors?.['negativeMarkingDeduction']) {
    errors.push('A valid negative-mark deduction (0.25 to 10)');
  }
  if (
    form.controls.questions.controls.some(
      (question) => questionDetails.get(question.controls.questionId.value)?.status !== 'active',
    )
  ) {
    errors.push('Active questions only; remove unavailable or archived questions');
  }
  return errors;
}

export function savedDraftRequest(exam: TeacherExamDetail): ExamDraftRequest {
  return {
    title: exam.title,
    instructions: exam.instructions,
    durationMinutes: exam.durationMinutes,
    passPercentage: exam.passPercentage,
    opensAt: exam.opensAt,
    closesAt: exam.closesAt,
    classIds: exam.classIds,
    questions: exam.questions.map(({ questionId, marks }) => ({ questionId, marks })),
    settings: exam.settings,
  };
}

export function savedPublishedRequest(exam: TeacherExamDetail): PublishedExamRequest {
  return {
    title: exam.title,
    instructions: exam.instructions,
    closesAt: exam.closesAt ?? '',
  };
}
