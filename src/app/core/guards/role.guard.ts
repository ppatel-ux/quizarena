import { inject } from '@angular/core';
import {
  CanActivateChildFn,
  CanMatchFn,
  Data,
  Router
} from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { UserRole } from '../models/auth.models';
import { getNavigationTarget } from '../routing/return-url';

// 	Prevent unauthorized route activation based on user role
export const roleGuard: CanMatchFn = async (route, segments) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.initialize();

  const state = auth.state();

  if (state.status !== 'authenticated') {
    return router.createUrlTree(['/login'], {
      queryParams: {
        returnUrl: getNavigationTarget(router, segments)
      }
    });
  }

  const allowedRoles = getAllowedRoles(route.data);

  if (!allowedRoles?.includes(state.user.role)) {
    return router.createUrlTree(['/no-access']);
  }

  return true;
};

// 	Prevent unauthorized child route activation based on user role
export const roleActivationGuard: CanActivateChildFn = async (
  child,
  state
) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  await auth.initialize();

  const authState = auth.state();

  if (authState.status !== 'authenticated') {
    return router.createUrlTree(['/login'], {
      queryParams: {
        returnUrl: state.url
      }
    });
  }

  let allowedRoles: UserRole[] | null = null;
// iterate through the route tree to find the first route with defined roles
  for (const route of child.pathFromRoot) {
    allowedRoles = getAllowedRoles(route.data) ?? allowedRoles;
  }

  if (!allowedRoles?.includes(authState.user.role)) {
    return router.createUrlTree(['/no-access']);
  }

  return true;
};

function getAllowedRoles(data: Data | undefined): UserRole[] | null {
  const configuredRoles: unknown = data?.['roles'];

  if (!Array.isArray(configuredRoles)) {
    return null;
  }

  const roles: UserRole[] = [];

  for (const role of configuredRoles) {
    if (!isUserRole(role)) {
      return null;
    }

    roles.push(role);
  }

  return roles.length > 0 ? roles : null;
}

function isUserRole(value: unknown): value is UserRole {
  return (
    value === UserRole.Admin ||
    value === UserRole.Teacher ||
    value === UserRole.Student
  );
}
