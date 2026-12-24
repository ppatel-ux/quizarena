import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../src/app.js';
import { openDatabase } from '../src/core/db.js';
import { hashPassword } from '../src/core/auth.js';

test('draft exam times must be future and closing must follow opening', async (t) => {
  const password = 'test-password';
  const db = temporaryDb(t, {
    users: [{
      id: 1,
      active: true,
      role: 'teacher',
      email: 'teacher@example.test',
      name: 'Teacher',
      passwordHash: hashPassword(password),
    }],
  });
  const server = createApp({
    db,
    settings: { tokenSecret: 'test', tokenTtlMinutes: 10, chaos: { enabled: false } },
  }).app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');

  const baseUrl = `http://127.0.0.1:${server.address().port}/api`;
  const loginResponse = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'teacher@example.test', password }),
  });
  const { accessToken } = await loginResponse.json();

  async function createDraft(opensAt, closesAt) {
    return fetch(`${baseUrl}/exams`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ title: 'Schedule test', opensAt, closesAt }),
    });
  }

  const now = Date.now();
  const pastOpening = await createDraft(
    new Date(now - 60_000).toISOString(),
    new Date(now + 120_000).toISOString(),
  );
  assert.equal(pastOpening.status, 400);

  const closingBeforeOpening = await createDraft(
    new Date(now + 120_000).toISOString(),
    new Date(now + 60_000).toISOString(),
  );
  assert.equal(closingBeforeOpening.status, 400);

  const validWindow = await createDraft(
    new Date(now + 60_000).toISOString(),
    new Date(now + 120_000).toISOString(),
  );
  assert.equal(validWindow.status, 201);
});

function temporaryDb(t, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quiz-exam-window-'));
  const file = path.join(dir, 'db.json');
  fs.writeFileSync(file, JSON.stringify(data));
  t.after(() => {
    fs.unlinkSync(file);
    fs.rmdirSync(dir);
  });
  return openDatabase(file);
}
