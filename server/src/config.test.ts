import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConfigurationError, parseConfig } from './config.js';

const baseEnv = {
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgres://hsc:password@localhost:5432/hsc',
};

test('registration is disabled by default', () => {
  const config = parseConfig({
    ...baseEnv,
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASS: '',
    SMTP_FROM: '',
  });
  assert.equal(config.registrationEnabled, false);
  assert.equal(config.smtp, undefined);
  assert.equal(config.cookieName, 'hsc_session');
});

test('registration requires complete SMTP settings', () => {
  assert.throws(
    () => parseConfig({ ...baseEnv, REGISTRATION_ENABLED: 'true' }),
    (error: unknown) =>
      error instanceof ConfigurationError &&
      error.message.includes('SMTP_HOST, SMTP_USER, SMTP_PASS, and SMTP_FROM'),
  );
});

test('production requires HTTPS and uses a secure host cookie', () => {
  assert.throws(
    () =>
      parseConfig({
        ...baseEnv,
        NODE_ENV: 'production',
        REGISTRATION_ENABLED: 'false',
      }),
    /APP_ORIGIN must use HTTPS/,
  );

  const config = parseConfig({
    ...baseEnv,
    NODE_ENV: 'production',
    APP_ORIGIN: 'https://hsc.example',
    REGISTRATION_ENABLED: 'true',
    SMTP_HOST: 'mail.example',
    SMTP_USER: 'hsc',
    SMTP_PASS: 'not-a-real-secret',
    SMTP_FROM: 'HSC <no-reply@example.com>',
  });
  assert.equal(config.cookieName, '__Host-hsc_session');
  assert.equal(config.smtp?.secure, false);

  const implicitTls = parseConfig({
    ...baseEnv,
    REGISTRATION_ENABLED: 'true',
    SMTP_HOST: 'mail.example',
    SMTP_PORT: '465',
    SMTP_USER: 'hsc',
    SMTP_PASS: 'not-a-real-secret',
    SMTP_FROM: 'HSC <no-reply@example.com>',
  });
  assert.equal(implicitTls.smtp?.secure, true);
});

test('APP_ORIGIN cannot include a path or credentials', () => {
  assert.throws(
    () => parseConfig({ ...baseEnv, APP_ORIGIN: 'http://user:pass@localhost:3000/app' }),
    /APP_ORIGIN must be an HTTP\(S\) origin only/,
  );
});
