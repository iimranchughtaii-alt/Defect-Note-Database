import React from 'react';
import { AlertTriangle, LogOut, RotateCcw } from 'lucide-react';
import { signOutFirebase } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  resetting: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', resetting: false };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    let readable = error?.message || 'An unexpected error occurred.';
    try {
      const parsed = JSON.parse(readable) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        readable = `${parsed.error}${parsed.path ? ` (${parsed.operationType ?? 'sync'} @ ${parsed.path})` : ''}`;
      }
    } catch {
      // Non-JSON error message
    }
    return {
      hasError: true,
      message: readable,
    };
  }

  handleResetAndSignOut = async () => {
    this.setState({ resetting: true });
    try {
      localStorage.removeItem('royal_fan_qc_cached_session_v1');
      localStorage.removeItem('royal_fan_qc_offline_queue_v1');
      localStorage.removeItem('royal_fan_qc_db_workspace_id_v1');
    } catch {
      // Ignore storage restrictions
    }
    try {
      await signOutFirebase();
    } catch {
      // Ignore sign-out errors
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-xs">
            <AlertTriangle className="mx-auto h-10 w-10 text-red-700" />
            <h1 className="mt-3 font-display text-lg font-bold text-slate-900">
              Sync or Application Error
            </h1>
            <p className="mt-2 break-words text-xs leading-relaxed text-slate-600">
              {this.state.message}
            </p>
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                type="button"
                disabled={this.state.resetting}
                onClick={() => window.location.reload()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reload Defect Note Database</span>
              </button>
              <button
                type="button"
                disabled={this.state.resetting}
                onClick={() => void this.handleResetAndSignOut()}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>{this.state.resetting ? 'Resetting...' : 'Reset Sync & Sign Out'}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
