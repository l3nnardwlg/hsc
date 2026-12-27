import 'dotenv/config';
import argon2 from 'argon2';
import { Pool } from 'pg';
import { buildApp } from './app.js';
import { ConfigurationError, parseConfig } from './config.js';
import { PostgresAuthRepository } from './db/auth-repository.js';
import { runMigrations } from './db/migrations.js';
import { SmtpVerificationMailer } from './email.js';

async function main(): Promise<void> {
  const config = parseConfig(process.env);
  const pool = new Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: true } : false,
    max: 10,
    application_name: 'hsc-server',
  });

  try {
    await pool.query('SELECT 1');
    await runMigrations(pool);

    const app = await buildApp({
      config,
      pool,
      repository: new PostgresAuthRepository(pool),
      ...(config.smtp ? { mailer: new SmtpVerificationMailer(config.smtp) } : {}),
    });

    const shutdown = async (signal: string) => {
      app.log.info({ event: 'server_shutdown', signal });
      await app.close();
      await pool.end();
    };
    const handleShutdown = (signal: string) => {
      void shutdown(signal).catch((error: unknown) => {
        app.log.error({
          event: 'server_shutdown_failed',
          errorType: error instanceof Error ? error.name : 'unknown',
        });
        process.exitCode = 1;
      });
    };
    process.once('SIGINT', () => handleShutdown('SIGINT'));
    process.once('SIGTERM', () => handleShutdown('SIGTERM'));

    await app.listen({ host: config.host, port: config.port });
  } catch (error) {
    await pool.end();
    throw error;
  }
}

main().catch((error: unknown) => {
  if (error instanceof ConfigurationError) {
    console.error(error.message);
  } else {
    console.error(
      JSON.stringify({
        event: 'server_start_failed',
        errorType: error instanceof Error ? error.name : 'unknown',
      }),
    );
  }
  process.exitCode = 1;
});
