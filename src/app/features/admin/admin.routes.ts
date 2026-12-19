import { Routes } from '@angular/router';

const loadTemporaryPage = () =>
  // loaded when user navigates to /admin/users or /admin/classes
  import('../../core/routing/temporary-route-page/temporary-route-page')
    .then(module => module.TemporaryRoutePage);

export const ADMIN_ROUTES: Routes = [
  {
    path: 'users',
    title: 'Users | QuizArena',
    data: { title: 'Admin users' },
    loadComponent: loadTemporaryPage
  },
  {
    path: 'classes',
    title: 'Classes | QuizArena',
    data: { title: 'Admin classes' },
    loadComponent: loadTemporaryPage
  }
];
