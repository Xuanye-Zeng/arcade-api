import bcrypt from 'bcrypt';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { query } from '../db.js';
import { endSession, requireUser, startSession, toAccount } from '../session.js';
import { loginBody, signupBody, validate } from '../validate.js';

// 10 rounds keeps login well under a second on Render's free instance.
const SALT_ROUNDS = 10;

const auth = new Hono();

auth.post('/signup', validate('json', signupBody), async (c) => {
  const { email, username, password } = c.req.valid('json');
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  try {
    const [user] = await query(
      `insert into users (email, username, password_hash)
       values ($1, $2, $3)
       returning id, email, username, false as has_avatar`,
      [email, username, passwordHash]
    );
    return c.json({ user: toAccount(user) }, 201);
  } catch (err) {
    // 23505 is Postgres refusing a duplicate on a unique column.
    if (err.code === '23505') {
      const message =
        err.constraint === 'users_email_key'
          ? 'An account with that email already exists'
          : 'That username is taken';
      throw new HTTPException(409, { message });
    }
    throw err;
  }
});

auth.post('/login', validate('json', loginBody), async (c) => {
  const { email, password } = c.req.valid('json');

  const [user] = await query(
    `select id, email, username, password_hash, avatar is not null as has_avatar
     from users where email = $1`,
    [email]
  );

  // Same answer for an unknown email and a wrong password.
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    throw new HTTPException(401, { message: 'Wrong email or password' });
  }

  const token = await startSession(user.id);
  return c.json({ token, user: toAccount(user) }, 200);
});

auth.post('/logout', requireUser, async (c) => {
  await endSession(c.get('token'));
  return c.json({ message: 'Logged out' }, 200);
});

auth.get('/me', requireUser, (c) => {
  return c.json({ user: c.get('user') }, 200);
});

export default auth;
