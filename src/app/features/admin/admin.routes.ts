import { from, map } from 'rxjs';
import { Routes } from '@angular/router';

export const ADMIN_ROUTES: Routes = [
  {
    path: 'classes',
    title: 'Classes | QuizArena',
    loadComponent: () =>
      from(import('./classes/classes-page')).pipe(map((module) => module.ClassesPage)),
  },
  {
    path: 'users',
    title: 'Users | QuizArena',
    loadComponent: () => from(import('./users/users-page')).pipe(map((module) => module.UsersPage)),
  },
];
