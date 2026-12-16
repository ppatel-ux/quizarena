import { verifyPassword } from '../core/auth.js';
import { HttpError } from '../core/errors.js';
import { checkEmail, createValidator } from '../core/validation.js';

export function registerAuthRoutes(router, { db, auth, views }) {
  const users = db.collection('users');

  // There is no public sign-up: admins create teacher and student accounts.
  router.post('/auth/login', (req, res) => {
    const body = req.body ?? {};
    const v = createValidator();
    checkEmail(v, 'email', body.email);
    v.check('password', typeof body.password === 'string' && body.password.length > 0, 'Password is required.');
    v.throwIfInvalid();

    const user = users.find((candidate) => candidate.email === body.email.trim().toLowerCase());
    if (!user || !verifyPassword(body.password, user.passwordHash)) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    if (!user.active) {
      throw new HttpError(403, 'ACCOUNT_DEACTIVATED', 'Your account has been deactivated. Contact your administrator.');
    }
    res.json(auth.issueSession(user));
  });

  router.get('/auth/me', auth.requireAuth, (req, res) => {
    res.json(views.userView(req.user));
  });
}
