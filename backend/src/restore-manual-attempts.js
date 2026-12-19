// One-time upgrade for databases created before manual-only submission.
export function restoreManualAttempts(db) {
  const attempts = db.collection('attempts');
  const exams = db.collection('exams');
  const legacy = attempts.filter(attempt => attempt.status === 'auto-submitted');
  const archive = db.collection('archivedAutoSubmissions').all();
  let changed = false;

  for (const attempt of legacy) {
    archive.push(structuredClone(attempt));
    attempt.status = 'submitted';
    changed = true;
  }

  for (const archived of archive) {
    const active = attempts.get(archived.id);
    if (!active) {
      attempts.all().push({
        ...structuredClone(archived),
        status: 'submitted',
      });
      changed = true;
      continue;
    }
    if (active.status === 'in-progress' || active.status === 'auto-submitted') {
      Object.assign(active, structuredClone(archived), { status: 'submitted' });
      changed = true;
    }
  }

  for (const exam of exams.all()) {
    if (!exam.instructions?.includes('submitted automatically')) continue;
    exam.instructions = exam.instructions.replace(
      'Your answers are saved automatically, and the exam is submitted automatically when the time runs out.',
      'Submit the exam manually when you are finished.',
    );
    changed = true;
  }

  if (changed) db.save();
}
