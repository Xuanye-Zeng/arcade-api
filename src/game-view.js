import { hideShips } from '@xuanye-zeng/arcade-core';

// Rows here come from the queries in routes/games.js, which join both players'
// usernames onto the game as one_name / two_name.

export function isPlayer(game, userId) {
  return userId !== null && (game.player_one === userId || game.player_two === userId);
}

function seats(game) {
  const list = [
    { id: game.player_one, username: game.one_name, hasAvatar: game.one_avatar, board: game.board_one }
  ];
  if (game.player_two !== null) {
    list.push({
      id: game.player_two,
      username: game.two_name,
      hasAvatar: game.two_avatar,
      board: game.board_two
    });
  }
  return list;
}

// Who gets to see what:
// - your own board, always in full
// - your opponent's board with the ships still afloat taken out
// - once the game is over, everything, for everyone
// - someone looking at a game they aren't in: no boards
function boardFor(seat, game, viewerId) {
  if (game.status === 'finished' || seat.id === viewerId) return seat.board;
  if (isPlayer(game, viewerId)) return hideShips(seat.board);
  return null;
}

export function gameSummary(game) {
  return {
    id: game.id,
    status: game.status,
    turn: game.turn,
    winner: game.winner,
    createdAt: game.created_at,
    updatedAt: game.updated_at,
    players: seats(game).map(({ id, username, hasAvatar }) => ({ id, username, hasAvatar }))
  };
}

// viewerId is null for a visitor who isn't logged in. The routes have already
// decided whether this viewer may see the game at all.
export function gameView(game, viewerId, lastShot = null) {
  return {
    ...gameSummary(game),
    players: seats(game).map((seat) => ({
      id: seat.id,
      username: seat.username,
      hasAvatar: seat.hasAvatar,
      board: boardFor(seat, game, viewerId)
    })),
    lastShot: lastShot && {
      by: lastShot.player_id,
      x: lastShot.x,
      y: lastShot.y,
      result: lastShot.result,
      sunk: lastShot.sunk
    }
  };
}
