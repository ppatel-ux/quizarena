type ApiErrorKind = 'network' | 'http';

export interface ApiFieldError {
  readonly field: string;
  readonly message: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
    readonly kind: ApiErrorKind,
    readonly fieldErrors?: Readonly<Record<string, string>>,
    readonly details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isUncertainApiFailure(error: unknown): boolean {
  return !(error instanceof ApiError) || error.kind === 'network' || error.status >= 500;
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.kind === 'network') {
    return 'Unable to connect to the server. Check your connection and retry.';
  }
  return error instanceof Error ? error.message : fallback;
}

export function getListErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status >= 500 && error.kind !== 'network') {
    return 'The server is temporarily unavailable. Retry in a moment.';
  }
  return getApiErrorMessage(error, fallback);
}
