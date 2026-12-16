import { hashPassword } from '../core/auth.js';
import { httpErrors } from '../core/errors.js';
import { booleanParam, listOfParam, matchesSearch, pageOf, sortItems, textParam } from '../core/listing.js';
import { nowIso } from '../core/time.js';
import { checkEmail, checkPassword, checkText, createValidator } from '../core/validation.js';
import { ROLES } from '../domain.js';

export function registerUserRoutes(router, { db, auth, views }) {
  const users = db.collection('users');
  const classes = db.collection('classes');
  const adminOnly = auth.requireRole('admin');

  function findUser(id) {
    const user = users.get(id);
    if (!user) throw httpErrors.notFound('User');
    return user;
  }

  function emailTaken(email, exceptId) {
    return users.some((user) => user.email === email && user.id !== exceptId);
  }

  router.get('/users', adminOnly, (req, res) => {
    const query = req.query;
    const roles = listOfParam(query, 'role', ROLES);
    const active = booleanParam(query, 'active');
    const classFilter = textParam(query, 'classId');
    if (classFilter && classFilter !== 'none' && !/^\d+$/.test(classFilter)) {
      throw httpErrors.invalidQuery('Query parameter "classId" must be a class id or "none".');
    }
    const search = textParam(query, 'q');

    const matches = users.filter(
      (user) =>
        (!roles.length || roles.includes(user.role)) &&
        (active === undefined || user.active === active) &&
        (!classFilter || (classFilter === 'none' ? !user.classId && user.role === 'student' : user.classId === Number(classFilter))) &&
        matchesSearch(search, [user.name, user.email]),
    );
    const sorted = sortItems(matches, query, {
      fields: {
        name: (user) => user.name,
        email: (user) => user.email,
        role: (user) => user.role,
        createdAt: (user) => user.createdAt,
      },
      defaultSort: 'name',
    });
    res.json(pageOf(sorted, query, views.userView, { defaultLimit: 10, maxLimit: 100 }));
  });

  router.get('/users/:id', adminOnly, (req, res) => {
    res.json(views.userView(findUser(req.params.id)));
  });

  router.post('/users', adminOnly, (req, res) => {
    const body = req.body ?? {};
    const v = createValidator();
    checkText(v, 'name', body.name, { label: 'Name', required: true, min: 2, max: 60 });
    checkEmail(v, 'email', body.email);
    checkPassword(v, 'password', body.password);
    v.check('role', body.role === 'teacher' || body.role === 'student', 'Role must be "teacher" or "student".');
    if (body.classId !== undefined && body.classId !== null) {
      if (body.role !== 'student') v.fail('classId', 'Only students belong to a class.');
      else v.check('classId', Boolean(classes.get(body.classId)) && Number.isInteger(body.classId), 'Choose an existing class.');
    }
    v.throwIfInvalid();

    const email = body.email.trim().toLowerCase();
    if (emailTaken(email)) {
      throw httpErrors.conflict('EMAIL_TAKEN', 'A user with this email already exists.', {
        fieldErrors: { email: 'This email is already used by another account.' },
      });
    }
    const user = users.insert({
      name: body.name.trim(),
      email,
      role: body.role,
      active: true,
      classId: body.role === 'student' ? (body.classId ?? null) : null,
      passwordHash: hashPassword(body.password),
      createdAt: nowIso(),
    });
    res.status(201).json(views.userView(user));
  });

  router.patch('/users/:id', adminOnly, (req, res) => {
    const user = findUser(req.params.id);
    const body = req.body ?? {};
    const v = createValidator();
    if (body.name !== undefined) checkText(v, 'name', body.name, { label: 'Name', required: true, min: 2, max: 60 });
    if (body.email !== undefined) checkEmail(v, 'email', body.email);
    if (body.role !== undefined && body.role !== user.role) v.fail('role', 'The role of an account cannot be changed.');
    if (body.classId !== undefined) v.fail('classId', 'Use POST /classes/:id/students to change a class.');
    v.throwIfInvalid();

    const email = body.email === undefined ? user.email : body.email.trim().toLowerCase();
    if (emailTaken(email, user.id)) {
      throw httpErrors.conflict('EMAIL_TAKEN', 'A user with this email already exists.', {
        fieldErrors: { email: 'This email is already used by another account.' },
      });
    }
    users.update(user.id, { name: body.name === undefined ? user.name : body.name.trim(), email });
    res.json(views.userView(user));
  });

  router.post('/users/:id/deactivate', adminOnly, (req, res) => {
    const user = findUser(req.params.id);
    if (user.role === 'admin') throw httpErrors.conflict('CANNOT_DEACTIVATE_ADMIN', 'Admin accounts cannot be deactivated.');
    if (user.active) users.update(user.id, { active: false });
    res.json(views.userView(user));
  });

  router.post('/users/:id/reactivate', adminOnly, (req, res) => {
    const user = findUser(req.params.id);
    if (!user.active) users.update(user.id, { active: true });
    res.json(views.userView(user));
  });
}
