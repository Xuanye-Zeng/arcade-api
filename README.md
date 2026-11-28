# arcade-api

The backend for Battleship on [The Arcade](https://github.com/Xuanye-Zeng/arcade).
It's a Node server built with [Hono](https://hono.dev), with Postgres (hosted on
Neon) for storage. It handles accounts, sessions, and the whole state of every
game: where the ships are, whose turn it is, what each shot hit, and who won.

- **Live API:** https://arcade-api-3l63.onrender.com
- **The site that uses it:** https://arcade-cjec.onrender.com

The browser never talks to this API. Every request comes from the SvelteKit
server in the `arcade` repo, which keeps the session token in an httpOnly
cookie and passes it on as a Bearer header. That's also why there are no CORS
headers here.

The Battleship rules (placing ships, checking and recording shots, deciding
when a fleet is gone) come from
[`@xuanye-zeng/arcade-core`](https://www.npmjs.com/package/@xuanye-zeng/arcade-core),
the same package the frontend uses.

## Running it locally

```sh
npm install
npx neon@latest env pull   # writes both Neon URLs into .env (needs `neon login`)
npm run db:setup           # creates the tables; safe to run again
npm run dev                # http://localhost:3000, restarts on changes
npm test
```

Without the Neon CLI, copy `.env.example` to `.env` and paste the two
connection strings from the Neon dashboard. `neon.ts` is the Neon project
config the CLI reads; the server itself doesn't use it.

Needs Node 22 or newer (`--env-file-if-exists`).

| Variable | What it is |
| --- | --- |
| `DATABASE_URL` | Neon's pooled connection string (host ends in `-pooler`). The server uses it. |
| `DATABASE_URL_UNPOOLED` | The direct connection string. Only `npm run db:setup` uses it, since Neon advises against schema changes through the pooler. Falls back to `DATABASE_URL`. |
| `PORT` | Port to listen on. Render sets it; defaults to 3000. |

The server talks to Neon through node-postgres (`pg`) with a small pool, which
suits a long-running server like this one. Neon's serverless driver is meant
for edge and serverless functions.

## Deploying to Render

`render.yaml` describes the service: `npm ci && npm run db:setup` to build,
`npm start` to run, in the Ohio region because the database is in AWS
us-east-2. When you create it, fill in `DATABASE_URL` and
`DATABASE_URL_UNPOOLED`. The free plan sleeps after 15 minutes without
traffic, so the first request after that takes up to a minute.

## Data

Four tables, all in `db/schema.sql`:

- **users**: email (`UNIQUE`), username (unique ignoring case), bcrypt hash,
  and an optional avatar stored as a 100×100 WebP.
- **sessions**: the SHA-256 of each session token, its user, and when it
  expires (30 days). Logging out deletes the row.
- **games**: both players, both boards as `jsonb`, the status, whose turn it
  is, and the winner. Both boards are placed when the game is created, before
  anyone joins.
- **shots**: one row per shot, so the game can report the last move.

### Who sees which board

`src/game-view.js` decides what each response contains:

- Your own board comes back in full.
- Your opponent's board goes through `hideShips` first: every shot is there,
  but a ship's name only shows up once the whole ship is sunk.
- A finished game shows both boards to everyone, logged in or not.
- A logged-in user looking at someone else's waiting game sees the players
  but no boards.
- The board for the empty seat of a waiting game is never sent at all.

## Endpoints

All bodies are JSON unless noted. Every error has the same shape:

```json
{ "error": "It's not your turn" }
```

Routes marked **auth** need `Authorization: Bearer <token>` and answer `401`
without a valid one.

### Auth

#### `POST /api/auth/signup`

Creates an account. Doesn't log you in; call `/login` next.

```json
{ "email": "ann@example.com", "username": "ann", "password": "at least 8 chars" }
```

The email is trimmed and lowercased. Usernames are 3 to 20 letters, numbers,
`-` or `_`.

| Status | When |
| --- | --- |
| `201` | `{ "user": { "id", "email", "username", "hasAvatar" } }` |
| `400` | A field is missing or malformed |
| `409` | The email or the username is already taken |

#### `POST /api/auth/login`

```json
{ "email": "ann@example.com", "password": "..." }
```

| Status | When |
| --- | --- |
| `200` | `{ "token": "...", "user": { ... } }` |
| `400` | A field is missing or malformed |
| `401` | Wrong email or password (same message for both) |

#### `POST /api/auth/logout` (auth)

Deletes the session, so the token stops working everywhere.

| Status | When |
| --- | --- |
| `200` | `{ "message": "Logged out" }` |
| `401` | No valid session |

#### `GET /api/auth/me` (auth)

| Status | When |
| --- | --- |
| `200` | `{ "user": { "id", "email", "username", "hasAvatar" } }` |
| `401` | No valid session |

### Games

A game in a response looks like this:

```json
{
  "id": 12,
  "status": "playing",
  "turn": 3,
  "winner": null,
  "createdAt": "2026-11-20T18:02:11.000Z",
  "updatedAt": "2026-11-20T18:09:45.000Z",
  "players": [
    { "id": 3, "username": "ann", "hasAvatar": true, "board": [[{ "ship": "carrier", "shot": null }, "..."]] },
    { "id": 8, "username": "bob", "hasAvatar": false, "board": [[{ "ship": null, "shot": "miss" }, "..."]] }
  ],
  "lastShot": { "by": 8, "x": 4, "y": 2, "result": "miss", "sunk": null }
}
```

`status` is `waiting` (one player), `playing` or `finished`. `players` has
one entry while the game is waiting. `turn` and `winner` are user ids. In
list responses, `board` and `lastShot` are left out.

#### `GET /api/games`

Works with or without a session.

```json
{ "waiting": [ ... ], "mine": [ ... ], "finished": [ ... ] }
```

- `waiting`: games looking for a second player, not counting your own
- `mine`: every game you're in, finished ones last (empty when logged out)
- `finished`: the ten most recently finished games, which anyone can view

| Status | When |
| --- | --- |
| `200` | Always |

#### `POST /api/games` (auth)

Creates a game with both fleets placed at random. You're player one and you
fire first once someone joins. No body.

| Status | When |
| --- | --- |
| `201` | `{ "game": { ... } }` |
| `401` | Not logged in |

#### `GET /api/games/:id`

| Status | When |
| --- | --- |
| `200` | `{ "game": { ... } }`, with boards as described above |
| `400` | `:id` isn't a whole number |
| `401` | Not logged in and the game isn't finished |
| `403` | The game is in progress and you aren't one of the players |
| `404` | No game with that id |

#### `POST /api/games/:id/players` (auth)

Joins a waiting game as the second player. The game starts right away. No
body.

| Status | When |
| --- | --- |
| `201` | `{ "game": { ... } }` |
| `400` | `:id` isn't a whole number |
| `401` | Not logged in |
| `404` | No game with that id |
| `409` | It's your own game, or it already has two players |

#### `POST /api/games/:id/shots` (auth)

Fires at a square on your opponent's board. `x` is the column and `y` the row,
both 0 to 9.

```json
{ "x": 4, "y": 7 }
```

The game row is locked (`SELECT ... FOR UPDATE`) while the shot is checked and
recorded, so two requests can't both take the same turn.

| Status | When |
| --- | --- |
| `201` | `{ "shot": { "x", "y", "result": "hit", "sunk": "cruiser", "gameOver": false }, "game": { ... } }` |
| `400` | `x` or `y` is missing, not a whole number, or off the board |
| `401` | Not logged in |
| `403` | You aren't playing in this game |
| `404` | No game with that id |
| `409` | Nobody has joined yet, the game is over, it's not your turn, or you already fired there |

`sunk` is the name of the ship this shot finished off, or `null`.

### Users

#### `GET /api/users/:id/avatar`

The user's avatar as `image/webp`, 100×100.

| Status | When |
| --- | --- |
| `200` | The image |
| `400` | `:id` isn't a whole number |
| `404` | No such user, or they haven't uploaded one |

#### `PUT /api/users/:id/avatar` (auth)

`multipart/form-data` with one field, `avatar`: a PNG, JPEG, WebP or GIF up to
5 MB. It's cropped to a square, resized to 100×100 and re-encoded as WebP with
[sharp](https://sharp.pixelplumbing.com), which also rejects files that only
claim to be images.

| Status | When |
| --- | --- |
| `200` | `{ "user": { ..., "hasAvatar": true } }` |
| `400` | No file, wrong type, or not really an image |
| `401` | Not logged in |
| `403` | `:id` isn't you |
| `413` | Bigger than 5 MB |

### Anything else

Unknown routes answer `404`. Anything that throws unexpectedly is logged and
answered with `500` by `app.onError`, so a stack trace never reaches the
client.

## Layout

```
db/schema.sql          tables and indexes
scripts/setup-db.js    runs the schema (npm run db:setup)
src/
  index.js             starts the server
  app.js               routes, notFound, onError
  db.js                pg pool and a transaction helper
  session.js           tokens, the session middleware, requireUser
  validate.js          zod schemas for every body and param
  game-view.js         what each viewer is allowed to see
  routes/              auth, games, users
test/game-view.test.js
```
