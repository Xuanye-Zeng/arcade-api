import { createHash, randomBytes } from 'node:crypto';
import { createMiddleware } from 'hono/factory';
import { HTTPException } from 'hono/http-exception';
import { query } from './db.js';

const SESSION_DAYS = 30;

// The SvelteKit server keeps the token in a cookie and sends it back as a
// Bearer header. Only a hash is stored here, so a copy of the sessions table
// can't be used to log in as anyone.
function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function toAccount(row) {
  return { id: row.id, email: row.email, username: row.username, hasAvatar: row.has_avatar };
}

export async function startSession(userId) {
  const token = randomBytes(32).toString('base64url');
  await query('delete from sessions where expires_at < now()');
  await query(
    `insert into sessions (token_hash, user_id, expires_at)
     values ($1, $2, now() + make_interval(days => $3))`,
    [hashToken(token), userId, SESSION_DAYS]
  );
  return token;
}

export async function endSession(token) {
  await query('delete from sessions where token_hash = $1', [hashToken(token)]);
}

// Runs on every /api request. Sets c.var.user when the token belongs to a live
// session and leaves it null otherwise; each route decides if that's enough.
export const session = createMiddleware(async (c, next) => {
  const header = c.req.header('Authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;

  c.set('token', token);
  c.set('user', null);

  if (token) {
    const rows = await query(
      `select u.id, u.email, u.username, u.avatar is not null as has_avatar
       from sessions s
       join users u on u.id = s.user_id
       where s.token_hash = $1 and s.expires_at > now()`,
      [hashToken(token)]
    );
    if (rows.length > 0) c.set('user', toAccount(rows[0]));
  }

  await next();
});

export const requireUser = createMiddleware(async (c, next) => {
  if (!c.get('user')) {
    throw new HTTPException(401, { message: 'You need to log in first' });
  }
  await next();
});
