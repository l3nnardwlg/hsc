import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Pool } from 'pg';
import { buildApp } from './app.js';
import { parseConfig } from './config.js';
import type { AuthRepository, AuthUser } from './db/auth-repository.js';
import type { VerificationMailer } from './email.js';
import { hashToken } from './security.js';

const origin = 'http://localhost:3000';

class MemoryAuthRepository implements AuthRepository {
  user: AuthUser & { passwordHash: string } | null = null;
  verificationHash: string | null = null;
  sessionHash: string | null = null;
  sessionExpiry: Date | null = null;

  async registerOrRotateVerification(input: {
    email: string;
    displayName: string;
    passwordHash: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<boolean> {
    if (this.user?.emailVerifiedAt) return false;
    this.user ??= {
      id: '18bdb2ea-80f9-48c6-8936-07d17c672226',
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      emailVerifiedAt: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };
    this.verificationHash = input.tokenHash;
    return true;
  }

  async consumeVerificationToken(tokenHash: string): Promise<AuthUser | null> {
    if (!this.user || this.verificationHash !== tokenHash) return null;
    this.verificationHash = null;
    this.user.emailVerifiedAt = new Date();
    return this.user;
  }

  async findUserByEmail(email: string): Promise<AuthUser | null> {
    return this.user?.email === email ? this.user : null;
  }

  async createSession(_userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    this.sessionHash = tokenHash;
    this.sessionExpiry = expiresAt;
  }

  async findSession(tokenHash: string): Promise<AuthUser | null> {
    if (
      this.sessionHash !== tokenHash ||
      !this.sessionExpiry ||
      this.sessionExpiry.getTime() <= Date.now() ||
      !this.user?.emailVerifiedAt
    ) {
      return null;
    }
    return this.user;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    if (this.sessionHash === tokenHash) this.sessionHash = null;
  }
}

test('registration, email verification, login, current session, and logout', async (t) => {
  const config = parseConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: origin,
    DATABASE_URL: 'postgres://localhost/hsc',
    REGISTRATION_ENABLED: 'true',
    SMTP_HOST: 'smtp.example',
    SMTP_USER: 'user',
    SMTP_PASS: 'password',
    SMTP_FROM: 'HSC <no-reply@example.com>',
  });
  const repository = new MemoryAuthRepository();
  let verificationUrl = '';
  const mailer: VerificationMailer = {
    async sendVerification(_email, _displayName, url) {
      verificationUrl = url;
    },
  };
  const pool = {
    async query() {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    },
  } as unknown as Pool;
  const app = await buildApp({ config, pool, repository, mailer });
  t.after(() => app.close());

  assert.equal((await app.inject({ method: 'GET', url: '/health' })).statusCode, 200);
  assert.equal((await app.inject({ method: 'GET', url: '/ready' })).statusCode, 200);

  const denied = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    payload: {
      email: 'person@example.com',
      displayName: 'Test Person',
      password: 'a-long-test-password',
    },
  });
  assert.equal(denied.statusCode, 403);
  assert.deepEqual(Object.keys(denied.json()).sort(), ['code', 'message']);

  const registration = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register',
    headers: { origin },
    payload: {
      email: 'Person@Example.com',
      displayName: 'Test Person',
      password: 'a-long-test-password',
    },
  });
  assert.equal(registration.statusCode, 202);
  assert.equal(repository.user?.email, 'person@example.com');
  assert.ok(verificationUrl.startsWith(`${origin}/api/v1/auth/verify?token=`));
  assert.equal(registration.body.includes(verificationUrl), false);

  const loginBeforeVerification = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin },
    payload: { email: 'person@example.com', password: 'a-long-test-password' },
  });
  assert.equal(loginBeforeVerification.statusCode, 401);

  const token = new URL(verificationUrl).searchParams.get('token');
  assert.ok(token);
  const verificationPage = await app.inject({
    method: 'GET',
    url: `/api/v1/auth/verify?token=${token}`,
  });
  assert.equal(verificationPage.statusCode, 200);
  assert.match(verificationPage.body, /method="post"/);
  assert.match(verificationPage.body, new RegExp(`value="${token}"`));

  const verified = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify',
    headers: { origin, 'content-type': 'application/json' },
    payload: { token },
  });
  assert.equal(verified.statusCode, 200);
  assert.equal(repository.verificationHash, null);
  assert.equal(repository.user?.emailVerifiedAt instanceof Date, true);

  const invalidPassword = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin },
    payload: { email: 'person@example.com', password: 'wrong-password' },
  });
  assert.equal(invalidPassword.statusCode, 401);

  const login = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin },
    payload: { email: 'person@example.com', password: 'a-long-test-password' },
  });
  assert.equal(login.statusCode, 200);
  assert.equal(login.headers['cache-control'], 'no-store');
  const setCookie = login.headers['set-cookie'];
  assert.ok(setCookie);
  const cookieHeader = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  assert.ok(cookieHeader);
  const cookie = cookieHeader.split(';')[0];
  assert.ok(cookie);
  assert.ok(cookie.startsWith('hsc_session='));
  const opaqueToken = cookie.slice('hsc_session='.length);
  assert.equal(repository.sessionHash, hashToken(opaqueToken));
  assert.match(String(setCookie), /HttpOnly/i);
  assert.match(String(setCookie), /SameSite=Lax/i);

  const currentSession = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/session',
    headers: { cookie },
  });
  assert.equal(currentSession.statusCode, 200);

  const logout = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/logout',
    headers: { origin, cookie },
  });
  assert.equal(logout.statusCode, 204);
  assert.equal(repository.sessionHash, null);

  const noSession = await app.inject({
    method: 'GET',
    url: '/api/v1/auth/session',
    headers: { cookie },
  });
  assert.equal(noSession.statusCode, 401);

  const replay = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/verify',
    headers: { origin },
    payload: { token },
  });
  assert.equal(replay.statusCode, 400);
});

test('CSRF guard rejects cross-origin state-changing requests', async (t) => {
  const config = parseConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: origin,
    DATABASE_URL: 'postgres://localhost/hsc',
  });
  const pool = {
    async query() {
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  const app = await buildApp({
    config,
    pool,
    repository: new MemoryAuthRepository(),
  });
  t.after(() => app.close());

  const response = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    headers: { origin: 'https://attacker.example' },
    payload: { email: 'person@example.com', password: 'a-long-test-password' },
  });
  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.json(), {
    code: 'CSRF_REJECTED',
    message: 'The request origin is not allowed.',
  });
});

test('login attempts are rate limited', async (t) => {
  const config = parseConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: origin,
    DATABASE_URL: 'postgres://localhost/hsc',
  });
  const pool = {
    async query() {
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  const app = await buildApp({
    config,
    pool,
    repository: new MemoryAuthRepository(),
  });
  t.after(() => app.close());

  const responses = await Promise.all(
    Array.from({ length: 6 }, () =>
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { origin },
        payload: {},
      }),
    ),
  );
  assert.equal(responses.at(-1)?.statusCode, 429);
});
