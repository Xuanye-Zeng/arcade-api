-- Every statement is safe to run again, so `npm run db:setup` can run on each
-- deploy without touching existing data.

create table if not exists users (
  id            serial primary key,
  email         text not null unique,
  username      text not null,
  password_hash text not null,
  avatar        bytea,
  avatar_type   text,
  created_at    timestamptz not null default now()
);

-- "Ann" and "ann" count as the same name.
create unique index if not exists users_username_key on users (lower(username));

create table if not exists sessions (
  token_hash text primary key,
  user_id    integer not null references users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_user_id_idx on sessions (user_id);

-- Both boards are created with the game, before anyone has joined, so they
-- live on the game row rather than on a per-player row.
create table if not exists games (
  id         serial primary key,
  status     text not null default 'waiting'
             check (status in ('waiting', 'playing', 'finished')),
  player_one integer not null references users (id),
  player_two integer references users (id),
  board_one  jsonb not null,
  board_two  jsonb not null,
  turn       integer references users (id),
  winner     integer references users (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (player_two is null or player_two <> player_one)
);

create index if not exists games_status_idx on games (status);
create index if not exists games_player_one_idx on games (player_one);
create index if not exists games_player_two_idx on games (player_two);

-- One row per shot. The boards already say what was hit; this keeps the order,
-- so the game page can say what the last shot was.
create table if not exists shots (
  id         serial primary key,
  game_id    integer not null references games (id) on delete cascade,
  player_id  integer not null references users (id),
  x          smallint not null check (x between 0 and 9),
  y          smallint not null check (y between 0 and 9),
  result     text not null check (result in ('hit', 'miss')),
  sunk       text,
  created_at timestamptz not null default now(),
  unique (game_id, player_id, x, y)
);
