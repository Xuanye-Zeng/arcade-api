import test from 'node:test';
import assert from 'node:assert/strict';
import { createRandomBoard, updateBoard } from '@xuanye-zeng/arcade-core';
import { gameSummary, gameView } from '../src/game-view.js';

const ANN = 1;
const BOB = 2;
const CAT = 3;

function makeGame(overrides = {}) {
  return {
    id: 7,
    status: 'playing',
    player_one: ANN,
    player_two: BOB,
    one_name: 'ann',
    two_name: 'bob',
    one_avatar: false,
    two_avatar: true,
    board_one: createRandomBoard(() => 0.1),
    board_two: createRandomBoard(() => 0.7),
    turn: ANN,
    winner: null,
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-20T10:05:00Z',
    ...overrides
  };
}

const shipsOn = (board) => board.flat().filter((square) => square.ship !== null).length;

test('a player sees their own ships and none of the opponent ships', () => {
  const game = makeGame();
  const [ann, bob] = gameView(game, ANN).players;

  assert.equal(shipsOn(ann.board), 17);
  assert.equal(shipsOn(bob.board), 0);
});

test('shots on the opponent board come through, ships only once sunk', () => {
  const board = createRandomBoard(() => 0.7);
  const destroyer = [];
  board.forEach((row, y) =>
    row.forEach((square, x) => {
      if (square.ship === 'destroyer') destroyer.push([x, y]);
    })
  );
  const hitOnce = updateBoard(board, ...destroyer[0]);

  let bob = gameView(makeGame({ board_two: hitOnce }), ANN).players[1];
  assert.deepEqual(bob.board[destroyer[0][1]][destroyer[0][0]], { ship: null, shot: 'hit' });

  const sunk = updateBoard(hitOnce, ...destroyer[1]);
  bob = gameView(makeGame({ board_two: sunk }), ANN).players[1];
  assert.equal(shipsOn(bob.board), 2);
  assert.equal(bob.board[destroyer[1][1]][destroyer[1][0]].ship, 'destroyer');
});

test('someone outside the game gets no boards at all', () => {
  const view = gameView(makeGame({ status: 'waiting', player_two: null }), CAT);
  assert.equal(view.players.length, 1);
  assert.equal(view.players[0].board, null);
});

test('the empty seat of a waiting game never leaves the server', () => {
  const view = gameView(makeGame({ status: 'waiting', player_two: null }), ANN);
  assert.equal(view.players.length, 1);
  assert.equal(shipsOn(view.players[0].board), 17);
});

test('a finished game shows both fleets to anyone', () => {
  const view = gameView(makeGame({ status: 'finished', winner: BOB, turn: null }), null);
  assert.deepEqual(view.players.map((player) => shipsOn(player.board)), [17, 17]);
});

test('summaries leave the boards out', () => {
  const summary = gameSummary(makeGame());
  assert.equal(JSON.stringify(summary).includes('board'), false);
  assert.deepEqual(summary.players, [
    { id: ANN, username: 'ann', hasAvatar: false },
    { id: BOB, username: 'bob', hasAvatar: true }
  ]);
});
