import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  Activity,
  Search,
  AlertTriangle,
  GitCommitHorizontal,
  Building2,
  Layers,
  Cpu,
  Monitor,
  Bot,
  Shield,
  Pause,
  Play,
} from 'lucide-react';
import type { ActivityEventType } from '../domain/types';
import { useHscApi } from '../state/ApiContext';
import { formatRelativeTime, formatShortDate } from '../lib/format';
import { parseHsciAddress } from '../lib/hsci';
import { Badge, StatusDot } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { ApiErrorBanner } from '../components/ui/ApiErrorBanner';

const EVENT_TYPE_OPTIONS: Array<{ value: ActivityEventType | 'all'; label: string }> = [
  { value: 'all', label: 'All event types' },
  { value: 'conflict.detected', label: 'Conflict detected' },
  { value: 'conflict.resolved', label: 'Conflict resolved' },
  { value: 'chip.created', label: 'Chip created' },
  { value: 'chip.updated', label: 'Chip updated' },
  { value: 'revision.created', label: 'Revision created' },
  { value: 'house.created', label: 'House created' },
  { value: 'stack.created', label: 'Stack created' },
  { value: 'client.connected', label: 'Client connected' },
  { value: 'client.disconnected', label: 'Client disconnected' },
  { value: 'agent.registered', label: 'Agent registered' },
  { value: 'permission.changed', label: 'Permission changed' },
];

const PAGE_SIZE = 15;

