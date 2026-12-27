import { copyDiagnostic, diagnosticJson } from '../services/diagnostics';
import { useEffect, useRef, useState } from 'react';
import { ComposerBar } from '../components/ComposerBar';
import { SystemStatus } from '../components/SystemStatus';
import { Icon } from '../components/Icon';
import { NotificationPanel, type UniversalInboxProps } from '../components/NotificationPanel';
import { ExecutionTimeline } from '../components/ExecutionTimeline';
import { MarkdownText } from '../components/MarkdownText';
import type { InboxThreadRecord } from '../services/inbox/inboxCache';
import { runPython } from '../services/pythonBridge';
import type {
  ChatMessage,
  ChatThread,
  DiagnosticActionId,
  FieldToolId,
  InlineBannerState,
  ProjectConfig,
} from '../types';

interface MainChatProps {
  thread: ChatThread;
  savedMessageIds:string[]; onToggleSaved:(msg:ChatMessage)=>void; draftInsert:string|null; onConsumeDraft:()=>void; onAttachFile:(file:File)=>Promise<void>;
  activeProject: ProjectConfig;
  modelShortLabel: string;
  mcpLiveCount: number;
  isStreaming: boolean;
  streamingMessageId: string | null;
  isOffline: boolean;
  bannerError: InlineBannerState | null;
  onDismissBanner: () => void;
  onOpenLockbox: () => void;
  onOpenHistoryDrawer: () => void;
  onOpenSettingsDrawer: () => void;
  onOpenInferenceSheet: () => void;
  onOpenConnectors: () => void;
  onOpenFieldTool: (toolId: FieldToolId) => void;
  universalInbox?: UniversalInboxProps;
  attachedInboxThread?: InboxThreadRecord | null;
  onOpenAttachedInboxThread?: () => void;
  onDetachInboxThread?: () => void;
  onSendMessage: (text: string, attachments: string[]) => void;
  onStopStreaming: () => void;
  onResolveConfirmation: (
    messageId: string,
    decision: 'approved_once' | 'always_allowed' | 'denied'
  ) => void;
  onDiagnosticAction?: (actionId: DiagnosticActionId) => void;
  onUndoMemoryWrite?: (messageId: string, receiptId: string) => void;
  onBannerError: (banner: InlineBannerState) => void;
  onToast: (msg: string) => void;
}

function SyntaxPython({ code }: { code: string }) {
  const lines = code.split('\n');
  return (
    <pre className="max-w-full font-mono aether-code-text text-on-surface overflow-x-auto leading-relaxed">
      <code>
        {lines.map((line, i) => {
          const highlighted = line.split(
            /(\bimport\b|\bas\b|\bFalse\b|\bTrue\b|\bprint\b|\blambda\b|"[^"]*"|f"[^"]*")/g
          );
          return (
            <div key={i}>
              {highlighted.map((part, j) => {
                if (part === 'import' || part === 'as' || part === 'lambda') {
                  return (
                    <span key={j} className="text-secondary">
                      {part}
                    </span>
                  );
                }
                if (part === 'False' || part === 'True' || part === 'print') {
                  return (
                    <span key={j} className="text-primary">
                      {part}
                    </span>
                  );
                }
                if ((part.startsWith('"') || part.startsWith('f"')) && part.endsWith('"')) {
                  return (
                    <span key={j} className="text-tertiary">
                      {part}
                    </span>
                  );
                }
                return <span key={j}>{part}</span>;
              })}
            </div>
          );
        })}
      </code>
    </pre>
  );
}

