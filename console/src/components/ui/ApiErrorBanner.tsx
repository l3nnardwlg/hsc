import { AlertTriangle, RefreshCw, Database } from 'lucide-react';
import { HscApiError } from '../../api/contract';
import { useHscApi } from '../../state/ApiContext';
import { Button } from './Button';

export function ApiErrorBanner({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const { fixturesPermitted, mode, setMode } = useHscApi();
  const apiErr = error instanceof HscApiError ? error : null;

  return (
    <div className="rounded-md border border-status-error-border bg-status-error-bg p-4 text-sm">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-4 w-4 shrink-0 text-status-error mt-0.5" />
        <div className="flex-1 space-y-2">
          <div className="font-medium text-fg">
            {apiErr?.isOffline
              ? 'Self-hosted HSC server is unreachable'
              : 'Backend API request failed'}
          </div>
          <p className="text-xs text-fg-secondary">
            {apiErr ? apiErr.message : error instanceof Error ? error.message : 'Unknown error'}
          </p>
          {apiErr && (
            <div className="flex flex-wrap items-center gap-2 font-mono text-2xs text-fg-secondary">
              <span className="rounded border border-border bg-bg px-1.5 py-0.5">
                code: {apiErr.code}
              </span>
              <span className="rounded border border-border bg-bg px-1.5 py-0.5">
                endpoint: {apiErr.endpoint}
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onRetry && (
              <Button size="xs" variant="secondary" onClick={onRetry}>
                <RefreshCw className="h-3 w-3" />
                Retry connection
              </Button>
            )}
            {fixturesPermitted && mode === 'live' && (
              <Button size="xs" variant="secondary" onClick={() => setMode('dev-fixtures')}>
                <Database className="h-3 w-3" />
                Switch to isolated Dev Fixtures
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
