import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';

const migrationId = '001_auth';
const migrationFile = new URL('../../migrations/001_auth.sql', import.meta.url);
const advisoryLockId = '721348109224';

export async function runMigrations(pool: Pool): Promise<void> {
  const sql = await readFile(fileURLToPath(migrationFile), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1::bigint)', [advisoryLockId]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const existing = await client.query<{ id: string }>(
      'SELECT id FROM schema_migrations WHERE id = $1',
      [migrationId],
    );
    if (existing.rowCount) return;

    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [migrationId]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock($1::bigint)', [advisoryLockId]);
    } finally {
      client.release();
    }
  }
}
