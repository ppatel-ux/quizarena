import { Routes } from '@angular/router';

export const ADMIN_ROUTES: Routes = [
  {
    path: 'classes',
    title: 'Classes | QuizArena',
    loadComponent: () => import('./classes/classes-page').then((module) => module.ClassesPage),
  },
  {
    path: 'users',
    title: 'Users | QuizArena',
    loadComponent: () => import('./users/users-page').then((module) => module.UsersPage),
  },
];
