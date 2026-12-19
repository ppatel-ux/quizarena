import { Routes } from '@angular/router';

import { canDeactivateGuard } from '../../core/guards/can-deactivate.guard';

const loadTemporaryPage = () =>
  import('../../core/routing/temporary-route-page/temporary-route-page')
    .then(module => module.TemporaryRoutePage);

export const TEACHER_ROUTES: Routes = [
  {
    path: 'question-bank',
    title: 'Question bank | QuizArena',
    data: { title: 'Teacher question bank' },
    loadComponent: () =>
      import('./question-bank/question-bank-page').then(module => module.QuestionBankPage)
  },
  {
    path: 'question-bank/new',
    title: 'Create question | QuizArena',
    data: { title: 'Create question' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      import('./question-bank/question-editor-page').then(module => module.QuestionEditorPage)
  },
  {
    path: 'question-bank/:questionId/edit',
    title: 'Edit question | QuizArena',
    data: { title: 'Edit question' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      import('./question-bank/question-editor-page').then(module => module.QuestionEditorPage)
  },
  {
    path: 'exams',
    title: 'Exams | QuizArena',
    data: { title: 'Teacher exams' },
    loadComponent: () =>
      import('./exams/teacher-exams-page').then(module => module.TeacherExamsPage)
  },
  {
    path: 'exams/create',
    title: 'Create exam | QuizArena',
    data: { title: 'Create exam' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      import('./exams/exam-builder-page').then(module => module.ExamBuilderPage)
  },
  {
    path: 'exams/:examId/edit',
    title: 'Edit exam | QuizArena',
    data: { title: 'Edit exam' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      import('./exams/exam-builder-page').then(module => module.ExamBuilderPage)
  },
  {
    path: 'exams/:examId/results',
    title: 'Exam results | QuizArena',
    data: { title: 'Exam results' },
    loadComponent: loadTemporaryPage
  }
];
