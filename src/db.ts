import pg from 'pg';
import { config } from './config';

// BIGINT (identifiants, compteurs) -> number ; DATE -> « YYYY-MM-DD » (pas de décalage de fuseau)
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 5,
  connectionTimeoutMillis: 20_000, // laisse le temps à Neon de se réveiller
});

export type Db = Pick<pg.PoolClient, 'query'>;

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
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
