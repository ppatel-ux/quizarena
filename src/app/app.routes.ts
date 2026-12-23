import { from, map } from 'rxjs';
import { Routes } from '@angular/router';

import { UserRole } from './core/models/auth.models';
import { AppShell } from './layouts/app-shell/app-shell';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { roleActivationGuard, roleGuard } from './core/guards/role.guard';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in | QuizArena',
    canActivate: [guestGuard], // checks if user is already logged in, if yes redirects to dashboard and if not redirects to login page
    loadComponent: () =>
      from(import('./features/auth/login/login')).pipe(map((module) => module.Login)),
  },
  {
    path: 'no-access',
    title: 'No access | QuizArena',
    canActivate: [authGuard],
    loadComponent: () =>
      from(import('./features/errors/no-access/no-access')).pipe(map((module) => module.NoAccess)),
  },
  {
    path: '',
    redirectTo: 'login', // default route is login page
    pathMatch: 'full',
  },
  {
    path: '',
    component: AppShell, // Shared top navigation and content layout for Admin, Teacher and Student.
    canActivate: [authGuard], // checks if user is logged in, if not redirects to login page
    children: [
      {
        path: 'admin',
        data: { roles: [UserRole.Admin] },
        canMatch: [roleGuard], // checks if user has the required role to access the route, if not redirects to no access page
        canActivateChild: [roleActivationGuard], // child router outlet is protected by role activation guard, if user does not have the required role, redirects to no access page
        loadChildren: () =>
          from(import('./features/admin/admin.routes')).pipe(map((module) => module.ADMIN_ROUTES)),
      },
      {
        path: 'teacher',
        data: { roles: [UserRole.Teacher] },
        canMatch: [roleGuard],
        canActivateChild: [roleActivationGuard],
        loadChildren: () =>
          from(import('./features/teacher/teacher.routes')).pipe(
            map((module) => module.TEACHER_ROUTES),
          ),
      },
      {
        path: 'student',
        data: { roles: [UserRole.Student] },
        canMatch: [roleGuard],
        canActivateChild: [roleActivationGuard],
        loadChildren: () =>
          from(import('./features/student/student.routes')).pipe(
            map((module) => module.STUDENT_ROUTES),
          ),
      },
    ],
  },
  {
    path: '**', // wildcard route for 404 page, should be the last route in the routes array
    title: 'Page not found | QuizArena',
    loadComponent: () =>
      from(import('./features/errors/not-found/not-found')).pipe(map((module) => module.NotFound)),
  },
];
