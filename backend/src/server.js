import fs from 'node:fs';
import { createApp } from './app.js';
import { settings } from './config.js';
import { openDatabase } from './core/db.js';
import { DB_FILE } from './paths.js';
import { DEMO_PASSWORD, seedDatabase } from './seed/seed.js';

if (!fs.existsSync(DB_FILE)) {
  console.log('No data/db.json yet. Creating demo data...');
  seedDatabase();
}

let db;
try {
  db = openDatabase(DB_FILE);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const { app, attemptService } = createApp({ db, settings });

// Finish attempts whose time ran out, even if the student never comes back.
const finished = attemptService.sweep();
setInterval(() => attemptService.sweep(), 10_000).unref();

const server = app.listen(settings.port, () => {
  const base = `http://localhost:${settings.port}`;
  const { chaos } = settings;
  const chaosLine = chaos.enabled
    ? `on (${chaos.minDelayMs}-${chaos.maxDelayMs} ms delay, ${(chaos.failRate * 100).toFixed(1)}% random failures)`
    : 'off (instant responses, no random failures)';
  const users = db.collection('users').all();
  const line = (email, note) => {
    const user = users.find((item) => item.email === email);
    return user ? `  ${user.role.padEnd(8)} ${user.email.padEnd(26)} ${note}` : null;
  };

  console.log(
    [
      '',
      'QuizArena mock API is running',
      `  API          ${base}/api`,
      `  Health       ${base}/api/health`,
      `  Chaos        ${chaosLine}`,
      `  Token life   ${settings.tokenTtlMinutes} minutes`,
      '  Data         data/db.json  (stop the server, then "npm run reset" for fresh data)',
      finished ? `  Auto-submitted ${finished} attempt(s) whose time ran out while the server was off.` : null,
      '',
      `Demo accounts (password for all: ${DEMO_PASSWORD})`,
      line('admin@quizarena.test', 'manages users and classes'),
      line('meera@quizarena.test', 'teaches Class 10-A and 10-B, owns most exams'),
      line('rohan@quizarena.test', 'Class 10-A, has open, upcoming and finished exams'),
      '  More accounts are listed in README.md',
      '',
    ]
      .filter((entry) => entry !== null)
      .join('\n'),
  );
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${settings.port} is already in use. Stop the other server or run: npm start -- --port=3006`);
    process.exit(1);
  }
  throw error;
});
