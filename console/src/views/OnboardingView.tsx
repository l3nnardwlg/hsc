import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronRight, ChevronLeft, Terminal, ShieldCheck } from 'lucide-react';
import clsx from 'clsx';
import { useHscApi } from '../state/ApiContext';
import { formatHouseAddress, validateHouseAlias, validateStackAlias } from '../lib/hsci';
import { Button } from '../components/ui/Button';
import { CopyCodeRow } from '../components/ui/CopyButton';
import { Badge } from '../components/ui/Badge';
import { Field, Input, inputBase } from '../components/ui/Field';

const MIN_PASSWORD_LENGTH = 8;

const STEPS = [
  'Welcome',
  'Instance',
  'Administrator',
  'First House',
  'Connect Client',
  'Launch',
] as const;

export function OnboardingView() {
  const { api } = useHscApi();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [step, setStep] = useState(0);
  const [instanceName, setInstanceName] = useState(
    typeof window !== 'undefined' ? window.location.hostname : 'hsc.internal.lan',
  );
  const [adminDisplayName, setAdminDisplayName] = useState('');
  const [adminHandle, setAdminHandle] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminPasswordConfirm, setAdminPasswordConfirm] = useState('');
  const [firstHouseAlias, setFirstHouseAlias] = useState('workspace');
  const [firstHouseDescription, setFirstHouseDescription] = useState(
    'Shared architecture decisions and multi-agent engineering context.',
  );
  const [firstStackAlias, setFirstStackAlias] = useState('Core.v1');
  const [submitError, setSubmitError] = useState<string | null>(null);

  const serverOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://hsc.example.com';

  const houseCheck = useMemo(() => validateHouseAlias(firstHouseAlias), [firstHouseAlias]);
  const stackCheck = useMemo(() => validateStackAlias(firstStackAlias), [firstStackAlias]);

  const finishMutation = useMutation({
    mutationFn: () =>
      api.completeOnboarding({
        instanceName,
        adminDisplayName,
        adminHandle,
        adminEmail: adminEmail.trim() || undefined,
        adminPassword,
        firstHouseAlias: houseCheck.normalized,
        firstHouseDescription,
        firstStackAlias: stackCheck.normalized,
      }),
    onSuccess: (status) => {
      // The response is the fresh, authenticated instance status. Seed the cache with it so the
      // shell's first-run gate sees onboardingRequired=false before we leave this page.
      queryClient.setQueryData(['instance-status'], status);
      void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'instance-status' });
      navigate(
        `/houses/${encodeURIComponent(houseCheck.normalized)}/stacks/${encodeURIComponent(stackCheck.normalized)}`,
      );
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : 'Onboarding request failed.');
    },
  });

  const canAdvance = () => {
    if (step === 1) return instanceName.trim().length > 0;
    if (step === 2)
      return (
        adminHandle.trim().length > 0 &&
        adminDisplayName.trim().length > 0 &&
        adminPassword.length >= MIN_PASSWORD_LENGTH &&
        adminPassword === adminPasswordConfirm
      );
    if (step === 3) return houseCheck.valid && stackCheck.valid;
    return true;
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 px-4 py-10 sm:py-14">
      {/* Progress Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-4">
        {STEPS.map((label, idx) => {
          const done = idx < step;
          const current = idx === step;
          return (
            <button
              key={label}
              type="button"
              onClick={() => {
                if (idx <= step) setStep(idx);
              }}
              className={clsx(
                'flex items-center gap-1.5 text-xs font-medium',
                current ? 'text-fg' : done ? 'text-fg-secondary' : 'text-fg-muted',
              )}
            >
              <span
                className={clsx(
                  'flex h-5 w-5 items-center justify-center rounded-full border font-mono text-2xs',
                  current && 'border-accent-solid bg-accent-solid text-accent-fg',
                  done && 'border-status-success bg-status-success-bg text-status-success',
                  !current && !done && 'border-border bg-bg-surface text-fg-muted',
                )}
              >
                {done ? <Check className="h-3 w-3" /> : idx + 1}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </button>
          );
        })}
      </div>

      {/* Step Card */}
      <div className="space-y-6 rounded-lg border border-border bg-bg-elevated p-6 text-xs shadow-sm sm:p-8">
        {step === 0 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <Badge variant="mono">AGF HSC · Self-Hosted Setup</Badge>
            </div>
            <div>
              <h1 className="text-lg font-semibold text-fg">Welcome to AGF HSC</h1>
              <p className="mt-1 text-sm font-medium text-fg">Git for code. HSC for knowledge.</p>
              <p className="mt-2 text-fg-secondary leading-relaxed">
                This console manages your independent HSC server. Knowledge is organized into{' '}
                <strong className="text-fg">Houses</strong> (
                <code className="font-mono">/H&#123;&#125;</code>), versioned{' '}
                <strong className="text-fg">Stacks</strong> (
                <code className="font-mono">/S&#123;&#125;</code>), and addressable{' '}
                <strong className="text-fg">Chips</strong> (
                <code className="font-mono">/C&#123;&#125;/I</code>) synchronized across developer
                clients and AI agents over persistent WebSockets.
              </p>
            </div>
            <div className="flex items-start gap-2.5 rounded border border-border bg-bg-surface p-3">
              <ShieldCheck className="h-4 w-4 shrink-0 text-status-success mt-0.5" />
              <div className="text-fg-secondary">
                <strong className="text-fg">100% self-hosted:</strong> No AGF Studios account,
                external CDN, or outbound telemetry is required to configure or run this server.
              </div>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-fg">Configure Instance Name</h2>
              <p className="mt-0.5 text-fg-secondary">
                Identify this HSC server in the web console header and connected CLI profiles.
              </p>
            </div>
            <div>
              <label htmlFor="ob-instance" className="block font-medium text-fg mb-1">
                Instance Name / Hostname
              </label>
              <input
                id="ob-instance"
                type="text"
                value={instanceName}
                onChange={(e) => setInstanceName(e.target.value)}
                placeholder="hsc.internal.lan"
                className={`${inputBase} w-full font-mono`}
              />
              <p className="mt-1.5 text-2xs text-fg-secondary">
                Detected browser origin: <code className="font-mono text-fg">{serverOrigin}</code>
              </p>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-fg">Administrator Identity</h2>
              <p className="mt-0.5 text-fg-secondary">
                Configure the primary owner identity attributed to initial HSCI revisions and ACLs.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Display name" htmlFor="ob-admin-name">
                <Input
                  id="ob-admin-name"
                  autoComplete="name"
                  autoFocus
                  value={adminDisplayName}
                  onChange={(e) => setAdminDisplayName(e.target.value)}
                  placeholder="Jane Doe"
                />
              </Field>
              <Field label="Handle" htmlFor="ob-admin-handle" hint="Used to sign in.">
                <Input
                  id="ob-admin-handle"
                  mono
                  autoComplete="username"
                  value={adminHandle}
                  onChange={(e) => setAdminHandle(e.target.value)}
                  placeholder="jane"
                />
              </Field>
              <Field label="E-mail (optional)" htmlFor="ob-admin-email" className="sm:col-span-2">
                <Input
                  id="ob-admin-email"
                  type="email"
                  autoComplete="email"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="jane@example.com"
                />
              </Field>
              <Field
                label="Password"
                htmlFor="ob-admin-password"
                className="sm:col-span-2"
                hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
                error={
                  adminPassword.length > 0 && adminPassword.length < MIN_PASSWORD_LENGTH
                    ? `Password needs ${MIN_PASSWORD_LENGTH - adminPassword.length} more character(s).`
                    : undefined
                }
              >
                <Input
                  id="ob-admin-password"
                  type="password"
                  autoComplete="new-password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                />
              </Field>
              <Field
                label="Confirm password"
                htmlFor="ob-admin-password-confirm"
                className="sm:col-span-2"
                error={
                  adminPasswordConfirm.length > 0 && adminPasswordConfirm !== adminPassword
                    ? 'Passwords do not match.'
                    : undefined
                }
              >
                <Input
                  id="ob-admin-password-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={adminPasswordConfirm}
                  onChange={(e) => setAdminPasswordConfirm(e.target.value)}
                />
              </Field>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-fg">Create the First House</h2>
              <p className="mt-0.5 text-fg-secondary">
                Houses correspond to top-level projects or engineering domains.
              </p>
            </div>
            <div>
              <label htmlFor="ob-house" className="block font-medium text-fg mb-1">
                House Alias (RFC-0001 §2: lowercase ASCII letters &amp; numbers)
              </label>
              <input
                id="ob-house"
                type="text"
                value={firstHouseAlias}
                onChange={(e) => setFirstHouseAlias(e.target.value)}
                className={`${inputBase} w-full font-mono`}
              />
              <div className="mt-1 flex items-center justify-between text-2xs">
                <span className="font-mono text-fg-secondary">
                  Address: {formatHouseAddress(firstHouseAlias || 'house')}
                </span>
                {!houseCheck.valid && <span className="text-status-error">{houseCheck.error}</span>}
              </div>
            </div>
            <div>
              <label htmlFor="ob-stack" className="block font-medium text-fg mb-1">
                Initial Stack Alias
              </label>
              <input
                id="ob-stack"
                type="text"
                value={firstStackAlias}
                onChange={(e) => setFirstStackAlias(e.target.value)}
                className={`${inputBase} w-full font-mono`}
              />
            </div>
            <div>
              <label htmlFor="ob-desc" className="block font-medium text-fg mb-1">
                Description
              </label>
              <input
                id="ob-desc"
                type="text"
                value={firstHouseDescription}
                onChange={(e) => setFirstHouseDescription(e.target.value)}
                className={`${inputBase} w-full`}
              />
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-fg">Connect Your First Client</h2>
              <p className="mt-0.5 text-fg-secondary">
                Run the HSC CLI on your workstation or agent host to pair directly with{' '}
                <code className="font-mono text-fg">{serverOrigin}</code>.
              </p>
            </div>
            <div className="space-y-2">
              <div className="font-medium text-fg flex items-center gap-1.5">
                <Terminal className="h-3.5 w-3.5" />
                1. Pair client via browser authentication
              </div>
              <CopyCodeRow prefix="$" code={`hsc connect --server ${serverOrigin}`} />
            </div>
            <div className="space-y-2">
              <div className="font-medium text-fg">
                2. Verify status and subscribe to your Stack
              </div>
              <CopyCodeRow prefix="$" code="hsc status" />
              <CopyCodeRow
                prefix="$"
                code={`hsc watch ${houseCheck.normalized}/${stackCheck.normalized}`}
              />
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-fg">Ready to Open the Console</h2>
              <p className="mt-0.5 text-fg-secondary">
                Review your initial HSC instance configuration before finalizing setup.
              </p>
            </div>
            <div className="divide-y divide-border rounded border border-border bg-bg-surface px-3.5 py-1 font-mono text-xs">
              <div className="flex justify-between py-2">
                <span className="text-fg-secondary">Instance</span>
                <span className="text-fg">{instanceName}</span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-fg-secondary">Administrator</span>
                <span className="text-fg">
                  {adminDisplayName} (@{adminHandle})
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-fg-secondary">Initial HSCI Context</span>
                <span className="text-fg">
                  /H&#123;{houseCheck.normalized}&#125;/S&#123;
                  {stackCheck.normalized}&#125;
                </span>
              </div>
            </div>
            {submitError && (
              <div className="rounded border border-status-error-border bg-status-error-bg px-3 py-2 text-status-error">
                {submitError}
              </div>
            )}
          </div>
        )}

        {/* Navigation Footer */}
        <div className="flex items-center justify-between border-t border-border pt-4">
          {step > 0 ? (
            <Button variant="secondary" onClick={() => setStep((s) => s - 1)}>
              <ChevronLeft className="h-3.5 w-3.5" />
              Back
            </Button>
          ) : (
            <span />
          )}

          {step < STEPS.length - 1 ? (
            <Button
              variant="primary"
              disabled={!canAdvance()}
              onClick={() => setStep((s) => s + 1)}
            >
              Continue
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={finishMutation.isPending}
              onClick={() => finishMutation.mutate()}
            >
              {finishMutation.isPending ? 'Initializing...' : 'Complete & Open Console'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
