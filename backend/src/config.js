import { readSettings } from './core/settings.js';

export const settings = readSettings({ port: 3001, tokenSecret: 'quizarena-local-dev-secret' });
