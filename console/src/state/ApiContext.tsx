import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { DataSourceMode } from '../domain/types';
import type { HscApiClient } from '../api/contract';
import { HttpHscApiClient } from '../api/httpClient';
import { DevFixtureHscApiClient } from '../api/devFixtureClient';

interface ApiContextValue {
  api: HscApiClient;
  mode: DataSourceMode;
  fixturesPermitted: boolean;
  setMode: (mode: DataSourceMode) => void;
  lastSyncTickAt: string | null;
  wsStreamState: 'connected' | 'reconnecting' | 'disconnected';
}

const MODE_STORAGE_KEY = 'hsc.console.data_mode';

function areFixturesPermitted(): boolean {
  const runtimeEnabled =
    typeof window !== 'undefined' && Boolean(window.__HSC_RUNTIME_CONFIG__?.enableFixtures);
  return Boolean(
    import.meta.env.DEV || import.meta.env.VITE_HSC_ENABLE_FIXTURES === 'true' || runtimeEnabled,
  );
}

const ApiContext = createContext<ApiContextValue | null>(null);

export function ApiProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const fixturesPermitted = areFixturesPermitted();

  const [mode, setModeState] = useState<DataSourceMode>(() => {
    if (!fixturesPermitted) return 'live';
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const urlMode = params.get('mode');
      if (urlMode === 'live' || urlMode === 'dev-fixtures') return urlMode;
      const stored = window.localStorage.getItem(MODE_STORAGE_KEY);
      if (stored === 'live' || stored === 'dev-fixtures') return stored;
    }
    return 'dev-fixtures';
  });

  const httpClientRef = useRef<HttpHscApiClient | null>(null);
  const fixtureClientRef = useRef<DevFixtureHscApiClient | null>(null);

  if (!httpClientRef.current) {
    httpClientRef.current = new HttpHscApiClient();
  }
  if (fixturesPermitted && !fixtureClientRef.current) {
    fixtureClientRef.current = new DevFixtureHscApiClient();
  }

  const activeMode: DataSourceMode = fixturesPermitted ? mode : 'live';
  const api: HscApiClient =
    activeMode === 'dev-fixtures' && fixtureClientRef.current
      ? fixtureClientRef.current
      : httpClientRef.current;

  const [lastSyncTickAt, setLastSyncTickAt] = useState<string | null>(null);
  const [wsStreamState, setWsStreamState] = useState<
    'connected' | 'reconnecting' | 'disconnected'
  >(activeMode === 'dev-fixtures' ? 'connected' : 'disconnected');

  useEffect(() => {
    setWsStreamState(activeMode === 'dev-fixtures' ? 'connected' : 'disconnected');
    const unsubscribe = api.subscribeSyncStream((evt) => {
      if (evt.type === 'sync.tick' || evt.type === 'handshake.ack') {
        setLastSyncTickAt(evt.timestamp);
      } else if (evt.type === 'connection.state' && evt.wsState) {
        setWsStreamState(evt.wsState);
      } else if (
        evt.type === 'activity.event' ||
        evt.type === 'sync.delta' ||
        evt.type === 'conflict.detected' ||
        evt.type === 'agent.registered'
      ) {
        setLastSyncTickAt(evt.timestamp);
        void queryClient.invalidateQueries({ queryKey: ['activity'] });
        void queryClient.invalidateQueries({ queryKey: ['instance-status'] });
        void queryClient.invalidateQueries({ queryKey: ['houses'] });
        void queryClient.invalidateQueries({ queryKey: ['house'] });
        void queryClient.invalidateQueries({ queryKey: ['stacks'] });
        void queryClient.invalidateQueries({ queryKey: ['chips'] });
        void queryClient.invalidateQueries({ queryKey: ['revisions'] });
        void queryClient.invalidateQueries({ queryKey: ['clients'] });
        void queryClient.invalidateQueries({ queryKey: ['agents'] });
      }
    });
    return unsubscribe;
  }, [api, activeMode, queryClient]);

  const setMode = (next: DataSourceMode) => {
    if (!fixturesPermitted && next === 'dev-fixtures') return;
    setModeState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(MODE_STORAGE_KEY, next);
    }
    void queryClient.invalidateQueries();
  };

  const value = useMemo(
    () => ({
      api,
      mode: activeMode,
      fixturesPermitted,
      setMode,
      lastSyncTickAt,
      wsStreamState,
    }),
    [api, activeMode, fixturesPermitted, lastSyncTickAt, wsStreamState],
  );

  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
}

export function useHscApi(): ApiContextValue {
  const ctx = useContext(ApiContext);
  if (!ctx) throw new Error('useHscApi must be used within ApiProvider');
  return ctx;
}
