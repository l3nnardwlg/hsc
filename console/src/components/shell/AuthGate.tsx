import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AuthView } from '../../views/AuthView';
import { useHscApi } from '../../state/ApiContext';

type AuthState = 'loading' | 'authenticated' | 'unauthenticated' | 'fixtures';

export function AuthGate({
  children,
}: {
  children: (logout?: () => Promise<void>) => ReactNode;
}) {
  const { mode } = useHscApi();
  const [state, setState] = useState<AuthState>(mode === 'dev-fixtures' ? 'fixtures' : 'loading');
  const [error, setError] = useState<string | null>(null);

  const checkSession = useCallback(async () => {
    const response = await fetch('/api/v1/auth/session', { credentials: 'same-origin' });
    if (response.status === 401) {
      setState('unauthenticated');
      return;
    }
    if (!response.ok) {
      throw new Error(`Could not check the HSC session (HTTP ${response.status}).`);
    }
    setError(null);
    setState('authenticated');
  }, []);

  useEffect(() => {
    let active = true;
    setError(null);
    if (mode === 'dev-fixtures') {
      setState('fixtures');
      return () => {
        active = false;
      };
    }
    setState('loading');
    void fetch('/api/v1/auth/session', { credentials: 'same-origin' })
      .then((response) => {
        if (!active) return;
        if (response.status === 401) {
          setState('unauthenticated');
        } else if (!response.ok) {
          throw new Error(`Could not check the HSC session (HTTP ${response.status}).`);
        } else {
          setState('authenticated');
        }
      })
      .catch((cause: unknown) => {
        if (!active) return;
        setError(cause instanceof Error ? cause.message : 'Could not reach the HSC server.');
        setState('unauthenticated');
      });
    return () => {
      active = false;
    };
  }, [mode]);

  const logout = useCallback(async () => {
    const response = await fetch('/api/v1/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (!response.ok) {
      throw new Error(`Could not sign out (HTTP ${response.status}).`);
    }
    setError(null);
    setState('unauthenticated');
  }, []);

  if (state === 'loading') {
    return <main className="min-h-screen grid place-items-center text-sm text-fg-secondary">Checking HSC session...</main>;
  }
  if (state === 'unauthenticated') {
    return (
      <AuthView
        initialError={error}
        onAuthenticated={() => {
          setError(null);
          void checkSession().catch((cause: unknown) => {
            setError(cause instanceof Error ? cause.message : 'Could not verify the HSC session.');
          });
        }}
      />
    );
  }
  return <>{children(state === 'fixtures' ? undefined : logout)}</>;
}
