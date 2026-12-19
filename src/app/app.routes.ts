import { Routes } from '@angular/router';

import { UserRole } from './core/auth/models/auth.models';
import { AppShell } from './layouts/app-shell/app-shell';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import {
  roleActivationGuard,
  roleGuard
} from './core/guards/role.guard';

export const routes: Routes = [
  {
    path: 'login',
    title: 'Sign in | QuizArena',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login')
        .then(m => m.Login)
  },
  {
    path: 'no-access',
    title: 'No access | QuizArena',
    loadComponent: () =>
      import('./features/errors/no-access/no-access')
        .then(m => m.NoAccess)
  },
  {
    path: '',
    redirectTo: 'login',
    pathMatch: 'full'
  },
  {
    path: '',
    component: AppShell,
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      {
        path: 'admin',
        data: { roles: [UserRole.Admin] },
        canMatch: [roleGuard],
        canActivateChild: [roleActivationGuard],
        loadChildren: () =>
          import('./features/admin/admin.routes')
            .then(module => module.ADMIN_ROUTES)
      },
      {
        path: 'teacher',
        data: { roles: [UserRole.Teacher] },
        canMatch: [roleGuard],
        canActivateChild: [roleActivationGuard],
        loadChildren: () =>
          import('./features/teacher/teacher.routes')
            .then(module => module.TEACHER_ROUTES)
      },
      {
        path: 'student',
        data: { roles: [UserRole.Student] },
        canMatch: [roleGuard],
        canActivateChild: [roleActivationGuard],
        loadChildren: () =>
          import('./features/student/student.routes')
            .then(module => module.STUDENT_ROUTES)
      }
    ]
  },
  {
    path: '**',
    title: 'Page not found | QuizArena',
    loadComponent: () =>
      import('./features/errors/not-found/not-found')
        .then(module => module.NotFound)
  }
];