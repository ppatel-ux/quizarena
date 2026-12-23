import { inject } from '@angular/core';
import { CanActivateChildFn, CanMatchFn, Data, Router } from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { UserRole } from '../models/auth.models';
import { getNavigationTarget } from '../routing/return-url';

export const roleGuard: CanMatchFn = async (route, segments) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialize();

  return checkRole(router, auth.role(), getAllowedRoles(route.data), getNavigationTarget(router, segments));
};

export const roleActivationGuard: CanActivateChildFn = async (child, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialize();

  // Child routes inherit the nearest valid role configuration.
  let allowedRoles: UserRole[] | null = null;
  for (const route of child.pathFromRoot) {
    allowedRoles = getAllowedRoles(route.data) ?? allowedRoles;
  }

  return checkRole(router, auth.role(), allowedRoles, state.url);
};

function checkRole(
  router: Router,
  role: UserRole | null,
  allowedRoles: UserRole[] | null,
  returnUrl: string,
) {
  if (role === null) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl } });
  }
  return allowedRoles?.includes(role) ? true : router.createUrlTree(['/no-access']);
}

function getAllowedRoles(data: Data | undefined): UserRole[] | null {
  const roles: unknown = data?.['roles'];
  return Array.isArray(roles) && roles.length > 0 && roles.every(isUserRole) ? roles : null;
}

function isUserRole(value: unknown): value is UserRole {
  return value === UserRole.Admin || value === UserRole.Teacher || value === UserRole.Student;
}