export function ActivityView() {
  const { api, mode, wsStreamState } = useHscApi();
  const [eventType, setEventType] = useState<ActivityEventType | 'all'>('all');
  const [houseFilter, setHouseFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [livePaused, setLivePaused] = useState(false);

  const { data: houses = [] } = useQuery({
    queryKey: ['houses', mode],
    queryFn: () => api.listHouses(),
  });

  const {
    data,
    isLoading,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['activity', mode, eventType, houseFilter, search],
    queryFn: ({ pageParam }) =>
      api.listActivity({
        cursor: pageParam,
        limit: PAGE_SIZE,
        eventType,
        houseAlias: houseFilter || undefined,
        search: search || undefined,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    refetchInterval: livePaused ? false : 15_000,
  });

  const allItems = data?.pages.flatMap((p) => p.items) ?? [];
  const totalCount = data?.pages[0]?.total ?? 0;

  const renderEventIcon = (type: ActivityEventType) => {
    switch (type) {
      case 'conflict.detected':
      case 'conflict.resolved':
        return <AlertTriangle className="h-3.5 w-3.5 text-status-warning" />;
      case 'house.created':
        return <Building2 className="h-3.5 w-3.5 text-fg-secondary" />;
      case 'stack.created':
        return <Layers className="h-3.5 w-3.5 text-fg-secondary" />;
      case 'chip.created':
      case 'chip.updated':
        return <Cpu className="h-3.5 w-3.5 text-accent" />;
      case 'revision.created':
        return <GitCommitHorizontal className="h-3.5 w-3.5 text-fg-secondary" />;
      case 'client.connected':
      case 'client.disconnected':
        return <Monitor className="h-3.5 w-3.5 text-fg-secondary" />;
      case 'agent.registered':
        return <Bot className="h-3.5 w-3.5 text-fg-secondary" />;
      case 'permission.changed':
        return <Shield className="h-3.5 w-3.5 text-fg-secondary" />;
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-lg font-semibold tracking-tight text-fg">Activity</h1>
            <Badge variant="mono">{totalCount} events</Badge>
          </div>
          <p className="mt-0.5 text-xs text-fg-secondary">
            Chronological ledger of HSCI knowledge mutations, Brain Sync revisions, client pairing,
            agent registrations, and conflict events.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded border border-border bg-bg-surface px-2.5 py-1 text-2xs font-mono">
            <StatusDot
              tone={!livePaused && wsStreamState === 'connected' ? 'success' : 'neutral'}
              pulse={!livePaused && wsStreamState === 'connected'}
            />
            <span>{livePaused ? 'Stream paused' : `Stream: ${wsStreamState}`}</span>
          </div>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => setLivePaused((p) => !p)}
          >
            {livePaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
            {livePaused ? 'Resume' : 'Pause'}
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-fg-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter activity by summary, address, actor, revision..."
            aria-label="Filter activity events"
            className="h-8 w-full rounded border border-border bg-bg-elevated pl-8 pr-3 text-xs text-fg placeholder:text-fg-muted focus:border-accent focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by event type"
          value={eventType}
          onChange={(e) => setEventType(e.target.value as ActivityEventType | 'all')}
          className="h-8 rounded border border-border bg-bg-elevated px-2.5 text-xs text-fg"
        >
          {EVENT_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter activity by House"
          value={houseFilter}
          onChange={(e) => setHouseFilter(e.target.value)}
          className="h-8 rounded border border-border bg-bg-elevated px-2.5 font-mono text-xs text-fg"
        >
          <option value="">All Houses</option>
          {houses.map((h) => (
            <option key={h.alias} value={h.alias}>
              /H&#123;{h.alias}&#125;
            </option>
          ))}
        </select>
      </div>

      {error ? (
        <ApiErrorBanner error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <div className="rounded-md border border-border bg-bg-elevated p-6 text-center text-xs text-fg-secondary">
          Loading activity stream...
        </div>
      ) : allItems.length === 0 ? (
        <div className="rounded-md border border-border bg-bg-elevated py-12 text-center">
          <Activity className="mx-auto h-6 w-6 text-fg-muted" />
          <p className="mt-2 text-xs text-fg-secondary">No activity events match your filter.</p>
        </div>
      ) : (
        <div className="rounded-md border border-border bg-bg-elevated divide-y divide-border">
          {allItems.map((evt) => {
            const parsed = evt.hsciAddress ? parseHsciAddress(evt.hsciAddress) : null;
            const explorerLink =
              parsed?.house && parsed?.stack && parsed?.chip
                ? `/houses/${encodeURIComponent(parsed.house)}/stacks/${encodeURIComponent(parsed.stack)}/chips/${encodeURIComponent(parsed.chip)}`
                : parsed?.house && parsed?.stack
                  ? `/houses/${encodeURIComponent(parsed.house)}/stacks/${encodeURIComponent(parsed.stack)}`
                  : parsed?.house
                    ? `/houses/${encodeURIComponent(parsed.house)}`
                    : null;

            return (
              <div
                key={evt.id}
                className="flex items-start justify-between gap-4 px-4 py-3 text-xs hover:bg-bg-subtle transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 rounded border border-border bg-bg-surface p-1.5 shrink-0">
                    {renderEventIcon(evt.type)}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          evt.type === 'conflict.detected'
                            ? 'warning'
                            : evt.type === 'conflict.resolved'
                              ? 'success'
                              : 'mono'
                        }
                      >
                        {evt.type}
                      </Badge>
                      <span className="font-medium text-fg">{evt.summary}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-2xs text-fg-secondary">
                      <span>actor: {evt.actor.handle}</span>
                      {evt.revisionId && <span>rev: {evt.revisionId}</span>}
                      {evt.hsciAddress &&
                        (explorerLink ? (
                          <Link to={explorerLink} className="text-accent hover:underline truncate">
                            {evt.hsciAddress}
                          </Link>
                        ) : (
                          <span>{evt.hsciAddress}</span>
                        ))}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 text-right font-mono text-2xs text-fg-muted whitespace-nowrap">
                  <div>{formatRelativeTime(evt.timestamp)}</div>
                  <div>{formatShortDate(evt.timestamp).slice(11)}</div>
                </div>
              </div>
            );
          })}

          {hasNextPage && (
            <div className="p-3 text-center bg-bg-surface">
              <Button
                size="sm"
                variant="secondary"
                disabled={isFetchingNextPage}
                onClick={() => void fetchNextPage()}
              >
                {isFetchingNextPage
                  ? 'Loading older events...'
                  : `Load more events (${allItems.length} of ${totalCount} shown)`}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
