import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { logger } from 'hono/logger';
import auth from './routes/auth.js';
import games from './routes/games.js';
import users from './routes/users.js';
import { session } from './session.js';

// No CORS headers on purpose: only the SvelteKit server talks to this API,
// never a browser.
const app = new Hono();

app.use(logger());
app.use('/api/*', session);

app.get('/', (c) => {
  return c.json({ name: 'arcade-api', docs: 'https://github.com/Xuanye-Zeng/arcade-api#readme' }, 200);
});

app.route('/api/auth', auth);
app.route('/api/games', games);
app.route('/api/users', users);

app.notFound((c) => {
  return c.json({ error: `No route for ${c.req.method} ${c.req.path}` }, 404);
});

app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return c.json({ error: err.message }, err.status);
  }
  console.error(err);
  return c.json({ error: 'Something went wrong on the server' }, 500);
});

export default app;
