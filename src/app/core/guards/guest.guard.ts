import { map } from 'rxjs';
import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from '../auth/auth.service';
import { getRoleDefaultRoute, getValidatedReturnUrl } from '../routing/return-url';
// 	Prevent unnecessary login-page access
export const guestGuard: CanActivateFn = (route) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  return auth.initialize().pipe(
    map(() => {
      const state = auth.state();

      if (state.status !== 'authenticated') {
        return true;
      }

      const destination =
        getValidatedReturnUrl(router, route.queryParamMap.get('returnUrl'), state.user.role) ??
        getRoleDefaultRoute(state.user.role);

      return router.parseUrl(destination);
    }),
  );
};
