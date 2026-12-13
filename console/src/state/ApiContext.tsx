import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { HscApiClient } from '../api/contract';
import { HttpHscApiClient } from '../api/httpClient';

interface ApiContextValue {
  api: HscApiClient;
  lastSyncTickAt: string | null;
  wsStreamState: 'connected' | 'reconnecting' | 'disconnected';
}

const ApiContext = createContext<ApiContextValue | null>(null);

export function ApiProvider({
  children,
  client,
}: {
  children: React.ReactNode;
  /** Optional client override (used by tests to inject a stubbed transport). */
  client?: HscApiClient;
}) {
  const queryClient = useQueryClient();

  const httpClientRef = useRef<HscApiClient | null>(null);
  if (!httpClientRef.current) {
    httpClientRef.current = client ?? new HttpHscApiClient();
  }
  const api: HscApiClient = httpClientRef.current;

  const [lastSyncTickAt, setLastSyncTickAt] = useState<string | null>(null);
  const [wsStreamState, setWsStreamState] = useState<'connected' | 'reconnecting' | 'disconnected'>(
    'disconnected',
  );

  useEffect(() => {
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
        void queryClient.invalidateQueries({ queryKey: ['conflicts'] });
        void queryClient.invalidateQueries({ queryKey: ['clients'] });
        void queryClient.invalidateQueries({ queryKey: ['agents'] });
      }
    });
    return unsubscribe;
  }, [api, queryClient]);

  const value = useMemo(
    () => ({ api, lastSyncTickAt, wsStreamState }),
    [api, lastSyncTickAt, wsStreamState],
  );

  return <ApiContext.Provider value={value}>{children}</ApiContext.Provider>;
}

export function useHscApi(): ApiContextValue {
  const ctx = useContext(ApiContext);
  if (!ctx) throw new Error('useHscApi must be used within ApiProvider');
  return ctx;
}
