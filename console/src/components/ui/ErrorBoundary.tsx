import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './Button';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="rounded-md border border-status-error-border bg-status-error-bg p-5 text-xs"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-error" />
            <div className="space-y-2">
              <div className="text-sm font-semibold text-fg">
                Console view encountered an unexpected error
              </div>
              <p className="font-mono text-2xs text-fg-secondary">{this.state.error.message}</p>
              <div className="pt-1">
                <Button
                  size="xs"
                  variant="secondary"
                  onClick={() => this.setState({ error: null })}
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry view
                </Button>
              </div>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
