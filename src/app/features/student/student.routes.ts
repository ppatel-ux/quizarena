import { from, map } from 'rxjs';
import { Routes } from '@angular/router';

import { canDeactivateGuard } from '../../core/guards/can-deactivate.guard';

export const STUDENT_ROUTES: Routes = [
  {
    path: 'exams',
    title: 'Exams | QuizArena',
    data: { title: 'Student exams' },
    loadComponent: () =>
      from(import('./assigned-exams/assigned-exams')).pipe(map((module) => module.AssignedExams)),
  },
  {
    path: 'exams/:examId/attempt',
    title: 'Exam attempt | QuizArena',
    data: { title: 'Student exam attempt' },
    canDeactivate: [canDeactivateGuard],
    loadComponent: () =>
      from(import('./exam-attempt/exam-attempt-page/exam-attempt-page')).pipe(
        map((module) => module.ExamAttemptPage),
      ),
  },
  {
    path: 'results/:attemptId',
    title: 'Exam result | QuizArena',
    loadComponent: () =>
      from(import('./results/results-page')).pipe(map((module) => module.ResultsPage)),
  },
  {
    path: 'history',
    title: 'Exam history | QuizArena',
    loadComponent: () =>
      from(import('./history/history-page')).pipe(map((module) => module.HistoryPage)),
  },
];
