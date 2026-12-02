import React from "react";

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error("[MARSALA QUEST UI ERROR]", error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetSession = () => {
    try {
      localStorage.removeItem("marsala_quest_jwt");
    } catch {
      // Ignora errori storage
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="h-[100dvh] w-screen bg-[#0b0e1a] text-[#f4f1de] flex items-center justify-center p-4">
        <div className="nes-box-gold max-w-md w-full p-5 text-center space-y-4">
          <p className="text-5xl">👾</p>
          <h1 className="font-pixel text-xs text-[#ff4d6d] leading-snug">
            ERRORE DI SISTEMA 8-BIT
          </h1>
          <p className="text-xl text-[#cbd5e1] leading-snug">
            Qualcosa è andato storto durante il caricamento della schermata.
            Ricarica l’app per riprendere la tua esplorazione a Marsala.
          </p>
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="nes-btn w-full py-3 bg-[#38e54d] text-black text-[9px]"
            >
              🔄 RICARICA MARSALA QUEST
            </button>
            <button
              type="button"
              onClick={this.handleResetSession}
              className="nes-btn w-full py-2.5 bg-[#26335c] text-white text-[8px]"
            >
              🔑 TORNA AL LOGIN
            </button>
          </div>
        </div>
      </div>
    );
  }
}
