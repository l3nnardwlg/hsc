import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { LogIn, Database } from 'lucide-react';
import { useHscApi } from '../state/ApiContext';
import { Button } from '../components/ui/Button';
import { HscApiError } from '../api/contract';

export function LoginView() {
  const { api } = useHscApi();
  const queryClient = useQueryClient();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loginMutation = useMutation({
    mutationFn: () => api.login(identifier.trim(), password),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
    },
    onError: (err) => {
      if (err instanceof HscApiError && err.status === 401) {
        setErrorMsg('Invalid handle / e-mail or password.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Login failed. Check server connectivity.');
      }
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) return;
    loginMutation.mutate();
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-bg px-4">
      <div className="w-full max-w-sm space-y-6">
        {/* Logo / wordmark */}
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-accent/10 text-accent">
            <Database className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-fg">HSC</h1>
          <p className="text-xs text-fg-secondary">Sign in to continue to your HSC instance.</p>
        </div>

        {/* Login form */}
        <form onSubmit={handleSubmit} className="rounded-lg border border-border bg-bg-surface p-6 space-y-4">
          <div className="space-y-1">
            <label htmlFor="identifier" className="block text-xs font-medium text-fg">
              Handle or e-mail
            </label>
            <input
              id="identifier"
              type="text"
              autoComplete="username"
              autoFocus
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              className="block w-full rounded border border-border bg-bg px-3 py-2 text-xs text-fg placeholder-fg-secondary focus:border-accent focus:outline-none"
              placeholder="lennard"
              disabled={loginMutation.isPending}
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="password" className="block text-xs font-medium text-fg">
              Password
            </label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="block w-full rounded border border-border bg-bg px-3 py-2 text-xs text-fg placeholder-fg-secondary focus:border-accent focus:outline-none"
              placeholder="••••••••"
              disabled={loginMutation.isPending}
            />
          </div>

          {errorMsg && (
            <p className="rounded border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {errorMsg}
            </p>
          )}

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={!identifier.trim() || !password || loginMutation.isPending}
          >
            <LogIn className="h-3.5 w-3.5" />
            {loginMutation.isPending ? 'Signing in…' : 'Sign in'}
          </Button>
        </form>

        <p className="text-center text-2xs text-fg-secondary">
          AGF HSC · Self-hosted Knowledge Infrastructure
        </p>
      </div>
    </div>
  );
}
