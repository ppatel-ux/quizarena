import { UserRole } from '../../core/auth/models/auth.models';

interface RoleNavigationItem {
  readonly label: string;
  readonly path: string;
}

export const ROLE_LABELS: Readonly<Record<UserRole, string>> = {
  [UserRole.Admin]: 'Administrator',
  [UserRole.Teacher]: 'Teacher',
  [UserRole.Student]: 'Student'
};

export const ROLE_NAVIGATION = {
  [UserRole.Admin]: [
    { label: 'Users', path: '/admin/users' },
    { label: 'Classes', path: '/admin/classes' }
  ],
  [UserRole.Teacher]: [
    { label: 'Question Bank', path: '/teacher/question-bank' },
    { label: 'Exams', path: '/teacher/exams' }
  ],
  [UserRole.Student]: [
    { label: 'Assigned Exams', path: '/student/exams' },
    { label: 'Exam History', path: '/student/history' }
  ]
} as const satisfies Readonly<
  Record<UserRole, readonly RoleNavigationItem[]>
>;
