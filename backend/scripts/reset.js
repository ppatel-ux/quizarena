import { seedDatabase } from '../src/seed/seed.js';

const summary = seedDatabase();
console.log(
  `Fresh demo data written to data/db.json: ${summary.users} users, ${summary.classes} classes, ` +
    `${summary.questions} questions, ${summary.exams} exams, ${summary.attempts} attempts.`,
);
console.log('If the server is running, restart it so it loads the new data.');
