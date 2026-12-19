import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/core/db.js';
import { hashPassword } from '../src/core/auth.js';
import { restoreManualAttempts } from '../src/restore-manual-attempts.js';

test('legacy auto-submitted attempts remain historical submissions and are archived once', t => {
  const db = temporaryDb(t, {
    exams: [{ id: 1, closesAt: new Date(Date.now() + 60000).toISOString() }],
    attempts: [
      { id: 1, examId: 1, status: 'auto-submitted', answers: {} },
      { id: 2, examId: 1, status: 'auto-submitted', answers: { 1: { value: false } } },
      { id: 3, examId: 1, status: 'submitted', answers: {} },
    ],
  });
  restoreManualAttempts(db);
  restoreManualAttempts(db);
  assert.equal(db.value('archivedAutoSubmissions').length, 2);
  const attempts = db.collection('attempts');
  assert.equal(attempts.get(1).status, 'submitted');
  assert.deepEqual(attempts.get(1).answers, {});
  assert.equal(attempts.get(2).status, 'submitted');
  assert.equal(attempts.get(2).answers[1].value, false);
  assert.equal(attempts.get(3).status, 'submitted');
});

function temporaryDb(t, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-test-'));
  const file = path.join(dir, 'db.json');
  fs.writeFileSync(file, JSON.stringify(data));
  t.after(() => { fs.unlinkSync(file); fs.rmdirSync(dir); });
  return openDatabase(file);
}

test('timer expiry, restart and reads never submit an exam', async t => {
  const users = ['student', 'teacher'].map((role, index) => ({
    id: index + 1, active: true, role, email: role + '@example.test',
    name: role, classId: 1, passwordHash: hashPassword('test-password'),
  }));
  const db = temporaryDb(t, {
    users, classes: [{ id: 1, name: 'Test' }],
    exams: [{
      id: 1, createdBy: 2, classIds: [1], status: 'published', title: 'Test',
      opensAt: new Date(Date.now() - 600000).toISOString(),
      closesAt: new Date(Date.now() + 600000).toISOString(),
      durationMinutes: 5, passPercentage: 50, totalMarks: 1,
      settings: { negativeMarking: { enabled: false, deduction: 0 } },
      snapshot: [{ questionId: 1, marks: 1, question: {
        id: 1, type: 'truefalse', text: 'Test', correctAnswer: false,
      } }],
    }],
    attempts: [{
      id: 1, studentId: 1, examId: 1, status: 'in-progress', answers: {},
      startedAt: new Date(Date.now() - 420000).toISOString(),
      expiresAt: new Date(Date.now() - 120000).toISOString(),
      questionOrder: [1], submittedAt: null, result: null,
    }],
  });
  restoreManualAttempts(db);
  const settings = { tokenSecret: 'test', tokenTtlMinutes: 10, chaos: { enabled: false } };
  const server = createApp({ db, settings }).app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  async function request(route, token, body, expected = 200) {
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/api' + route, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  }
  const login = async user => (await request('/auth/login', '', {
    email: user.email, password: 'test-password',
  })).accessToken;
  const student = await login(users[0]);
  const teacher = await login(users[1]);
  await request('/me/exams', student);
  await request('/exams/1/stats', teacher);
  await request('/exams/1/attempts', teacher);
  await request('/attempts/1/result', student, undefined, 409);
  const attempt = await request('/exams/1/start', student, {});
  assert.equal(attempt.remainingSeconds, 0);
  assert.equal(attempt.status, 'in-progress');
  assert.equal(attempt.submittedAt, null);
  const body = { answers: { 1: { value: false, markedForReview: true } } };
  const done = await request('/attempts/1/submit', student, body);
  assert.equal(done.status, 'submitted');
  assert.equal(db.value('attempts')[0].answers[1].value, false);
  await request('/attempts/1/submit', student, body, 409);
});
