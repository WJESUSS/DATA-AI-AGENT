import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { sendAssistantMessage } from '../../services/analysisService';
import { ChatAttachment, ChatMessage } from '../../types/platform';
import { formatRelativeTime, uid } from '../../utils/formatters';
import { Button, CodeBlock, ErrorBanner, Panel, SectionHeader } from '../ui/Primitives';
import { AnalyticsAreaChart, AnalyticsBarChart } from '../charts/AnalyticsCharts';

const CHAT_SUGGESTIONS = [
  'Resuma os principais indicadores desta base e gere um gráfico.',
  'Escreva uma consulta SQL para listar os maiores resultados.',
  'Gere um script Python com pandas para agrupar os dados.',
];

function renderFormattedText(text: string): React.ReactNode {
  return text.split('\n').map((line, i) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return (
      <p key={i} className={i > 0 ? 'mt-2' : ''}>
        {parts.map((part, j) => {
          if (part.startsWith('**') && part.endsWith('**')) {
            return (
              <strong key={j} className="font-semibold text-white">
                {part.slice(2, -2)}
              </strong>
            );
          }
          return <React.Fragment key={j}>{part}</React.Fragment>;
        })}
      </p>
    );
  });
}

const AttachmentRenderer: React.FC<{ att: ChatAttachment }> = ({ att }) => {
  if (att.type === 'metrics' && att.metrics) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-3">
        {att.metrics.map((m) => (
          <div
            key={m.label}
            className="p-3 rounded-lg bg-[#0A0B10] border border-white/[0.08]"
          >
            <p className="text-[11px] text-[#A0A5B0]">{m.label}</p>
            <p className="mt-1 font-display text-base font-semibold text-white tabular-nums">
              {m.value}
            </p>
            {m.delta && (
              <p className="text-[11px] text-[#00E5FF] tabular-nums">{m.delta}</p>
            )}
          </div>
        ))}
      </div>
    );
  }

  if (att.type === 'chart' && att.chartData) {
    return (
      <div className="mt-3 p-4 rounded-lg bg-[#0A0B10] border border-white/[0.08]">
        {att.title && (
          <p className="text-xs font-medium text-white mb-3">{att.title}</p>
        )}
        {att.chartType === 'area' ? (
          <AnalyticsAreaChart
            data={att.chartData}
            primaryLabel={att.seriesLabels?.primary || 'Valor'}
            secondaryLabel={att.seriesLabels?.secondary}
            height={200}
          />
        ) : (
          <AnalyticsBarChart
            data={att.chartData}
            primaryLabel={att.seriesLabels?.primary || 'Valor'}
            height={200}
          />
        )}
      </div>
    );
  }

  if (att.type === 'table' && att.columns && att.rows) {
    return (
      <div className="mt-3 rounded-lg border border-white/[0.08] overflow-x-auto bg-[#0A0B10]">
        {att.title && (
          <div className="px-3.5 py-2 border-b border-white/[0.06] text-xs font-medium text-white">
            {att.title}
          </div>
        )}
        <table className="w-full text-xs text-left">
          <thead>
            <tr className="border-b border-white/[0.06] text-[#A0A5B0]">
              {att.columns.map((c) => (
                <th key={c} className="px-3.5 py-2 font-medium whitespace-nowrap">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {att.rows.map((row, idx) => (
              <tr key={idx} className="hover:bg-white/[0.02]">
                {row.map((cell, cIdx) => (
                  <td
                    key={cIdx}
                    className="px-3.5 py-2 text-[#E4E7EE] tabular-nums whitespace-nowrap"
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (att.type === 'code' && att.code && att.language) {
    return (
      <div className="mt-3">
        <CodeBlock code={att.code} language={att.language} title={att.title} />
      </div>
    );
  }

  return null;
};

export const ChatView: React.FC = () => {
  const {
    datasets,
    selectedDatasetId,
    setSelectedDatasetId,
    chatSessions,
    activeChatId,
    setActiveChatId,
    createChatSession,
    updateChatSession,
    deleteChatSession,
    logActivity,
    setSystemStatus,
  } = usePlatform();

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const activeSession =
    chatSessions.find((s) => s.id === activeChatId) || chatSessions[0];
  const selectedDataset =
    datasets.find((d) => d.id === selectedDatasetId) || datasets[0];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages.length, sending]);

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text) {
      setError('Digite uma mensagem antes de enviar.');
      return;
    }

    setError(null);
    let session = activeSession;
    if (!session) {
      const id = createChatSession(selectedDataset?.id);
      session = {
        id,
        title: text.slice(0, 38),
        datasetId: selectedDataset?.id,
        updatedAt: new Date().toISOString(),
        messages: [],
      };
    }

    const userMessage: ChatMessage = {
      id: uid('msg'),
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
      datasetId: selectedDataset?.id,
    };

    const updatedWithUser = {
      ...session,
      title: session.messages.length === 0 ? (text.length > 42 ? `${text.slice(0, 42)}...` : text) : session.title,
      updatedAt: new Date().toISOString(),
      messages: [...session.messages, userMessage],
    };

    updateChatSession(updatedWithUser);
    setInput('');
    setSending(true);
    setSystemStatus('processing');

    const res = await sendAssistantMessage(text, selectedDataset);
    setSending(false);
    setSystemStatus('online');

    if (!res.ok || !res.data) {
      setError(res.error || 'Erro ao processar resposta do assistente.');
      return;
    }

    updateChatSession({
      ...updatedWithUser,
      updatedAt: new Date().toISOString(),
      messages: [...updatedWithUser.messages, res.data],
    });

    logActivity({
      type: 'chat',
      title: 'Interação no Chat com IA',
      description: text.length > 60 ? `${text.slice(0, 60)}...` : text,
      route: 'chat',
    });
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Chat com IA"
        description="Converse sobre suas bases de dados e receba respostas organizadas com métricas, gráficos, tabelas e código SQL/Python."
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => createChatSession(selectedDataset?.id)}
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>Nova conversa</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[calc(100vh-230px)]">
        {/* Lista de conversas */}
        <Panel className="lg:col-span-3 flex flex-col overflow-hidden max-h-[680px]">
          <div className="px-4 py-3 border-b border-white/[0.08]">
            <p className="text-xs font-semibold text-white">Conversas</p>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.06]">
            {chatSessions.length === 0 ? (
              <p className="p-4 text-xs text-[#6E7484]">
                Nenhuma conversa iniciada ainda.
              </p>
            ) : (
              chatSessions.map((session) => {
                const isActive = session.id === activeSession?.id;
                return (
                  <div
                    key={session.id}
                    className={`group flex items-start justify-between gap-2 px-3.5 py-3 transition-colors ${
                      isActive ? 'bg-[#00E5FF]/[0.08]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveChatId(session.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-medium text-white truncate">
                        {session.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#6E7484] tabular-nums">
                        {session.messages.length} mensagens · {formatRelativeTime(session.updatedAt)}
                      </p>
                    </button>
                    {chatSessions.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deleteChatSession(session.id)}
                        aria-label="Excluir conversa"
                        className="opacity-0 group-hover:opacity-100 p-1 text-[#6E7484] hover:text-rose-400 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </Panel>

        {/* Área de mensagens */}
        <Panel className="lg:col-span-9 flex flex-col overflow-hidden h-[680px]">
          {/* Barra superior da conversa */}
          <div className="px-5 py-3 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                {activeSession?.title || 'Nova conversa'}
              </p>
              <p className="text-[11px] text-[#6E7484]">
                Assistente analítico · pronto para conexão com Gemini
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="chat-dataset" className="text-[11px] text-[#A0A5B0]">
                Base:
              </label>
              <select
                id="chat-dataset"
                value={selectedDatasetId}
                onChange={(e) => setSelectedDatasetId(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#00E5FF] max-w-[190px]"
              >
                {datasets.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Lista de mensagens */}
          <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
            {(!activeSession || activeSession.messages.length === 0) && (
              <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8">
                <div className="w-11 h-11 rounded-xl bg-[#00E5FF]/[0.1] border border-[#00E5FF]/25 flex items-center justify-center mb-4">
                  <Sparkles className="w-5 h-5 text-[#00E5FF]" />
                </div>
                <h3 className="text-base font-semibold text-white">
                  Como posso ajudar na análise hoje?
                </h3>
                <p className="mt-1.5 text-sm text-[#A0A5B0]">
                  Faça perguntas sobre a base selecionada para receber resumos executivos, gráficos, tabelas e consultas SQL ou Python.
                </p>
                <div className="mt-5 flex flex-col gap-2 w-full">
                  {CHAT_SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => handleSend(s)}
                      className="px-4 py-2.5 rounded-lg bg-[#0D0F17] border border-white/[0.08] hover:border-[#00E5FF]/40 text-xs text-[#D1D5DB] hover:text-white text-left transition-colors cursor-pointer"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {activeSession?.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[82%] rounded-xl px-4 py-3.5 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[#7C5CFF]/20 border border-[#7C5CFF]/35 text-white'
                      : 'bg-[#141724] border border-white/[0.08] text-[#D7DBE3] w-full'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 mb-1.5 text-[11px]">
                    <span className="font-medium text-white">
                      {msg.role === 'user' ? 'Você' : 'DATA AI AGENT'}
                    </span>
                    <span className="text-[#6E7484] tabular-nums">
                      {formatRelativeTime(msg.timestamp)}
                    </span>
                  </div>
                  <div className="text-sm">{renderFormattedText(msg.content)}</div>
                  {msg.attachments?.map((att, idx) => (
                    <AttachmentRenderer key={idx} att={att} />
                  ))}
                </div>
              </div>
            ))}

            {sending && (
              <div className="flex justify-start">
                <div className="rounded-xl px-4 py-3 bg-[#141724] border border-white/[0.08] text-xs text-[#A0A5B0] flex items-center gap-2.5">
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-[#00E5FF] border-t-transparent animate-spin" />
                  <span>Analisando dados e estruturando resposta...</span>
                </div>
              </div>
            )}

            <div ref={endRef} />
          </div>

          {/* Campo de mensagem */}
          <div className="p-4 border-t border-white/[0.08] bg-[#0D0F17] shrink-0 space-y-2.5">
            {error && <ErrorBanner message={error} onDismiss={() => setError(null)} />}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-end gap-2.5"
            >
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Pergunte sobre tendências, SQL, Python ou KPIs da base selecionada..."
                className="flex-1 min-h-[42px] max-h-32 px-3.5 py-2.5 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white placeholder:text-[#6E7484] focus:outline-none focus:border-[#00E5FF] resize-none"
              />
              <Button type="submit" loading={sending} className="h-[42px] px-4">
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Enviar</span>
              </Button>
            </form>
          </div>
        </Panel>
      </div>
    </div>
  );
};
