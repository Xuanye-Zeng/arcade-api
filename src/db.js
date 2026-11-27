import pg from 'pg';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.');
}

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 5
});

// Neon closes idle connections when the database scales down. The pool throws
// the dead client away and opens a new one on the next query; without this
// listener the error would crash the process instead.
pool.on('error', (err) => {
  console.error('Idle database connection closed:', err.message);
});

export async function query(text, params) {
  const result = await pool.query(text, params);
  return result.rows;
}

// Runs fn with one client inside BEGIN/COMMIT. Anything thrown inside rolls
// the whole thing back, including an HTTPException for a bad move.
export async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
