import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#081826] text-[#e6f4f5] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#0f2536] border border-[#ff5f6d]/40 rounded-3xl p-6 text-center space-y-3 shadow-2xl">
            <span className="text-3xl block">⚠️</span>
            <h2 className="text-lg font-bold text-white font-display">
              Something went wrong
            </h2>
            <p className="text-xs text-[#8fb0b8] break-words">
              An unexpected issue occurred while syncing your session. Please reload the page or sign in again.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl bg-[#0b7f86] text-white text-xs font-bold cursor-pointer"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