function AssistantMessageBlock({
  message,
  isActiveStreaming,
  onResolveConfirmation,
  onDiagnosticAction,
  onUndoMemoryWrite,
  onOpenLockbox,
  onOpenFieldTool,
  onToast,
}: {
  message: ChatMessage;
  isActiveStreaming: boolean;
  onResolveConfirmation: (
    messageId: string,
    decision: 'approved_once' | 'always_allowed' | 'denied'
  ) => void;
  onDiagnosticAction?: (actionId: DiagnosticActionId) => void;
  onUndoMemoryWrite?: (messageId: string, receiptId: string) => void;
  onOpenLockbox: () => void;
  onOpenFieldTool: (toolId: FieldToolId) => void;
  onToast: (msg: string) => void;
}) {
  const [openToolIds, setOpenToolIds] = useState<string[]>(() =>
    (message.tools ?? []).filter((t) => t.defaultOpen).map((t) => t.id)
  );
  const [terminalCollapsed, setTerminalCollapsed] = useState(false);
  const [reasoningOpen, setReasoningOpen] = useState(false);
  const [liveStdout, setLiveStdout] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<string | null>(null);

  const toggleTool = (id: string) => {
    setOpenToolIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const showTerminal =
    message.terminal &&
    (!message.tools || openToolIds.includes('tool-python') || openToolIds.length === 0);

  const handleRerunPython = async () => {
    if (!message.terminal) return;
    const result = await runPython(message.terminal.code);
    setLiveStdout(result.stdout);
    setLiveStatus(`exit ${result.exitCode} · ${result.durationMs}ms`);
    onToast(`Executed ${message.terminal.filename} via runPython()`);
  };

  return (
    <article className="flex flex-col gap-gutter-sm min-w-0 max-w-full">
      <div className="flex items-center gap-gutter-sm flex-wrap">
        <div className="w-6 h-6 rounded-full bg-gradient-to-br from-sapphire to-amethyst flex items-center justify-center text-obsidian shrink-0">
          <Icon name="auto_awesome" className="text-body-md" />
        </div>
        <span className="font-title text-title-md text-on-surface">Aether</span>
        <span className="font-mono text-mono-sm text-electric-blue tabular-nums">
          {message.timestamp}
        </span>
        {message.latencyMs !== undefined && (
          <span className="font-mono text-mono-sm text-outline tabular-nums">
            · {message.latencyMs}ms
          </span>
        )}
      </div>

      {/* Ordered Step-by-Step Execution Timeline (Live while running, collapses on completion) */}
      {((message.executionSteps && message.executionSteps.length > 0) ||
        (message.memoryWrites && message.memoryWrites.length > 0)) && (
        <ExecutionTimeline
          steps={message.executionSteps ?? []}
          memoryWrites={message.memoryWrites}
          isActiveStreaming={isActiveStreaming}
          onDiagnosticAction={onDiagnosticAction}
          onUndoMemoryWrite={
            onUndoMemoryWrite
              ? (receiptId) => onUndoMemoryWrite(message.id, receiptId)
              : undefined
          }
        />
      )}

      {(message.reasoning || message.executionSteps?.length || message.requestSnapshot) && (
        <button type="button" className="self-start min-h-[44px] inline-flex items-center gap-2 px-3 rounded-full border border-outline-variant/60 text-secondary font-mono text-mono-sm"
          onClick={() => void copyDiagnostic(diagnosticJson({ request: message.requestSnapshot ?? 'Not retained for older messages', executionSteps: message.executionSteps, tools: message.tools, response: message.content, reasoning: message.reasoning, latencyMs: message.latencyMs, error: message.errorCode })).then(() => onToast('Diagnostic copied · may contain private chat content')).catch(() => onToast('Clipboard unavailable'))}>
          <Icon name="content_copy" /> Copy trace
        </button>
      )}
      {/* Collapsible Reasoning Trace */}
      {message.reasoning && (
        <div className="flex flex-col gap-gutter-xs max-w-full">
          <button
            type="button"
            onClick={() => setReasoningOpen((prev) => !prev)}
            className="self-start min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surface/75 border border-outline-variant/60 text-secondary font-mono text-mono-sm active:scale-95 transition-transform cursor-pointer"
          >
            <Icon name="psychology" className="text-body-sm" />
            <span>Reasoning trace</span>
            <Icon name={reasoningOpen ? 'expand_less' : 'expand_more'} className="text-body-sm" />
          </button>
          {reasoningOpen && (
            <div className="max-w-full overflow-x-auto p-gutter-md rounded-DEFAULT bg-surface/70 border border-amethyst/35 font-mono text-mono-sm text-on-surface-variant whitespace-pre-wrap break-words">
              {message.reasoning}
            </div>
          )}
        </div>
      )}

      {/* Inline Collapsible Tool Call Chips (44px min height, max-w-full scroll-safe) */}
      {message.tools && message.tools.length > 0 && (
        <div className="flex flex-col gap-gutter-xs max-w-full">
          <div className="flex flex-wrap items-center gap-1.5 max-w-full">
            {message.tools.map((tool) => {
              const isOpen = openToolIds.includes(tool.id);
              const iconColor =
                tool.accent === 'success'
                  ? 'text-success'
                  : tool.accent === 'secondary'
                  ? 'text-secondary'
                  : 'text-primary';
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    if (tool.fieldToolId) {
                      onOpenFieldTool(tool.fieldToolId);
                    } else {
                      toggleTool(tool.id);
                    }
                  }}
                  className={`min-h-[44px] max-w-full inline-flex items-center gap-1.5 px-3 rounded-full backdrop-blur-md border transition-colors cursor-pointer ${
                    tool.fieldToolId
                      ? 'bg-sapphire/15 border-sapphire/55 text-primary'
                      : isOpen
                      ? 'bg-surface-container-low/95 border-sapphire/50 text-primary'
                      : 'bg-surface/75 border-outline-variant/60 text-on-surface'
                  }`}
                >
                  <Icon name={tool.icon} className={`text-body-md shrink-0 ${iconColor}`} />
                  <span className="font-mono text-mono-sm truncate">{tool.label}</span>
                  <Icon
                    name={
                      tool.fieldToolId
                        ? 'open_in_new'
                        : isOpen
                        ? 'expand_less'
                        : 'expand_more'
                    }
                    className={`text-body-md shrink-0 ${
                      tool.fieldToolId || isOpen ? 'text-primary' : 'text-outline'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          {message.tools
            .filter((tool) => tool.id !== 'tool-python' && openToolIds.includes(tool.id))
            .map((tool) => (
              <div
                key={`${tool.id}-detail`}
                className="max-w-full overflow-x-auto p-gutter-md rounded-DEFAULT bg-surface/75 backdrop-blur-xl border border-outline-variant/60 font-mono text-mono-sm text-on-surface-variant break-all aether-glass"
              >
                {tool.detail}
              </div>
            ))}
        </div>
      )}

      {/* Expandable Python Stdout Card */}
      {message.terminal && showTerminal && (
        <article className="max-w-full rounded-md bg-surface/75 backdrop-blur-xl border border-outline-variant/60 overflow-hidden aether-glass">
          <header className="pl-gutter-md pr-1 bg-surface-container-lowest/90 border-b border-outline-variant/40 flex items-center justify-between gap-2 min-h-[44px]">
            <div className="flex items-center gap-2 min-w-0">
              <Icon name="terminal" className="text-body-md text-primary shrink-0" />
              <span className="font-mono text-mono-sm text-on-surface truncate">
                {message.terminal.filename}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void handleRerunPython()}
                className="min-h-[44px] px-2.5 font-mono text-mono-sm text-primary active:opacity-75 cursor-pointer"
              >
                Re-run
              </button>
              <button
                type="button"
                onClick={() => setTerminalCollapsed((prev) => !prev)}
                aria-label={terminalCollapsed ? 'Expand terminal output' : 'Collapse terminal output'}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-on-surface-variant cursor-pointer"
              >
                <Icon
                  name={terminalCollapsed ? 'unfold_more' : 'unfold_less'}
                  className="text-title-md"
                />
              </button>
            </div>
          </header>
          {!terminalCollapsed && (
            <div className="p-gutter-md flex flex-col gap-gutter-sm bg-surface-container-lowest/75 max-w-full overflow-x-auto">
              <SyntaxPython code={message.terminal.code} />
              <div className="pt-gutter-sm border-t border-outline-variant/40 max-w-full overflow-x-auto">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="font-mono text-mono-sm text-outline">stdout</span>
                  <span className="font-mono text-mono-sm text-success tabular-nums">
                    {liveStatus ?? message.terminal.statusText}
                  </span>
                </div>
                <p className="font-mono text-mono-sm text-success tabular-nums whitespace-pre-wrap break-words">
                  {liveStdout ?? message.terminal.stdout}
                </p>
              </div>
            </div>
          )}
        </article>
      )}

      {/* Rich Markdown Prose or Inline Error Card */}
      {message.isError ? (
        <div className="max-w-full p-gutter-md rounded-md bg-error-container/30 border border-error/45 text-on-error-container flex flex-col gap-2">
          <div className="font-body aether-chat-text break-words">{message.content}</div>
          {(message.errorCode === 'missing_key' || message.errorCode === 'quota_429') && (
            <button
              type="button"
              onClick={onOpenLockbox}
              className="self-start min-h-[44px] px-4 rounded-full bg-surface-container-lowest/90 border border-sapphire/50 font-label text-label-md text-primary cursor-pointer"
            >
              Open API Lockbox
            </button>
          )}
        </div>
      ) : (
        message.content && <MarkdownText text={message.content} streaming={isActiveStreaming} />
      )}

      {/* Elevated Shizuku / ADB Confirmation Card */}
      {message.confirmation && (
        <section
          aria-label="Shizuku elevated command confirmation"
          className="max-w-full p-gutter-md rounded-md bg-surface/85 backdrop-blur-xl border border-sapphire/50 flex flex-col gap-gutter-sm aether-glass"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <Icon name="shield" className="text-title-md text-warning shrink-0 mt-0.5" />
              <span className="font-title text-label-lg text-on-surface break-words">
                {message.confirmation.summary}
              </span>
            </div>
            <span
              className={`font-mono text-mono-sm shrink-0 ${
                message.confirmation.status === 'pending'
                  ? 'text-warning'
                  : message.confirmation.status === 'denied'
                  ? 'text-error'
                  : 'text-success'
              }`}
            >
              {message.confirmation.status === 'pending'
                ? 'Pending'
                : message.confirmation.status === 'approved_once'
                ? 'Approved'
                : message.confirmation.status === 'always_allowed'
                ? 'Allowed'
                : 'Denied'}
            </span>
          </div>

          <code className="block max-w-full overflow-x-auto p-gutter-sm rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/50 font-mono text-mono-sm text-primary break-all">
            {message.confirmation.command}
          </code>

          {message.confirmation.status === 'pending' && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onResolveConfirmation(message.id, 'approved_once')}
                className="min-h-[44px] px-4 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold active:scale-95 transition-transform cursor-pointer"
              >
                Approve Once
              </button>
              <button
                type="button"
                onClick={() => onResolveConfirmation(message.id, 'always_allowed')}
                className="min-h-[44px] px-4 rounded-full bg-surface-container-low border border-sapphire/50 text-primary font-label text-label-md active:scale-95 transition-transform cursor-pointer"
              >
                Always Allow
              </button>
              <button
                type="button"
                onClick={() => onResolveConfirmation(message.id, 'denied')}
                className="min-h-[44px] px-4 rounded-full bg-error-container/30 border border-error/40 text-error font-label text-label-md active:scale-95 transition-transform cursor-pointer"
              >
                Deny
              </button>
            </div>
          )}
        </section>
      )}
    </article>
  );
}

export function MainChat({
  savedMessageIds,onToggleSaved,draftInsert,onConsumeDraft,onAttachFile,
  thread,
  activeProject,
  modelShortLabel,
  mcpLiveCount,
  isStreaming,
  streamingMessageId,
  isOffline,
  bannerError,
  onDismissBanner,
  onOpenLockbox,
  onOpenHistoryDrawer,
  onOpenSettingsDrawer,
  onOpenInferenceSheet,
  onOpenConnectors,
  onOpenFieldTool,
  universalInbox,
  attachedInboxThread,
  onOpenAttachedInboxThread,
  onDetachInboxThread,
  onSendMessage,
  onStopStreaming,
  onResolveConfirmation,
  onDiagnosticAction,
  onUndoMemoryWrite,
  onBannerError,
  onToast,
}: MainChatProps) {
  const [draft, setDraft] = useState('');
  const [fieldToolsOpen,setFieldToolsOpen]=useState(false);
  useEffect(()=>{if(draftInsert!==null){setDraft(prev=>prev?prev+'\n\n'+draftInsert:draftInsert);onConsumeDraft();}},[draftInsert,onConsumeDraft]);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [thread.messages.length, isStreaming]);

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Slim Safe-Area Top Bar (strictly non-overflowing at 360px, 44x44 tap targets) */}
      <header className="shrink-0 z-20 px-3 pt-safe pb-2 bg-obsidian/80 backdrop-blur-xl border-b border-outline-variant/40 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenHistoryDrawer}
          aria-label="Open left history drawer"
          className="min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-full bg-surface/80 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer"
        >
          <Icon name="menu" className="text-title-md" />
        </button>

        <button
          type="button"
          onClick={onOpenInferenceSheet}
          className="flex-1 min-w-0 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 rounded-full bg-surface/80 border border-outline-variant/60 text-on-surface active:scale-[0.99] transition-transform cursor-pointer aether-glass"
        >
          <span className="w-2 h-2 rounded-full bg-gradient-to-r from-sapphire to-amethyst shrink-0" />
          <span className="font-title text-label-lg truncate whitespace-nowrap">
            {activeProject.name}
          </span>
          <span className="font-mono text-mono-sm text-electric-blue shrink-0">
            · {modelShortLabel}
          </span>
          <Icon name="expand_more" className="text-body-md text-outline shrink-0" />
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenSettingsDrawer}
            aria-label="Open right settings drawer"
            className="min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-full bg-surface/80 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer"
          >
            <Icon name="settings" className="text-title-md" />
          </button>
        </div>
      </header>

      <section className="relative z-20 shrink-0 px-3.5 py-2 bg-surface/95">
        <div className="w-full flex flex-col gap-2">
          {/* Expandable live status, retaining direct access to MCP settings */}
          <div className="flex flex-wrap items-start justify-between gap-2">
            <SystemStatus offline={isOffline} streaming={isStreaming} mcpCount={mcpLiveCount} />
            <NotificationPanel
              banner={bannerError && thread.messages.some(m => m.isError && m.content === bannerError.message) ? null : bannerError}
              offline={isOffline}
              errors={[]}
              onDismiss={onDismissBanner}
              onOpenLockbox={onOpenLockbox}
              inbox={universalInbox}
            />
            <button
              type="button"
              onClick={onOpenConnectors}
              aria-label={`${mcpLiveCount} MCP relay connections`}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-surface-container-low/85 border border-outline-variant/60 text-on-surface shrink-0 active:scale-95 transition-transform cursor-pointer"
            >
              <span className={"w-2 h-2 rounded-full shrink-0 " + (mcpLiveCount > 0 ? "bg-success" : "bg-outline")} />
              <span className="font-mono text-mono-sm tabular-nums">{mcpLiveCount}</span>
              <Icon name="hub" className="text-body-md text-primary" />

            </button>
          </div>

          {attachedInboxThread && (
            <div className="p-2.5 rounded-md bg-surface-container-low/90 border border-sapphire/50 flex items-center justify-between gap-2 max-w-full aether-glass">
              <button
                type="button"
                onClick={onOpenAttachedInboxThread}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
              >
                <Icon
                  name={attachedInboxThread.source === 'gmail' ? 'mail' : 'message_circle'}
                  className={`text-title-md shrink-0 ${
                    attachedInboxThread.source === 'gmail' ? 'text-primary' : 'text-success'
                  }`}
                />
                <div className="min-w-0">
                  <div className="font-mono text-mono-sm text-primary truncate">
                    Inbox Context · {attachedInboxThread.sender}
                  </div>
                  <div className="font-body text-body-sm text-on-surface-variant truncate">
                    {attachedInboxThread.title} ({attachedInboxThread.messages.length} cached) · Tap to reply
                  </div>
                </div>
              </button>
              {onDetachInboxThread && (
                <button
                  type="button"
                  onClick={onDetachInboxThread}
                  aria-label="Detach inbox thread context"
                  className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-on-surface-variant shrink-0 cursor-pointer"
                >
                  <Icon name="close" className="text-body-lg" />
                </button>
              )}
            </div>
          )}

          <button type="button" aria-label="Field tools" aria-expanded={fieldToolsOpen} onClick={()=>setFieldToolsOpen(v=>!v)} className="self-start min-h-[44px] inline-flex items-center gap-2 px-3 rounded-full bg-surface/80 border border-outline-variant/60"><Icon name="wrench"/><span className="font-label text-label-sm">Tools</span><Icon name={fieldToolsOpen?'expand_less':'expand_more'}/></button>
          {/* Compact Callable Field Tool Chips (Bubble Level, OCR Reader, QR Scanner) */}
          {fieldToolsOpen&&<div
            aria-label="Field Utility Tools"
            className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 max-w-full"
          >
            {(
              [
                { id: 'bubble_level', label: 'Bubble Level', icon: 'gauge', color: 'text-primary' },
                { id: 'ocr_reader', label: 'OCR Reader', icon: 'scan_text', color: 'text-secondary' },
                { id: 'qr_scanner', label: 'QR Scan', icon: 'qr_code', color: 'text-electric-blue' },
              ] as Array<{ id: FieldToolId; label: string; icon: string; color: string }>
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => onOpenFieldTool(chip.id)}
                className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-surface/80 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer aether-glass"
              >
                <Icon name={chip.icon} className={`text-body-md shrink-0 ${chip.color}`} />
                <span className="font-mono text-mono-sm whitespace-nowrap">{chip.label}</span>
              </button>
            ))}
          </div>}

        </div>
      </section>
      {/* Scrollable Chat Thread */}
      <main className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-3.5 py-4">
        <div className="w-full flex flex-col gap-4 pb-4">
          {thread.messages.map((msg) => <div key={msg.id} className="min-w-0 flex flex-col gap-1">
            {msg.role === 'user' ? (
              <div key={msg.id} className="flex justify-end max-w-full">
                <div className="max-w-[88%] min-w-0 rounded-lg rounded-br-sm p-gutter-md bg-gradient-to-br from-cosmic-blue/45 via-surface/85 to-cosmic-indigo/45 border border-sapphire/50 backdrop-blur-md overflow-x-auto">
                  <MarkdownText text={msg.content} />
                </div>
              </div>
            ) : (
              <AssistantMessageBlock
                key={msg.id}
                message={msg}
                isActiveStreaming={streamingMessageId === msg.id}
                onResolveConfirmation={onResolveConfirmation}
                onDiagnosticAction={onDiagnosticAction}
                onUndoMemoryWrite={onUndoMemoryWrite}
                onOpenLockbox={onOpenLockbox}
                onOpenFieldTool={onOpenFieldTool}
                onToast={onToast}
              />
            )}
            {msg.content&&!msg.isError&&<button type="button" aria-label={savedMessageIds.includes(msg.id)?'Remove saved message':'Save message'} aria-pressed={savedMessageIds.includes(msg.id)} className={'min-h-[44px] min-w-[44px] self-end inline-flex items-center justify-center rounded-full '+(savedMessageIds.includes(msg.id)?'text-primary':'text-outline')} onClick={()=>onToggleSaved(msg)}><Icon name="bookmark" className="text-title-md"/></button>}
          </div>)}

          {isStreaming && (
            <div className="flex items-center gap-gutter-sm text-on-surface-variant">
              <div className="flex items-center gap-1 h-5" aria-label="Streaming response">
                {[0, 120, 240, 360].map((delay, idx) => (
                  <span
                    key={delay}
                    className={`w-1 rounded-full wave-bar ${
                      idx % 2 === 0 ? 'h-4 bg-sapphire' : 'h-3 bg-amethyst'
                    }`}
                    style={{ animationDelay: `${delay}ms` }}
                  />
                ))}
              </div>
              <span className="font-mono text-mono-sm text-outline">
                Streaming · tap Stop to abort
              </span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </main>

      <ComposerBar
        value={draft}
        onChange={setDraft}
        onSend={onSendMessage}
        onStopStreaming={onStopStreaming}
        onSwipeUpComposer={onOpenInferenceSheet}
        isStreaming={isStreaming}
        onAttachFile={onAttachFile}
        onBannerError={onBannerError}
        onToast={onToast}
        pinned
      />
    </div>
  );
}
