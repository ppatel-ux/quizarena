import cors from 'cors';
import express from 'express';
import { createAttemptService } from './attempt-service.js';
import { createAuth } from './core/auth.js';
import { chaos } from './core/chaos.js';
import { errorHandler, notFoundRoute, requestLogger } from './core/http.js';
import { registerAttemptRoutes } from './features/attempts.js';
import { registerAuthRoutes } from './features/auth.js';
import { registerClassRoutes } from './features/classes.js';
import { registerExamRoutes } from './features/exams.js';
import { registerQuestionRoutes } from './features/questions.js';
import { registerUserRoutes } from './features/users.js';
import { createViews } from './views.js';

export function createApp({ db, settings }) {
  const views = createViews(db);
  const auth = createAuth({
    secret: settings.tokenSecret,
    ttlMinutes: settings.tokenTtlMinutes,
    users: db.collection('users'),
    toUserView: views.userView,
    isActive: (user) => user.active,
    publicPaths: ['/auth/login'],
  });
  const attemptService = createAttemptService(db);
  const context = { db, auth, views, attemptService };

  const api = express.Router();
  // Not affected by delays, failures or tokens.
  api.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

  api.use(chaos(settings.chaos));
  api.use(express.json({ limit: '1mb' }));
  api.use(auth.identify);

  registerAuthRoutes(api, context);
  registerUserRoutes(api, context);
  registerClassRoutes(api, context);
  registerQuestionRoutes(api, context);
  registerExamRoutes(api, context);
  registerAttemptRoutes(api, context);
  api.use(notFoundRoute);

  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: true, credentials: true }));
  app.use(requestLogger());
  app.get('/', (req, res) =>
    res.json({ name: 'QuizArena mock API', api: '/api', health: '/api/health', docs: 'See README.md' }),
  );
  app.use('/api', api);
  app.use(notFoundRoute);
  app.use(errorHandler);
  return { app, attemptService };
}
