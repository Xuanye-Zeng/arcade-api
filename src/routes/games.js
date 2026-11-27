import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import {
  createRandomBoard,
  isGameComplete,
  isSunk,
  isValidShot,
  updateBoard
} from '@xuanye-zeng/arcade-core';
import { query, transaction } from '../db.js';
import { gameSummary, gameView, isPlayer } from '../game-view.js';
import { requireUser } from '../session.js';
import { idParam, shotBody, validate } from '../validate.js';

const games = new Hono();

const SUMMARY_COLUMNS = `
  g.id, g.status, g.player_one, g.player_two, g.turn, g.winner, g.created_at, g.updated_at,
  one.username as one_name, one.avatar is not null as one_avatar,
  two.username as two_name, two.avatar is not null as two_avatar`;

const FROM_GAMES = `
  from games g
  join users one on one.id = g.player_one
  left join users two on two.id = g.player_two`;

function notFound() {
  return new HTTPException(404, { message: 'There is no game with that id' });
}

async function findGame(id) {
  const [game] = await query(
    `select ${SUMMARY_COLUMNS}, g.board_one, g.board_two ${FROM_GAMES} where g.id = $1`,
    [id]
  );
  if (!game) return null;

  const [lastShot] = await query(
    'select player_id, x, y, result, sunk from shots where game_id = $1 order by id desc limit 1',
    [id]
  );
  return { game, lastShot };
}

games.get('/', async (c) => {
  const user = c.get('user');
  const userId = user?.id ?? null;

  const waiting = await query(
    `select ${SUMMARY_COLUMNS} ${FROM_GAMES}
     where g.status = 'waiting' and ($1::int is null or g.player_one <> $1)
     order by g.created_at desc
     limit 20`,
    [userId]
  );

  const mine = userId
    ? await query(
        `select ${SUMMARY_COLUMNS} ${FROM_GAMES}
         where $1 in (g.player_one, g.player_two)
         order by g.status = 'finished', g.updated_at desc
         limit 50`,
        [userId]
      )
    : [];

  // Anyone can look at a finished game, so the list offers a few.
  const finished = await query(
    `select ${SUMMARY_COLUMNS} ${FROM_GAMES}
     where g.status = 'finished'
     order by g.updated_at desc
     limit 10`
  );

  return c.json(
    {
      waiting: waiting.map(gameSummary),
      mine: mine.map(gameSummary),
      finished: finished.map(gameSummary)
    },
    200
  );
});

games.post('/', requireUser, async (c) => {
  const user = c.get('user');

  // Both fleets are placed now, on the server. The second player's board is
  // waiting for them when they join.
  const [{ id }] = await query(
    'insert into games (player_one, board_one, board_two) values ($1, $2, $3) returning id',
    [user.id, JSON.stringify(createRandomBoard()), JSON.stringify(createRandomBoard())]
  );

  const { game, lastShot } = await findGame(id);
  return c.json({ game: gameView(game, user.id, lastShot) }, 201);
});

games.get('/:id', validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const user = c.get('user');

  const found = await findGame(id);
  if (!found) throw notFound();
  const { game, lastShot } = found;

  if (game.status !== 'finished') {
    if (!user) {
      throw new HTTPException(401, { message: 'Log in to see a game that is still going' });
    }
    if (game.status === 'playing' && !isPlayer(game, user.id)) {
      throw new HTTPException(403, { message: 'Only the two players can see a game in progress' });
    }
  }

  return c.json({ game: gameView(game, user?.id ?? null, lastShot) }, 200);
});

games.post('/:id/players', requireUser, validate('param', idParam), async (c) => {
  const { id } = c.req.valid('param');
  const user = c.get('user');

  await transaction(async (db) => {
    // FOR UPDATE holds the row until COMMIT, so two people clicking Join at
    // the same moment can't both get the second seat.
    const { rows } = await db.query(
      'select status, player_one from games where id = $1 for update',
      [id]
    );
    const game = rows[0];

    if (!game) throw notFound();
    if (game.player_one === user.id) {
      throw new HTTPException(409, { message: "You can't join your own game" });
    }
    if (game.status !== 'waiting') {
      throw new HTTPException(409, { message: 'This game already has two players' });
    }

    // Whoever opened the game fires first.
    await db.query(
      `update games
       set player_two = $2, status = 'playing', turn = player_one, updated_at = now()
       where id = $1`,
      [id, user.id]
    );
  });

  const { game, lastShot } = await findGame(id);
  return c.json({ game: gameView(game, user.id, lastShot) }, 201);
});

games.post(
  '/:id/shots',
  requireUser,
  validate('param', idParam),
  validate('json', shotBody),
  async (c) => {
    const { id } = c.req.valid('param');
    const { x, y } = c.req.valid('json');
    const user = c.get('user');

    const shot = await transaction(async (db) => {
      const { rows } = await db.query('select * from games where id = $1 for update', [id]);
      const game = rows[0];

      if (!game) throw notFound();
      if (!isPlayer(game, user.id)) {
        throw new HTTPException(403, { message: "You aren't playing in this game" });
      }
      if (game.status === 'waiting') {
        throw new HTTPException(409, { message: 'Nobody has joined yet, so there is nothing to fire at' });
      }
      if (game.status === 'finished') {
        throw new HTTPException(409, { message: 'This game is already over' });
      }
      if (game.turn !== user.id) {
        throw new HTTPException(409, { message: "It's not your turn" });
      }

      const isOne = game.player_one === user.id;
      const opponent = isOne ? game.player_two : game.player_one;
      const target = isOne ? game.board_two : game.board_one;

      if (!isValidShot(target, x, y)) {
        throw new HTTPException(409, { message: 'You already fired at that square' });
      }

      const board = updateBoard(target, x, y);
      const { ship, shot: result } = board[y][x];
      const sunk = result === 'hit' && isSunk(board, ship) ? ship : null;
      const over = isGameComplete(board);

      await db.query(
        `update games
         set ${isOne ? 'board_two' : 'board_one'} = $2,
             status = $3, turn = $4, winner = $5, updated_at = now()
         where id = $1`,
        [
          id,
          JSON.stringify(board),
          over ? 'finished' : 'playing',
          over ? null : opponent,
          over ? user.id : null
        ]
      );
      await db.query(
        'insert into shots (game_id, player_id, x, y, result, sunk) values ($1, $2, $3, $4, $5, $6)',
        [id, user.id, x, y, result, sunk]
      );

      return { x, y, result, sunk, gameOver: over };
    });

    const { game, lastShot } = await findGame(id);
    return c.json({ shot, game: gameView(game, user.id, lastShot) }, 201);
  }
);

export default games;
