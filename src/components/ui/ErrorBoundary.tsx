import React from 'react';
import { AlertCircle, RefreshCw, Sparkles, WifiOff } from 'lucide-react';
import { isChunkLoadError, isNetworkError, triggerSafeChunkReload } from '../../utils/lazyWithRetry';

type ErrorKind = 'chunk' | 'network' | 'permission' | 'generic';

interface ErrorBoundaryState {
  hasError: boolean;
  kind: ErrorKind;
  title: string;
  message: string;
  detail?: string;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  variant?: 'fullscreen' | 'inline';
  onReset?: () => void;
}

function classifyError(error: Error): Omit<ErrorBoundaryState, 'hasError'> {
  const rawMessage = error?.message || '';

  if (isChunkLoadError(error)) {
    return {
      kind: 'chunk',
      title: 'Nova versão pronta para uso',
      message:
        'Enquanto esta página ficou em espera, a plataforma recebeu uma atualização ou a conexão pausou brevemente. Atualize para continuar normalmente sem perder seus dados salvos.',
      detail: rawMessage,
    };
  }

  try {
    const parsed = JSON.parse(rawMessage) as { error?: string; operationType?: string };
    if (parsed?.error) {
      if (parsed.error.toLowerCase().includes('permission')) {
        return {
          kind: 'permission',
          title: 'Acesso não autorizado',
          message:
            'Sua sessão não possui permissão para visualizar estes dados na nuvem. Verifique seu login e tente novamente.',
          detail: parsed.error,
        };
      }
      return {
        kind: 'generic',
        title: 'Não foi possível concluir a ação',
        message: `Ocorreu uma instabilidade ao processar (${parsed.operationType || 'dados'}). Tente novamente em instantes.`,
        detail: parsed.error,
      };
    }
  } catch {
    // Segue para classificação padrão
  }

  if (isNetworkError(error)) {
    return {
      kind: 'network',
      title: 'Conexão momentaneamente indisponível',
      message:
        'Não conseguimos carregar esta tela agora. Verifique sua conexão com a internet ou aguarde alguns segundos e tente novamente.',
      detail: rawMessage,
    };
  }

  return {
    kind: 'generic',
    title: 'Algo interrompeu esta tela',
    message:
      'Encontramos uma instabilidade inesperada ao exibir este módulo. Você pode tentar recarregar para continuar trabalhando.',
    detail: rawMessage || undefined,
  };
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      kind: 'generic',
      title: '',
      message: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const info = classifyError(error);
    return { hasError: true, ...info };
  }

  componentDidCatch(error: Error) {
    if (isChunkLoadError(error)) {
      triggerSafeChunkReload();
    }
    console.error('Erro capturado pelo ErrorBoundary:', error);
  }

  handleReload = () => {
    this.setState({ hasError: false, kind: 'generic', title: '', message: '', detail: undefined });
    window.location.reload();
  };

  handleRetry = () => {
    this.setState({ hasError: false, kind: 'generic', title: '', message: '', detail: undefined });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      const { kind, title, message, detail } = this.state;
      const isInline = this.props.variant === 'inline';

      const iconWrap =
        kind === 'chunk'
          ? 'bg-brand-blue-soft border-brand-blue/35 text-brand-blue'
          : kind === 'network'
          ? 'bg-amber-500/12 border-amber-500/35 text-status-warning'
          : 'bg-rose-500/12 border-rose-500/30 text-status-danger';

      const Icon =
        kind === 'chunk' ? Sparkles : kind === 'network' ? WifiOff : AlertCircle;

      const primaryLabel =
        kind === 'chunk'
          ? 'Atualizar agora'
          : kind === 'network'
          ? 'Tentar novamente'
          : 'Recarregar plataforma';

      return (
        <div
          className={
            isInline
              ? 'min-h-[380px] w-full flex items-center justify-center p-4 sm:p-6'
              : 'min-h-screen w-full bg-canvas text-ink flex items-center justify-center p-6'
          }
        >
          <div className="glass-panel max-w-md w-full rounded-2xl p-6 sm:p-7 space-y-5 relative overflow-hidden">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-brand-blue/60 to-transparent"
              aria-hidden="true"
            />

            <div className={`w-11 h-11 rounded-xl border flex items-center justify-center ${iconWrap}`}>
              <Icon className="w-5 h-5" />
            </div>

            <div className="space-y-2">
              <h1 className="font-display text-lg sm:text-xl font-semibold text-ink tracking-tight text-balance">
                {title}
              </h1>
              <p className="text-sm text-ink-muted leading-relaxed">{message}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={kind === 'network' && isInline ? this.handleRetry : this.handleReload}
                className="neon-btn inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-sm font-medium transition-all cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{primaryLabel}</span>
              </button>

              {isInline && kind !== 'network' && (
                <button
                  type="button"
                  onClick={this.handleRetry}
                  className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-line bg-fill-subtle hover:bg-fill-hover text-sm font-medium text-ink transition-colors cursor-pointer"
                >
                  Tentar novamente
                </button>
              )}
            </div>

            {detail && (
              <details className="pt-2 border-t border-line text-xs text-ink-subtle">
                <summary className="cursor-pointer hover:text-ink-muted transition-colors select-none">
                  Detalhes técnicos
                </summary>
                <p className="mt-2 font-mono text-[11px] leading-relaxed break-all opacity-80">
                  {detail}
                </p>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
