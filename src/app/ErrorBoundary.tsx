import { Component, type ReactNode } from "react";
import { button } from "../windows/panel/controls";

type Props = {
  children: ReactNode;
};

type State = {
  failed: boolean;
};

export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="paa-shell grid h-full place-items-center bg-white p-3 text-center">
          <button
            type="button"
            className={button.secondary}
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
