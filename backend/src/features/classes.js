import { httpErrors } from '../core/errors.js';
import { matchesSearch, pageOf, sortItems, textParam } from '../core/listing.js';
import { nowIso } from '../core/time.js';
import { checkText, createValidator } from '../core/validation.js';

export function registerClassRoutes(router, { db, auth, views }) {
  const users = db.collection('users');
  const classes = db.collection('classes');
  const exams = db.collection('exams');
  const adminOnly = auth.requireRole('admin');
  const staff = auth.requireRole('admin', 'teacher');

  function findClass(id) {
    const found = classes.get(id);
    if (!found) throw httpErrors.notFound('Class');
    return found;
  }

  function readClass(body, existing) {
    const v = createValidator();
    const name = body.name === undefined && existing ? existing.name : body.name;
    checkText(v, 'name', name, { label: 'Class name', required: true, min: 2, max: 40 });
    const teacherIds = body.teacherIds === undefined ? (existing?.teacherIds ?? []) : body.teacherIds;
    if (!Array.isArray(teacherIds) || teacherIds.some((id) => !Number.isInteger(id))) {
      v.fail('teacherIds', 'Teachers must be a list of user ids.');
    } else if (new Set(teacherIds).size !== teacherIds.length) {
      v.fail('teacherIds', 'A teacher is listed twice.');
    } else if (teacherIds.some((id) => users.get(id)?.role !== 'teacher')) {
      v.fail('teacherIds', 'Every id in teacherIds must belong to a teacher.');
    }
    v.throwIfInvalid();

    const clean = name.trim();
    if (classes.some((other) => other.name.toLowerCase() === clean.toLowerCase() && other.id !== existing?.id)) {
      throw httpErrors.conflict('CLASS_NAME_TAKEN', 'A class with this name already exists.', {
        fieldErrors: { name: 'This class name is already used.' },
      });
    }
    return { name: clean, teacherIds };
  }

  router.get('/classes', staff, (req, res) => {
    const search = textParam(req.query, 'q');
    const visible = classes.filter(
      (found) => (req.user.role === 'admin' || found.teacherIds.includes(req.user.id)) && matchesSearch(search, [found.name]),
    );
    const sorted = sortItems(visible, req.query, {
      fields: { name: (found) => found.name, createdAt: (found) => found.createdAt },
      defaultSort: 'name',
    });
    res.json(pageOf(sorted, req.query, views.classView, { defaultLimit: 50, maxLimit: 100 }));
  });

  router.get('/classes/:id', staff, (req, res) => {
    const found = findClass(req.params.id);
    if (req.user.role === 'teacher' && !found.teacherIds.includes(req.user.id)) {
      throw httpErrors.forbidden('You do not teach this class.');
    }
    res.json(views.classDetail(found));
  });

  router.post('/classes', adminOnly, (req, res) => {
    const created = classes.insert({ ...readClass(req.body ?? {}), createdAt: nowIso() });
    res.status(201).json(views.classDetail(created));
  });

  router.patch('/classes/:id', adminOnly, (req, res) => {
    const found = findClass(req.params.id);
    classes.update(found.id, readClass(req.body ?? {}, found));
    res.json(views.classDetail(found));
  });

  router.delete('/classes/:id', adminOnly, (req, res) => {
    const found = findClass(req.params.id);
    const students = users.filter((user) => user.role === 'student' && user.classId === found.id).length;
    if (students) {
      throw httpErrors.conflict('CLASS_NOT_EMPTY', `Remove the ${students} student(s) from this class before deleting it.`, {
        details: { students },
      });
    }
    const used = exams.filter((exam) => exam.classIds.includes(found.id));
    if (used.length) {
      throw httpErrors.conflict('CLASS_IN_USE', 'This class has exams assigned to it and cannot be deleted.', {
        details: { exams: used.map((exam) => ({ id: exam.id, title: exam.title })) },
      });
    }
    classes.remove(found.id);
    res.status(204).end();
  });

  // A student belongs to one class at a time.
  router.post('/classes/:id/students', adminOnly, (req, res) => {
    const found = findClass(req.params.id);
    const studentId = req.body?.studentId;
    const student = Number.isInteger(studentId) ? users.get(studentId) : undefined;
    if (!student || student.role !== 'student') {
      throw httpErrors.validation({ studentId: 'Send the id of a student account.' });
    }
    if (student.classId && student.classId !== found.id) {
      const current = classes.get(student.classId);
      throw httpErrors.conflict(
        'STUDENT_IN_ANOTHER_CLASS',
        `${student.name} is already in ${current?.name ?? 'another class'}. Remove them from that class first.`,
        { details: { currentClass: current ? { id: current.id, name: current.name } : null } },
      );
    }
    if (student.classId !== found.id) users.update(student.id, { classId: found.id });
    res.json(views.classDetail(found));
  });

  router.delete('/classes/:id/students/:studentId', adminOnly, (req, res) => {
    const found = findClass(req.params.id);
    const student = users.get(req.params.studentId);
    if (!student || student.role !== 'student' || student.classId !== found.id) {
      throw httpErrors.notFound('Student in this class');
    }
    users.update(student.id, { classId: null });
    res.json(views.classDetail(found));
  });
}
