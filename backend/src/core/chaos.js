import { HttpError } from './errors.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Makes the local server behave like a real network: every request waits a random delay
 * and a share of requests fail with a 500. A failed request changes nothing on the server.
 *
 * For testing, send the header "X-Simulate-Error: <status>" (for example 500, 503, 403)
 * to force that error for one request.
 */
export function chaos({ enabled, minDelayMs, maxDelayMs, failRate }) {
  return async (req, res, next) => {
    if (req.method === 'OPTIONS') return next();

    if (enabled && maxDelayMs > 0) {
      await sleep(minDelayMs + Math.random() * (maxDelayMs - minDelayMs));
    }

    const forced = Number(req.get('x-simulate-error'));
    if (Number.isInteger(forced) && forced >= 400 && forced <= 599) {
      throw new HttpError(forced, 'SIMULATED_ERROR', `Simulated ${forced} error (requested with the X-Simulate-Error header).`);
    }

    if (enabled && Math.random() < failRate) {
      res.locals.simulatedFailure = true;
      throw new HttpError(500, 'SERVER_ERROR', 'The server had a temporary problem. Please try again.');
    }
    next();
  };
}
