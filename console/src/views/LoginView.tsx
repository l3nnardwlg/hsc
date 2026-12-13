import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LogIn } from 'lucide-react';
import { useHscApi } from '../state/ApiContext';
import { Button } from '../components/ui/Button';
import { Field, Input } from '../components/ui/Field';
import { HscApiError } from '../api/contract';

export function LoginView() {
  const { api } = useHscApi();
  const queryClient = useQueryClient();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loginMutation = useMutation({
    mutationFn: () => api.login(identifier.trim(), password),
    onSuccess: async () => {
      setErrorMsg(null);
      // The shell's gate moves the user off /login as soon as the status reports authenticated.
      await queryClient.invalidateQueries({ queryKey: ['instance-status'] });
    },
    onError: (err) => {
      if (err instanceof HscApiError && err.status === 401) {
        setErrorMsg('Invalid handle / e-mail or password.');
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Login failed. Check server connectivity.',
        );
      }
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) return;
    loginMutation.mutate();
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-8">
        {/* Brand */}
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-accent-solid text-accent-fg shadow-sm">
            <svg viewBox="0 0 20 20" className="h-6 w-6" fill="none" aria-hidden>
              <path
                d="M3.5 5h13M3.5 10h13M3.5 15h8"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="square"
              />
              <rect x="14" y="13.5" width="2.8" height="2.8" fill="currentColor" />
            </svg>
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-fg">Sign in to HSC</h1>
            <p className="mt-1 text-xs text-fg-secondary">
              Use your account on this self-hosted instance.
            </p>
          </div>
        </div>

        {/* Login form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-lg border border-border bg-bg-elevated p-6 shadow-sm"
        >
          <Field label="Handle or e-mail" htmlFor="identifier">
            <Input
              id="identifier"
              autoComplete="username"
              autoFocus
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="lennard"
              disabled={loginMutation.isPending}
            />
          </Field>

          <Field label="Password" htmlFor="password">
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              disabled={loginMutation.isPending}
            />
          </Field>

          {errorMsg && (
            <p
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-xs text-status-error"
            >
              {errorMsg}
            </p>
          )}

          <Button
            type="submit"
            variant="primary"
            size="md"
            className="w-full"
            disabled={!identifier.trim() || !password || loginMutation.isPending}
          >
            <LogIn className="h-3.5 w-3.5" />
            {loginMutation.isPending ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>

        <p className="text-center text-2xs text-fg-secondary">
          AGF HSC · Self-hosted knowledge infrastructure
        </p>
      </div>
    </div>
  );
}
