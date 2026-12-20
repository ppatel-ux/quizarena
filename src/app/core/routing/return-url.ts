import {
  PRIMARY_OUTLET,
  Router,
  UrlSegment,
} from '@angular/router';

import { UserRole } from '../models/auth.models';

const ROLE_DEFAULT_ROUTES: Readonly<Record<UserRole, string>> = {
  [UserRole.Admin]: '/admin/users',
  [UserRole.Teacher]: '/teacher/question-bank',
  [UserRole.Student]: '/student/exams',
};

export function getRoleDefaultRoute(role: UserRole): string {
  return ROLE_DEFAULT_ROUTES[role];
}

export function getRolePathPrefix(role: UserRole): string {
  return role;
}

export function getNavigationTarget(
  router: Router,
  segments: readonly UrlSegment[],
): string {
  const currentUrl = router.getCurrentNavigation()?.extractedUrl;
  if (currentUrl) {
    return router.serializeUrl(currentUrl);
  }

  return `/${segments.map((segment) => encodeURIComponent(segment.path)).join('/')}`;
}

export function getValidatedReturnUrl(
  router: Router,
  value: string | null,
  role: UserRole,
): string | null {
  if (
    !value ||
    value !== value.trim() ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    /[\u0000-\u001f]/.test(value)
  ) {
    return null;
  }

  try {
    const url = router.parseUrl(value);
    const primary = url.root.children[PRIMARY_OUTLET];
    const firstSegment = primary?.segments[0]?.path;

    return firstSegment === getRolePathPrefix(role)
      ? router.serializeUrl(url)
      : null;
  } catch {
    return null;
  }
}
