import { map, switchMap } from 'rxjs';
import { inject } from '@angular/core';
import { CanActivateChildFn, CanMatchFn, Data, Router } from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { UserRole } from '../models/auth.models';
import { getNavigationTarget } from '../routing/return-url';

export const roleGuard: CanMatchFn = (route, segments) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.initialize().pipe(
    switchMap(() => auth.refreshCurrentUser()),
    map(() => {
      return checkRole(
        router,
        auth.currentUser()?.role ?? null,
        getAllowedRoles(route.data),
        getNavigationTarget(router, segments),
      );
    }),
  );
};

export const roleActivationGuard: CanActivateChildFn = (child, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.initialize().pipe(
    map(() => {
      // Child routes inherit the nearest valid role configuration.
      let allowedRoles: readonly unknown[] | null = null;
      for (const route of child.pathFromRoot) {
        allowedRoles = getAllowedRoles(route.data) ?? allowedRoles;
      }

      return checkRole(router, auth.currentUser()?.role ?? null, allowedRoles, state.url);
    }),
  );
};

function checkRole(
  router: Router,
  role: UserRole | null,
  allowedRoles: readonly unknown[] | null,
  returnUrl: string,
) {
  if (role === null) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl } });
  }
  return allowedRoles?.includes(role) ? true : router.createUrlTree(['/no-access']);
}

function getAllowedRoles(data: Data | undefined): readonly unknown[] | null {
  const roles: unknown = data?.['roles'];
  return Array.isArray(roles) ? roles : null;
}
