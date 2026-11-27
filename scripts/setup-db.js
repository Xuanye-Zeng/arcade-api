import { readFile } from 'node:fs/promises';
import pg from 'pg';

// The schema goes over Neon's direct connection. DATABASE_URL is the pooled
// one (PgBouncer in transaction mode), which Neon says not to use for schema
// changes. Without a second URL, as with a local Postgres, the normal one is fine.
const connectionString = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
}

const schema = await readFile(new URL('../db/schema.sql', import.meta.url), 'utf8');
const client = new pg.Client({ connectionString });

await client.connect();
try {
  await client.query(schema);
  console.log('Tables are ready.');
} finally {
  await client.end();
}
