import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error.message || 'An unexpected error occurred.' };
  }

  render() {
    if (this.state.hasError) {
      let parsedMsg = this.state.errorMessage;
      try {
        const parsed = JSON.parse(this.state.errorMessage);
        if (parsed.error) {
          parsedMsg = `${parsed.error} (${parsed.operationType} on ${parsed.path || 'database'})`;
        }
      } catch {
        // Keep plain message
      }

      return (
        <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E6E0D4] rounded-2xl p-8">
            <h1 className="text-xl font-semibold text-[#1F2421] mb-2">
              Something interrupted your session
            </h1>
            <p className="text-sm text-[#5C635E] mb-6 leading-relaxed">{parsedMsg}</p>
            <button
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] transition-colors"
            >
              Reload QueueLess
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
