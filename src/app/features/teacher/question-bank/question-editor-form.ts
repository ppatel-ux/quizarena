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
  OptionControls,
  OptionFormGroup,
  QuestionDifficulty,
  QuestionForm,
  QuestionFormControls,
  QuestionSaveRequest,
  QuestionOption,
  QuestionType,
  TeacherQuestion,
} from '../../../core/models/question-bank.model';

function questionValidator(control: AbstractControl): ValidationErrors | null {
  const form = control as QuestionForm;
  const type = form.controls.type.value; // The type of question being validated (single, multiple, truefalse, or text)
  const errors: ValidationErrors = {};

  if (type === 'single' || type === 'multiple') {
    const options = form.controls.options.controls;
    const correctCount = options.filter((option) => option.controls.isCorrect.value).length;
    const optionTexts = options.map((option) => option.controls.text.value.trim());
    const normalizedOptions = optionTexts.filter(Boolean).map((text) => text.toLowerCase());

    if (options.length < 2 || options.length > 6) {
      errors['optionCount'] = true;
    }
    if (optionTexts.some((text) => !text || text.length > 300)) {
      errors['optionTextInvalid'] = true;
    }
    if ((type === 'single' && correctCount !== 1) || (type === 'multiple' && correctCount < 1)) {
      errors['correctOptionCount'] = true;
    }
    if (new Set(normalizedOptions).size !== normalizedOptions.length) {
      errors['duplicateOptions'] = true;
    }
  }

  if (type === 'truefalse' && typeof form.controls.correctAnswer.value !== 'boolean') {
    errors['correctAnswerRequired'] = true;
  }

  if (type === 'text') {
    const answers = form.controls.acceptedAnswers.controls.map((answer) => answer.value);
    if (answers.length < 1 || answers.length > 10) {
      errors['acceptedAnswerCount'] = true;
    }
    if (answers.some((answer) => !answer.trim() || answer.trim().length > 100)) {
      errors['acceptedAnswerInvalid'] = true;
    }
    const caseSensitive = form.controls.caseSensitive.value;
    const normalizedAnswers = answers
      .map((answer) => answer.trim().replace(/\s+/g, ' ')) // Normalize whitespace and trim
      .filter(Boolean)
      .map((answer) => (caseSensitive ? answer : answer.toLowerCase()));
    if (new Set(normalizedAnswers).size !== normalizedAnswers.length) {
      errors['duplicateAcceptedAnswers'] = true;
    }
  }

  return Object.keys(errors).length > 0 ? errors : null;
}

export function savedQuestionRequest(question: TeacherQuestion, request?: QuestionSaveRequest): QuestionSaveRequest {
  const base = {
    subjectId: question.subjectId,
    topic: question.topic,
    difficulty: question.difficulty,
    text: question.text,
    marks: question.marks,
  };
  switch (question.type) {
    case 'single':
    case 'multiple':
      return {
        ...base,
        type: question.type,
        options: question.options.map((option, index) => {
          // The server assigns an ID to new options after saving.
          const isNewOption = (request?.type === 'single' || request?.type === 'multiple') &&
            !request.options[index]?.id;
          return {
            ...(isNewOption ? {} : { id: option.id }),
            text: option.text,
            isCorrect: option.isCorrect,
          };
        }),
      };
    case 'truefalse':
      return { ...base, type: 'truefalse', correctAnswer: question.correctAnswer };
    case 'text':
      return {
        ...base,
        type: 'text',
        acceptedAnswers: question.acceptedAnswers,
        caseSensitive: question.caseSensitive,
      };
  }
}

export function createQuestionForm(): QuestionForm {
  return new FormGroup<QuestionFormControls>(
    {
      subjectId: new FormControl<number | null>(null, Validators.required),
      topic: new FormControl('', { nonNullable: true, validators: [isNonBlank] }),
      difficulty: new FormControl<QuestionDifficulty | null>(null, Validators.required),
      marks: new FormControl<number | null>(null, [
        Validators.required,
        Validators.min(1),
        Validators.max(10),
        Validators.pattern(/^\d+$/), // Ensure marks is an integer
      ]),
      text: new FormControl('', {
        nonNullable: true,
        validators: [isNonBlank, trimmedLength(5, 1000)],
      }),
      type: new FormControl<QuestionType>('single', { nonNullable: true }),
      options: new FormArray<OptionFormGroup>([createOption(), createOption()]),
      correctAnswer: new FormControl<boolean | null>(null),
      acceptedAnswers: new FormArray<FormControl<string>>([createAcceptedAnswer()]),
      caseSensitive: new FormControl(false, { nonNullable: true }),
    },
    { validators: questionValidator },
  );
}

export function createOption(option?: Partial<QuestionOption>): OptionFormGroup {
  return new FormGroup<OptionControls>({
    id: new FormControl<string | null>(option?.id ?? null),
    text: new FormControl(option?.text ?? '', {
      nonNullable: true,
    }),
    isCorrect: new FormControl(option?.isCorrect ?? false, { nonNullable: true }),
  });
}

export function createAcceptedAnswer(value = ''): FormControl<string> {
  return new FormControl(value, { nonNullable: true });
}

export function questionFormRequest(form: QuestionForm): QuestionSaveRequest | null {
  const values = form.getRawValue();
  if (
    values.subjectId === null ||
    values.difficulty === null ||
    values.marks === null ||
    !Number.isInteger(values.marks)
  ) {
    return null;
  }

  const base = {
    subjectId: values.subjectId,
    topic: values.topic.trim(),
    difficulty: values.difficulty,
    text: values.text.trim(),
    marks: values.marks,
  };

  switch (values.type) {
    case 'single':
    case 'multiple':
      return {
        ...base,
        type: values.type,
        options: values.options.map((option) => ({
          ...(option.id ? { id: option.id } : {}),
          text: option.text.trim(),
          isCorrect: option.isCorrect,
        })),
      };
    case 'truefalse':
      return typeof values.correctAnswer === 'boolean'
        ? { ...base, type: 'truefalse', correctAnswer: values.correctAnswer }
        : null;
    case 'text':
      return {
        ...base,
        type: 'text',
        acceptedAnswers: values.acceptedAnswers.map((answer) => answer.trim()),
        caseSensitive: values.caseSensitive,
      };
  }
}
