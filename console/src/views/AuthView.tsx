import { useState, type FormEvent } from 'react';

type AuthMode = 'login' | 'register';

interface AuthViewProps {
  initialError?: string | null;
  onAuthenticated: () => void;
}

interface ApiResponse {
  code?: string;
  message?: string;
}

export function AuthView({ initialError = null, onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(initialError);
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const changeMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setMessage(null);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/v1/auth/${mode}`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(
          mode === 'login' ? { email, password } : { email, displayName, password },
        ),
      });
      const result = (await response.json()) as ApiResponse;
      if (!response.ok) {
        throw new Error(result.message ?? `Request failed (HTTP ${response.status}).`);
      }
      setPassword('');
      if (mode === 'register') {
        setMessage('If registration is enabled, check your email for a verification link before signing in.');
      } else {
        onAuthenticated();
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The HSC server could not process the request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen bg-bg px-4 py-10 text-fg">
      <section className="mx-auto mt-12 max-w-md rounded-md border border-border bg-bg-elevated p-6">
        <div className="mb-6">
          <div className="text-sm font-semibold">AGF HSC</div>
          <h1 className="mt-4 text-lg font-semibold">
            {mode === 'login' ? 'Sign in to your HSC instance' : 'Create an HSC account'}
          </h1>
          <p className="mt-1 text-xs text-fg-secondary">
            Knowledge is stored by your self-hosted HSC server.
          </p>
        </div>

        {error && (
          <p role="alert" className="mb-4 rounded border border-status-error-border bg-status-error-bg p-3 text-xs text-status-error">
            {error}
          </p>
        )}
        {message && (
          <p role="status" className="mb-4 rounded border border-status-success-border bg-status-success-bg p-3 text-xs text-status-success">
            {message}
          </p>
        )}

        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          {mode === 'register' && (
            <label className="block text-xs font-medium">
              Display name
              <input
                autoComplete="name"
                required
                maxLength={100}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                className="mt-1 h-9 w-full rounded border border-border bg-bg px-3 text-xs"
              />
            </label>
          )}
          <label className="block text-xs font-medium">
            Email
            <input
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 h-9 w-full rounded border border-border bg-bg px-3 text-xs"
            />
          </label>
          <label className="block text-xs font-medium">
            Password
            <input
              type="password"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              required
              minLength={mode === 'login' ? 1 : 12}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 h-9 w-full rounded border border-border bg-bg px-3 text-xs"
            />
            {mode === 'register' && (
              <span className="mt-1 block text-2xs text-fg-muted">Use at least 12 characters.</span>
            )}
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="h-9 w-full rounded bg-fg px-3 text-xs font-medium text-fg-inverse disabled:opacity-60"
          >
            {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>

        <div className="mt-5 border-t border-border pt-4 text-center text-xs text-fg-secondary">
          {mode === 'login' ? 'New to this instance?' : 'Already have an account?'}{' '}
          <button
            type="button"
            onClick={() => changeMode(mode === 'login' ? 'register' : 'login')}
            className="font-medium text-fg underline underline-offset-2"
          >
            {mode === 'login' ? 'Create account' : 'Sign in'}
          </button>
        </div>
      </section>
    </main>
  );
}
