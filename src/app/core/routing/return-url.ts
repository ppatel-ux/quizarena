import {
  PRIMARY_OUTLET,
  Router,
  UrlSegment,
  UrlTree
} from '@angular/router';

import { UserRole } from '../auth/models/auth.models';

export const ROLE_DEFAULT_ROUTES: Readonly<Record<UserRole, string>> = {
  [UserRole.Admin]: '/admin/users',
  [UserRole.Teacher]: '/teacher/question-bank',
  [UserRole.Student]: '/student/exams'
};

const ROLE_PATH_PREFIXES: Readonly<Record<UserRole, string>> = {
  [UserRole.Admin]: 'admin',
  [UserRole.Teacher]: 'teacher',
  [UserRole.Student]: 'student'
};

// 	Returns the default route for a given user role
export function getRoleDefaultRoute(role: UserRole): string {
  return ROLE_DEFAULT_ROUTES[role];
}

// 	Returns the path prefix for a given user role
export function getRolePathPrefix(role: UserRole): string {
  return ROLE_PATH_PREFIXES[role];
}
// 	Returns the navigation target for a given set of URL segments
export function getNavigationTarget(
  router: Router,
  segments: UrlSegment[]
): string {
  const navigationUrl =
    router.getCurrentNavigation()?.extractedUrl;

  if (navigationUrl) {
    return router.serializeUrl(navigationUrl);
  }

  return `/${segments
    .map(segment => encodeURIComponent(segment.path))
    .join('/')}`;
}

export function getValidatedReturnUrl(
  router: Router,
  value: string | null,
  role: UserRole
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

  let tree: UrlTree;

  try {
    tree = router.parseUrl(value);
  } catch {
    return null;
  }

  const outlets = Object.keys(tree.root.children);

  if (outlets.some(outlet => outlet !== PRIMARY_OUTLET)) {
    return null;
  }

  const primary = tree.root.children[PRIMARY_OUTLET];

  if (
    !primary ||
    primary.children &&
      Object.keys(primary.children).length > 0 ||
    primary.segments.some(
      segment => Object.keys(segment.parameters).length > 0
    )
  ) {
    return null;
  }

  const segments = primary.segments.map(segment => segment.path);

  if (!isApprovedDestination(segments, role)) {
    return null;
  }

  return router.serializeUrl(tree);
}

function isApprovedDestination(
  segments: string[],
  role: UserRole
): boolean {
  switch (role) {
    case UserRole.Admin:
      return (
        segments.length === 2 &&
        segments[0] === 'admin' &&
        (segments[1] === 'users' || segments[1] === 'classes')
      );

    case UserRole.Teacher:
      if (
        segments.length === 2 &&
        segments[0] === 'teacher' &&
        (segments[1] === 'question-bank' || segments[1] === 'exams')
      ) {
        return true;
      }

      if (
        segments.length === 3 &&
        segments[0] === 'teacher' &&
        segments[1] === 'exams' &&
        segments[2] === 'create'
      ) {
        return true;
      }

      return (
        segments.length === 4 &&
        segments[0] === 'teacher' &&
        segments[1] === 'exams' &&
        isPositiveInteger(segments[2]) &&
        (segments[3] === 'edit' || segments[3] === 'results')
      );

    case UserRole.Student:
      if (
        segments.length === 2 &&
        segments[0] === 'student' &&
        (segments[1] === 'exams' || segments[1] === 'history')
      ) {
        return true;
      }

      if (
        segments.length === 4 &&
        segments[0] === 'student' &&
        segments[1] === 'exams' &&
        isPositiveInteger(segments[2]) &&
        segments[3] === 'attempt'
      ) {
        return true;
      }

      return (
        segments.length === 3 &&
        segments[0] === 'student' &&
        segments[1] === 'results' &&
        isPositiveInteger(segments[2])
      );
  }

  return false;
}

function isPositiveInteger(value: string): boolean {
  return /^[1-9]\d*$/.test(value);
}
