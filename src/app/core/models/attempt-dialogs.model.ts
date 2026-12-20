export interface AttemptLeaveDialogData {
  readonly pendingChanges: boolean;
  readonly submissionUnconfirmed: boolean;
}

export type AttemptLeaveDialogResult = 'stay' | 'leave';

export interface AttemptSubmitDialogData {
  readonly answeredCount: number;
  readonly unansweredCount: number;
  readonly reviewCount: number;
}

export type AttemptSubmitDialogResult = 'cancel' | 'submit';
