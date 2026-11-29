import { Component } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F1F8F7] dark:bg-[#101B20] p-6">
          <div className="max-w-md w-full bg-white dark:bg-[#1B3037] border border-[#E2EAE9] dark:border-[#30464C] rounded-xl p-6 space-y-4 text-center">
            <div className="w-11 h-11 mx-auto rounded-lg bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 flex items-center justify-center">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-[#123F46] dark:text-[#EAF3F3]">
                Something went wrong
              </h1>
              <p className="mt-1 text-xs text-[#25343A]/75 dark:text-[#A9BEC0]">
                {this.state.errorMessage}
              </p>
            </div>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#087F8C] text-white hover:bg-[#123F46] dark:bg-[#19A7A0] dark:text-[#0B171B] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Try Again</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
