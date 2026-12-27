import { z } from 'zod';

export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

const booleanFromEnv = z
  .enum(['true', 'false'])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === 'true'));

const integerFromEnv = (fallback: number, min: number, max: number) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined ? fallback : Number(value)))
    .pipe(z.number().int().min(min).max(max));

const baseSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: integerFromEnv(3000, 1, 65535),
  APP_ORIGIN: z
    .string()
    .url()
    .transform((value, context) => {
      const parsed = new URL(value);
      if (
        !['http:', 'https:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        parsed.pathname !== '/' ||
        parsed.search ||
        parsed.hash
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'APP_ORIGIN must be an HTTP(S) origin only, without credentials, path, query, or fragment',
        });
        return z.NEVER;
      }
      return parsed.origin;
    }),
  DATABASE_URL: z.string().url().refine(
    (value) => {
      const protocol = new URL(value).protocol;
      return protocol === 'postgres:' || protocol === 'postgresql:';
    },
    { message: 'DATABASE_URL must use postgres:// or postgresql://' },
  ),
  DATABASE_SSL: booleanFromEnv,
  REGISTRATION_ENABLED: booleanFromEnv,
  SESSION_TTL_SECONDS: integerFromEnv(604800, 300, 2592000),
  VERIFICATION_TTL_SECONDS: integerFromEnv(86400, 300, 604800),
  TRUST_PROXY_HOPS: integerFromEnv(0, 0, 10),
  SMTP_HOST: z.string().optional().refine(
    (value) => value === undefined || !/[\r\n]/.test(value),
    { message: 'SMTP_HOST cannot contain line breaks' },
  ),
  SMTP_PORT: integerFromEnv(587, 1, 65535),
  SMTP_SECURE: booleanFromEnv,
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional().refine(
    (value) => value === undefined || !/[\r\n]/.test(value),
    { message: 'SMTP_FROM cannot contain line breaks' },
  ),
});

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  host: string;
  port: number;
  appOrigin: string;
  databaseUrl: string;
  databaseSsl: boolean;
  registrationEnabled: boolean;
  sessionTtlSeconds: number;
  verificationTtlSeconds: number;
  trustProxy: false | ((address: string, hop: number) => boolean);
  cookieName: string;
  smtp:
    | {
        host: string;
        port: number;
        secure: boolean;
        user: string;
        pass: string;
        from: string;
      }
    | undefined;
}

export function parseConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = baseSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'configuration'}: ${issue.message}`)
      .join('; ');
    throw new ConfigurationError(`Invalid server configuration: ${details}`);
  }

  const values = parsed.data;
  const optionalValue = (value: string | undefined) => {
    const trimmed = value?.trim();
    return trimmed ? trimmed : undefined;
  };
  const smtpValues = {
    host: optionalValue(values.SMTP_HOST),
    user: optionalValue(values.SMTP_USER),
    pass: values.SMTP_PASS === '' ? undefined : values.SMTP_PASS,
    from: optionalValue(values.SMTP_FROM),
  };
  const hasAnySmtpSetting =
    smtpValues.host !== undefined ||
    smtpValues.user !== undefined ||
    smtpValues.pass !== undefined ||
    smtpValues.from !== undefined;
  const smtpComplete = Boolean(
    smtpValues.host && smtpValues.user && smtpValues.pass && smtpValues.from,
  );

  if (values.REGISTRATION_ENABLED && !smtpComplete) {
    throw new ConfigurationError(
      'Invalid server configuration: REGISTRATION_ENABLED=true requires SMTP_HOST, SMTP_USER, SMTP_PASS, and SMTP_FROM',
    );
  }
  if (hasAnySmtpSetting && !smtpComplete) {
    throw new ConfigurationError(
      'Invalid server configuration: SMTP_HOST, SMTP_USER, SMTP_PASS, and SMTP_FROM must be configured together',
    );
  }
  if (values.NODE_ENV === 'production' && new URL(values.APP_ORIGIN).protocol !== 'https:') {
    throw new ConfigurationError(
      'Invalid server configuration: APP_ORIGIN must use HTTPS in production',
    );
  }

  const smtp = smtpComplete
    ? {
        host: smtpValues.host!,
        port: values.SMTP_PORT,
        secure: values.SMTP_SECURE ?? values.SMTP_PORT === 465,
        user: smtpValues.user!,
        pass: smtpValues.pass!,
        from: smtpValues.from!,
      }
    : undefined;

  return {
    nodeEnv: values.NODE_ENV,
    host: values.HOST,
    port: values.PORT,
    appOrigin: values.APP_ORIGIN,
    databaseUrl: values.DATABASE_URL,
    databaseSsl: values.DATABASE_SSL ?? false,
    registrationEnabled: values.REGISTRATION_ENABLED ?? false,
    sessionTtlSeconds: values.SESSION_TTL_SECONDS,
    verificationTtlSeconds: values.VERIFICATION_TTL_SECONDS,
    trustProxy:
      values.TRUST_PROXY_HOPS === 0
        ? false
        : (_address, hop) => hop < values.TRUST_PROXY_HOPS,
    cookieName: values.NODE_ENV === 'production' ? '__Host-hsc_session' : 'hsc_session',
    smtp,
  };
}
