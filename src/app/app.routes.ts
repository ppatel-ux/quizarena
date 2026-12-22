import { Routes } from '@angular/router';

import { UserRole } from './core/models/auth.models';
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
    canActivate: [guestGuard], // checks if user is already logged in, if yes redirects to dashboard and if not redirects to login page
    loadComponent: () =>
      import('./features/auth/login/login')
        .then(m => m.Login)
  },
  {
    path: 'no-access',
    title: 'No access | QuizArena',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/errors/no-access/no-access') // no access page is shown when user tries to access a route that they are not authorized to access based on their role
        .then(m => m.NoAccess)
  },
  {
    path: '',
    redirectTo: 'login', // default route is login page
    pathMatch: 'full'
  },
  {
    path: '',
    component: AppShell, // app shell is the main layout of the application, it contains the header, sidenav and footer
    canActivate: [authGuard], // checks if user is logged in, if not redirects to login page
    canActivateChild: [authGuard], // child router outlet is protected by auth guard, if user is not logged in, redirects to login page
    children: [
      {
        path: 'admin',
        data: { roles: [UserRole.Admin] },
        canMatch: [roleGuard], // checks if user has the required role to access the route, if not redirects to no access page
        canActivateChild: [roleActivationGuard], // child router outlet is protected by role activation guard, if user does not have the required role, redirects to no access page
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
    path: '**', // wildcard route for 404 page, should be the last route in the routes array
    title: 'Page not found | QuizArena',
    loadComponent: () =>
      import('./features/errors/not-found/not-found') // 404 page is shown when user tries to access a route that does not exist
        .then(module => module.NotFound)
  }
];
