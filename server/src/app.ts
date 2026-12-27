import cookie from '@fastify/cookie';
import formbody from '@fastify/formbody';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { ApiError, isAllowedBrowserMutation, registerAuthRoutes } from './auth.js';
import type { AppConfig } from './config.js';
import type { AuthRepository } from './db/auth-repository.js';
import type { VerificationMailer } from './email.js';

export interface AppDependencies {
  config: AppConfig;
  pool: Pool;
  repository: AuthRepository;
  mailer?: VerificationMailer;
}

function requestSerializer(request: FastifyRequest) {
  return {
    method: request.method,
    url: request.url.split('?')[0] ?? request.url,
    hostname: request.hostname,
    remoteAddress: request.ip,
  };
}

export async function buildApp(dependencies: AppDependencies) {
  const { config, pool, repository, mailer } = dependencies;
  const app = Fastify({
    logger:
      config.nodeEnv === 'test'
        ? false
        : {
            level: 'info',
            serializers: {
              req: requestSerializer,
            },
          },
    trustProxy: config.trustProxy,
    bodyLimit: 16 * 1024,
  });

  await app.register(cookie);
  await app.register(formbody);

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    return payload;
  });

  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/ready', async (_request, reply) => {
    try {
      await pool.query('SELECT 1');
      return { status: 'ready' };
    } catch (error) {
      app.log.error({
        event: 'readiness_check_failed',
        errorType: error instanceof Error ? error.name : 'unknown',
      });
      return reply.code(503).send({ status: 'not_ready' });
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.statusCode).send({ code: error.code, message: error.message });
    }
    const candidateStatus =
      error instanceof Error && 'statusCode' in error ? error.statusCode : undefined;
    const statusCode =
      typeof candidateStatus === 'number' && candidateStatus >= 400 && candidateStatus < 500
        ? candidateStatus
        : 500;
    if (statusCode === 500) {
      request.log.error({
        event: 'request_failed',
        errorType: error instanceof Error ? error.name : 'unknown',
      });
      return reply.code(500).send({
        code: 'INTERNAL_ERROR',
        message: 'An unexpected server error occurred.',
      });
    }
    return reply.code(statusCode).send({
      code: statusCode === 429 ? 'RATE_LIMITED' : 'INVALID_REQUEST',
      message: statusCode === 429 ? 'Too many requests.' : 'The request could not be processed.',
    });
  });

  await app.register(
    async (api) => {
      await api.register(rateLimit, { global: false });
      api.addHook('onRequest', async (request) => {
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
          const allowed = isAllowedBrowserMutation(
            request.headers.origin,
            request.headers['sec-fetch-site'],
            config.appOrigin,
          );
          if (!allowed) {
            throw new ApiError(403, 'CSRF_REJECTED', 'The request origin is not allowed.');
          }
        }
      });

      await registerAuthRoutes(api, { config, repository, ...(mailer ? { mailer } : {}) });
    },
    { prefix: '/api/v1' },
  );

  app.addHook('onSend', async (request, reply, payload) => {
    if ((request.url.split('?')[0] ?? request.url).startsWith('/api/v1/auth/')) {
      reply.header('Cache-Control', 'no-store');
    }
    return payload;
  });

  return app;
}
