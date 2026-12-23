import { from, map } from 'rxjs';
import { Routes } from '@angular/router';

import { canDeactivateGuard } from '../../core/guards/can-deactivate.guard';

export const TEACHER_ROUTES: Routes = [
  {
    path: 'question-bank',
    title: 'Question bank | QuizArena',
    data: { title: 'Teacher question bank' },
    loadComponent: () =>
      from(import('./question-bank/question-bank-page')).pipe(
        map((module) => module.QuestionBankPage),
      ),
  },
  {
    path: 'question-bank/new',
    title: 'Create question | QuizArena',
    data: { title: 'Create question' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      from(import('./question-bank/question-editor-page')).pipe(
        map((module) => module.QuestionEditorPage),
      ),
  },
  {
    path: 'question-bank/:questionId/edit',
    title: 'Edit question | QuizArena',
    data: { title: 'Edit question' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      from(import('./question-bank/question-editor-page')).pipe(
        map((module) => module.QuestionEditorPage),
      ),
  },
  {
    path: 'exams',
    title: 'Exams | QuizArena',
    data: { title: 'Teacher exams' },
    loadComponent: () =>
      from(import('./exams/teacher-exams-page')).pipe(map((module) => module.TeacherExamsPage)),
  },
  {
    path: 'exams/create',
    title: 'Create exam | QuizArena',
    data: { title: 'Create exam' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      from(import('./exams/exam-builder-page')).pipe(map((module) => module.ExamBuilderPage)),
  },
  {
    path: 'exams/:examId/edit',
    title: 'Edit exam | QuizArena',
    data: { title: 'Edit exam' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      from(import('./exams/exam-builder-page')).pipe(map((module) => module.ExamBuilderPage)),
  },
  {
    path: 'exams/:examId/results',
    title: 'Exam results | QuizArena',
    loadComponent: () =>
      from(import('./exams/exam-results-page')).pipe(map((module) => module.ExamResultsPage)),
  },
];
