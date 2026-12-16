import { HttpError } from './errors.js';

export function requestLogger() {
  return (req, res, next) => {
    if (req.method === 'OPTIONS') return next();
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Math.round(Number(process.hrtime.bigint() - started) / 1e6);
      const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
      const who = req.user ? `  [${req.user.role} #${req.user.id}]` : '';
      const note = res.locals.simulatedFailure ? '  (simulated failure)' : '';
      console.log(`${time}  ${req.method.padEnd(6)} ${req.originalUrl}  ->  ${res.statusCode}  ${ms} ms${who}${note}`);
    });
    next();
  };
}

export function notFoundRoute(req, res) {
  res.status(404).json({
    status: 404,
    code: 'ROUTE_NOT_FOUND',
    message: `No endpoint matches ${req.method} ${req.originalUrl}. Check the method and path in the README.`,
  });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  if (error instanceof HttpError) return res.status(error.status).json(error.toBody());
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ status: 400, code: 'INVALID_JSON', message: 'The request body is not valid JSON.' });
  }
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'The request body is too large.' });
  }
  console.error(error);
  res.status(500).json({ status: 500, code: 'INTERNAL_ERROR', message: 'Unexpected server error. Check the server console.' });
}
