import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useHscApi } from '../state/ApiContext';
import { Button } from '../components/ui/Button';
import { inputBase } from '../components/ui/Field';

export function SettingsPasswordCard() {
  const { api } = useHscApi();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () => api.changePassword(currentPassword, newPassword),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setLocalError(null);
      setSuccessMsg('Password updated. Other active sessions have been revoked.');
    },
    onError: (err) => {
      setSuccessMsg(null);
      setLocalError(err instanceof Error ? err.message : 'Failed to update password.');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSuccessMsg(null);
    if (newPassword.trim().length < 8) {
      setLocalError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setLocalError('New password and confirmation do not match.');
      return;
    }
    setLocalError(null);
    mutation.mutate();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 pt-4">
      <div>
        <h3 className="text-xs font-semibold text-fg">Change Account Password</h3>
        <p className="text-2xs text-fg-secondary">
          Updating your password automatically revokes all other active web sessions.
        </p>
      </div>
      <div className="grid max-w-md gap-2.5">
        <label className="space-y-1 text-2xs text-fg-secondary">
          <span>Current password</span>
          <input
            type="password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className={inputBase}
          />
        </label>
        <label className="space-y-1 text-2xs text-fg-secondary">
          <span>New password (min. 8 characters)</span>
          <input
            type="password"
            required
            autoComplete="new-password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={inputBase}
          />
        </label>
        <label className="space-y-1 text-2xs text-fg-secondary">
          <span>Confirm new password</span>
          <input
            type="password"
            required
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={inputBase}
          />
        </label>
      </div>
      {localError && <p className="text-2xs text-status-error">{localError}</p>}
      {successMsg && <p className="text-2xs text-status-success">{successMsg}</p>}
      <Button type="submit" variant="secondary" disabled={mutation.isPending}>
        <KeyRound className="h-3.5 w-3.5" />
        {mutation.isPending ? 'Updating password…' : 'Update Password'}
      </Button>
    </form>
  );
}
