import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  passwordHash?: string;
  emailVerifiedAt: Date | null;
  createdAt: Date;
}

export interface AuthRepository {
  registerOrRotateVerification(input: {
    email: string;
    displayName: string;
    passwordHash: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<boolean>;
  consumeVerificationToken(tokenHash: string): Promise<AuthUser | null>;
  findUserByEmail(email: string): Promise<AuthUser | null>;
  createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void>;
  findSession(tokenHash: string): Promise<AuthUser | null>;
  deleteSession(tokenHash: string): Promise<void>;
}

type UserRow = {
  id: string;
  email: string;
  display_name: string;
  password_hash?: string;
  email_verified_at: Date | null;
  created_at: Date;
};

function mapUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    ...(row.password_hash === undefined ? {} : { passwordHash: row.password_hash }),
    emailVerifiedAt: row.email_verified_at,
    createdAt: row.created_at,
  };
}

export class PostgresAuthRepository implements AuthRepository {
  constructor(private readonly pool: Pool) {}

  async registerOrRotateVerification(input: {
    email: string;
    displayName: string;
    passwordHash: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<boolean> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM email_verification_tokens WHERE expires_at <= now()');
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (id, email, display_name, password_hash)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [randomUUID(), input.email, input.displayName, input.passwordHash],
      );

      let userId = inserted.rows[0]?.id;
      if (!userId) {
        const existing = await client.query<{ id: string; email_verified_at: Date | null }>(
          'SELECT id, email_verified_at FROM users WHERE lower(email) = $1 FOR UPDATE',
          [input.email],
        );
        const user = existing.rows[0];
        if (!user || user.email_verified_at) {
          await client.query('COMMIT');
          return false;
        }
        userId = user.id;
        await client.query('DELETE FROM email_verification_tokens WHERE user_id = $1', [userId]);
      }

      await client.query(
        `INSERT INTO email_verification_tokens (token_hash, user_id, expires_at)
         VALUES ($1, $2, $3)`,
        [input.tokenHash, userId, input.expiresAt],
      );
      await client.query('COMMIT');
      return true;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async consumeVerificationToken(tokenHash: string): Promise<AuthUser | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const consumed = await client.query<{ user_id: string }>(
        `DELETE FROM email_verification_tokens
         WHERE token_hash = $1 AND expires_at > now()
         RETURNING user_id`,
        [tokenHash],
      );
      const userId = consumed.rows[0]?.user_id;
      if (!userId) {
        await client.query('COMMIT');
        return null;
      }
      const verified = await client.query<UserRow>(
        `UPDATE users
         SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now()
         WHERE id = $1
         RETURNING id, email, display_name, email_verified_at, created_at`,
        [userId],
      );
      await client.query('COMMIT');
      const row = verified.rows[0];
      return row ? mapUser(row) : null;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async findUserByEmail(email: string): Promise<AuthUser | null> {
    const result = await this.pool.query<UserRow>(
      `SELECT id, email, display_name, password_hash, email_verified_at, created_at
       FROM users WHERE lower(email) = $1`,
      [email],
    );
    const row = result.rows[0];
    return row ? mapUser(row) : null;
  }

  async createSession(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE expires_at <= now()');
    await this.pool.query(
      'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)',
      [tokenHash, userId, expiresAt],
    );
  }

  async findSession(tokenHash: string): Promise<AuthUser | null> {
    const result = await this.pool.query<UserRow>(
      `UPDATE sessions AS s
       SET last_seen_at = now()
       FROM users AS u
       WHERE s.user_id = u.id
         AND s.token_hash = $1
         AND s.expires_at > now()
         AND u.email_verified_at IS NOT NULL
       RETURNING u.id, u.email, u.display_name, u.email_verified_at, u.created_at`,
      [tokenHash],
    );
    const row = result.rows[0];
    return row ? mapUser(row) : null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }
}
