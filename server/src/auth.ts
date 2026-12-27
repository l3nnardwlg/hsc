import argon2 from 'argon2';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from './config.js';
import type { AuthRepository, AuthUser } from './db/auth-repository.js';
import type { VerificationMailer } from './email.js';
import { createOpaqueToken, hashToken, isOpaqueToken, safeEqualOrigin } from './security.js';

const passwordOptions = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
};

const registerBody = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  displayName: z.string().trim().min(1).max(100),
  password: z.string().min(12).max(128),
});

const loginBody = z.object({
  email: z.string().trim().email().max(254).transform((email) => email.toLowerCase()),
  password: z.string().min(1).max(128),
});

const tokenBody = z.object({
  token: z.string().refine(isOpaqueToken),
});

export interface AuthDependencies {
  config: AppConfig;
  repository: AuthRepository;
  mailer?: VerificationMailer;
}

export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function publicUser(user: AuthUser) {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
  };
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(400, 'INVALID_REQUEST', 'The request body is invalid.');
  }
  return parsed.data;
}

function cookieOptions(config: AppConfig) {
  return {
    httpOnly: true,
    secure: config.nodeEnv === 'production',
    sameSite: 'lax' as const,
    path: '/',
  };
}

function htmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getCookieToken(request: FastifyRequest, config: AppConfig): string | undefined {
  const token = request.cookies[config.cookieName];
  return isOpaqueToken(token) ? token : undefined;
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  dependencies: AuthDependencies,
): Promise<void> {
  const { config, repository, mailer } = dependencies;
  const dummyPasswordHash = await argon2.hash(createOpaqueToken(), passwordOptions);

  app.post(
    '/auth/register',
    {
      config: { rateLimit: { max: 5, timeWindow: 60 * 60 * 1000 } },
    },
    async (request, reply) => {
      if (!config.registrationEnabled) {
        throw new ApiError(403, 'REGISTRATION_DISABLED', 'Self-registration is disabled.');
      }
      if (!mailer || !config.smtp) {
        throw new ApiError(503, 'EMAIL_UNAVAILABLE', 'Account verification email is unavailable.');
      }

      const input = parseBody(registerBody, request.body);
      const passwordHash = await argon2.hash(input.password, passwordOptions);
      const token = createOpaqueToken();
      const tokenHash = hashToken(token);
      const expiresAt = new Date(Date.now() + config.verificationTtlSeconds * 1000);
      const shouldSend = await repository.registerOrRotateVerification({
        email: input.email,
        displayName: input.displayName,
        passwordHash,
        tokenHash,
        expiresAt,
      });

      if (shouldSend) {
        const verificationUrl = new URL('/api/v1/auth/verify', config.appOrigin);
        verificationUrl.searchParams.set('token', token);
        try {
          await mailer.sendVerification(input.email, input.displayName, verificationUrl.toString());
        } catch (error) {
          request.log.error({
            event: 'verification_email_delivery_failed',
            errorType: error instanceof Error ? error.name : 'unknown',
          });
        }
      }

      return reply.code(202).send({
        message: 'If this address can be registered, a verification email will be sent.',
      });
    },
  );

  app.get<{ Querystring: { token?: string } }>(
    '/auth/verify',
    async (request, reply) => {
      const token = request.query.token;
      if (!isOpaqueToken(token)) {
        throw new ApiError(400, 'INVALID_TOKEN', 'The verification link is invalid or expired.');
      }
      const escapedToken = htmlEscape(token);
      reply
        .header(
          'Content-Security-Policy',
          "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        )
        .header('Cache-Control', 'no-store')
        .type('text/html; charset=utf-8');
      return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Verify HSC account</title>
<body><main><h1>Verify your HSC account</h1>
<p>Submit this form to verify your email address.</p>
<form method="post" action="/api/v1/auth/verify">
<input type="hidden" name="token" value="${escapedToken}">
<button type="submit">Verify email address</button>
</form></main></body></html>`;
    },
  );

  app.post(
    '/auth/verify',
    {
      config: { rateLimit: { max: 10, timeWindow: 60 * 60 * 1000 } },
    },
    async (request) => {
      const input = parseBody(tokenBody, request.body);
      const user = await repository.consumeVerificationToken(hashToken(input.token));
      if (!user) {
        throw new ApiError(400, 'INVALID_TOKEN', 'The verification link is invalid or expired.');
      }
      return { message: 'Email verified. You can now sign in.' };
    },
  );

  app.post(
    '/auth/login',
    {
      config: { rateLimit: { max: 5, timeWindow: 15 * 60 * 1000 } },
    },
    async (request, reply) => {
      const input = parseBody(loginBody, request.body);
      const user = await repository.findUserByEmail(input.email);
      const passwordValid = await argon2.verify(
        user?.passwordHash ?? dummyPasswordHash,
        input.password,
      );
      if (!user || !passwordValid || !user.emailVerifiedAt) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
      }

      const token = createOpaqueToken();
      const expiresAt = new Date(Date.now() + config.sessionTtlSeconds * 1000);
      await repository.createSession(user.id, hashToken(token), expiresAt);
      reply.setCookie(config.cookieName, token, {
        ...cookieOptions(config),
        maxAge: config.sessionTtlSeconds,
      });
      return { user: publicUser(user) };
    },
  );

  app.post('/auth/logout', async (request, reply) => {
    const token = getCookieToken(request, config);
    if (token) await repository.deleteSession(hashToken(token));
    reply.clearCookie(config.cookieName, cookieOptions(config));
    return reply.code(204).send();
  });

  app.get('/auth/session', async (request) => {
    const token = getCookieToken(request, config);
    if (!token) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign-in is required.');
    }
    const user = await repository.findSession(hashToken(token));
    if (!user) {
      throw new ApiError(401, 'UNAUTHENTICATED', 'Sign-in is required.');
    }
    return { user: publicUser(user) };
  });
}

export function isAllowedBrowserMutation(
  origin: string | undefined,
  fetchSite: string | undefined,
  expectedOrigin: string,
): boolean {
  return safeEqualOrigin(origin, expectedOrigin) && fetchSite !== 'cross-site';
}
