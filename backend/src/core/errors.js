// Every error the API returns has the same JSON shape:
// { status, code, message, fieldErrors?, details? }

export class HttpError extends Error {
  constructor(status, code, message, { fieldErrors, details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.details = details;
  }

  toBody() {
    const body = { status: this.status, code: this.code, message: this.message };
    if (this.fieldErrors) body.fieldErrors = this.fieldErrors;
    if (this.details !== undefined) body.details = this.details;
    return body;
  }
}

export const httpErrors = {
  validation: (fieldErrors, message = 'Some fields are invalid. Fix them and try again.') =>
    new HttpError(400, 'VALIDATION_ERROR', message, { fieldErrors }),
  invalidQuery: (message) => new HttpError(400, 'INVALID_QUERY', message),
  unauthenticated: (message = 'Please log in to continue.') => new HttpError(401, 'UNAUTHENTICATED', message),
  forbidden: (message = 'You do not have permission to do this.') => new HttpError(403, 'FORBIDDEN', message),
  notFound: (what = 'Resource') => new HttpError(404, 'NOT_FOUND', `${what} not found.`),
  conflict: (code, message, extra) => new HttpError(409, code, message, extra),
  unprocessable: (code, message, extra) => new HttpError(422, code, message, extra),
};
