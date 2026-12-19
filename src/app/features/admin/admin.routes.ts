import { Routes } from '@angular/router';

const loadTemporaryPage = () =>
  import('../../core/routing/temporary-route-page/temporary-route-page')
    .then(module => module.TemporaryRoutePage);

export const ADMIN_ROUTES: Routes = [
  {
    path: 'users',
    title: 'Users | QuizArena',
    loadComponent: () => import('./users/users-page').then(module => module.UsersPage)
  },
  {
    path: 'classes',
    title: 'Classes | QuizArena',
    data: { title: 'Admin classes' },
    loadComponent: loadTemporaryPage
  }
];
