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
