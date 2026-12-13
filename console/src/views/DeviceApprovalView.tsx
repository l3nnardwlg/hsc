import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, MonitorSmartphone, ShieldAlert, X } from 'lucide-react';
import { useHscApi } from '../state/ApiContext';
import { HscApiError } from '../api/contract';
import { Button } from '../components/ui/Button';
import { Field, Input } from '../components/ui/Field';

type Outcome = 'approved' | 'denied' | null;

function describe(err: unknown): string {
  if (err instanceof HscApiError) {
    if (err.status === 404) return 'No pending request matches this code. Check it and try again.';
    if (err.status === 410) return 'This code has expired. Run `hsc connect` again.';
    if (err.status === 409) return 'This request was already approved or denied.';
    return err.message;
  }
  return err instanceof Error ? err.message : 'Request failed.';
}

/**
 * Approval page for the device authorization grant. `hsc connect` prints a short code and a
 * link to this page; a signed-in user confirms that the code matches what their terminal shows.
 */
export function DeviceApprovalView() {
  const { api } = useHscApi();
  const [params, setParams] = useSearchParams();
  const code = (params.get('code') ?? '').trim();
  const [draft, setDraft] = useState('');
  const [outcome, setOutcome] = useState<Outcome>(null);

  const request = useQuery({
    queryKey: ['device-request', code],
    queryFn: () => api.lookupDeviceRequest(code),
    enabled: code.length > 0 && outcome === null,
    retry: false,
  });

  const decide = useMutation({
    mutationFn: (approve: boolean) =>
      api.decideDeviceRequest(code, approve).then(() => approve),
    onSuccess: (approved) => setOutcome(approved ? 'approved' : 'denied'),
  });

  const pending = request.data?.status === 'pending';

  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-accent-solid text-accent-fg shadow-sm">
            <MonitorSmartphone className="h-6 w-6" aria-hidden />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-fg">Connect a device</h1>
            <p className="mt-1 text-xs text-fg-secondary">
              Approve an HSC client that is asking to join this instance.
            </p>
          </div>
        </div>

        <div className="space-y-4 rounded-lg border border-border bg-bg-elevated p-6 text-xs shadow-sm">
          {outcome === 'approved' && (
            <div role="status" className="space-y-3 text-center">
              <Check className="mx-auto h-6 w-6 text-status-success" aria-hidden />
              <p className="text-sm font-medium text-fg">Device approved</p>
              <p className="text-fg-secondary">
                You can close this tab. The client finishes connecting on its own.
              </p>
              <Link to="/clients" className="text-accent hover:underline">
                View connected clients
              </Link>
            </div>
          )}

          {outcome === 'denied' && (
            <div role="status" className="space-y-3 text-center">
              <X className="mx-auto h-6 w-6 text-status-error" aria-hidden />
              <p className="text-sm font-medium text-fg">Request denied</p>
              <p className="text-fg-secondary">The client was not given access.</p>
            </div>
          )}

          {outcome === null && !code && (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (draft.trim()) setParams({ code: draft.trim() });
              }}
            >
              <Field
                label="Code from your terminal"
                htmlFor="device-code"
                hint="Shown by `hsc connect`, for example BCDF-GHJK."
              >
                <Input
                  id="device-code"
                  mono
                  autoFocus
                  autoComplete="off"
                  autoCapitalize="characters"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="XXXX-XXXX"
                />
              </Field>
              <Button type="submit" variant="primary" size="md" className="w-full" disabled={!draft.trim()}>
                Continue
              </Button>
            </form>
          )}

          {outcome === null && code && request.isLoading && (
            <p className="text-center text-fg-secondary" role="status">
              Looking up request…
            </p>
          )}

          {outcome === null && code && request.isError && (
            <div className="space-y-3">
              <p
                role="alert"
                className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
              >
                {describe(request.error)}
              </p>
              <Button variant="secondary" onClick={() => setParams({})}>
                Enter a different code
              </Button>
            </div>
          )}

          {outcome === null && request.data && !pending && (
            <p
              role="alert"
              className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
            >
              This request was already {request.data.status === 'denied' ? 'denied' : 'approved'}.
            </p>
          )}

          {outcome === null && request.data && pending && (
            <div className="space-y-4">
              <div className="rounded border border-border bg-bg-surface p-4 text-center">
                <div className="text-2xs uppercase tracking-wide text-fg-secondary">
                  Confirm this code matches your terminal
                </div>
                <div
                  className="mt-1 font-mono text-2xl font-semibold tracking-widest text-fg"
                  data-testid="user-code"
                >
                  {request.data.userCode}
                </div>
              </div>

              <dl className="divide-y divide-border rounded border border-border bg-bg-surface px-3.5 py-1">
                <Row label="Device name" value={request.data.clientName || 'Unnamed device'} />
                <Row
                  label="Platform"
                  value={[request.data.os, request.data.arch].filter(Boolean).join(' / ') || 'Unknown'}
                />
                <Row label="Client version" value={request.data.clientVersion || 'Unknown'} />
                <Row label="Requested from" value={request.data.requestedFrom || 'Unknown'} />
              </dl>

              <div className="flex items-start gap-2.5 rounded border border-status-warning-border bg-status-warning-bg p-3 text-status-warning">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                <span>
                  Only approve if you started <code className="font-mono">hsc connect</code> yourself.
                  An approved device can read and write knowledge with your access.
                </span>
              </div>

              {decide.isError && (
                <p
                  role="alert"
                  className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error"
                >
                  {describe(decide.error)}
                </p>
              )}

              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  className="flex-1"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate(false)}
                >
                  Deny
                </Button>
                <Button
                  variant="primary"
                  className="flex-1"
                  disabled={decide.isPending}
                  onClick={() => decide.mutate(true)}
                >
                  {decide.isPending ? 'Working…' : 'Approve device'}
                </Button>
              </div>
            </div>
          )}
        </div>

        <p className="text-center text-2xs text-fg-secondary">
          <Link to="/overview" className="text-accent hover:underline">
            ← Back to HSC Console
          </Link>
        </p>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-2">
      <dt className="text-fg-secondary">{label}</dt>
      <dd className="truncate font-mono text-fg">{value}</dd>
    </div>
  );
}
