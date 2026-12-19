import { Routes } from '@angular/router';

import { canDeactivateGuard } from '../../core/guards/can-deactivate.guard';

const loadTemporaryPage = () =>
  import('../../core/routing/temporary-route-page/temporary-route-page').then(
    (module) => module.TemporaryRoutePage,
  );

export const STUDENT_ROUTES: Routes = [
  {
    path: 'exams',
    title: 'Exams | QuizArena',
    data: { title: 'Student exams' },
    loadComponent: () =>
      import('./assigned-exams/assigned-exams').then((module) => module.AssignedExams),
  },
  {
    path: 'exams/:examId/attempt',
    title: 'Exam attempt | QuizArena',
    data: { title: 'Student exam attempt' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      import('./exam-attempt/exam-attempt-page/exam-attempt-page').then(
        (module) => module.ExamAttemptPage,
      ),
  },
  {
    path: 'results/:attemptId',
    title: 'Exam result | QuizArena',
    loadComponent: () => import('./results/results-page').then((module) => module.ResultsPage),
  },
  {
    path: 'history',
    title: 'Exam history | QuizArena',
    data: { title: 'Student exam history' },
    loadComponent: loadTemporaryPage,
  },
];
