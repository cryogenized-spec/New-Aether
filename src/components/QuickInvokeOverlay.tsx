import { useRef, useState } from 'react';
import type { InferenceSelection, ProjectConfig } from '../types';
import { Icon } from './Icon';

interface QuickInvokeOverlayProps {
  open: boolean;
  activeProject: ProjectConfig;
  inference: InferenceSelection;
  onClose: () => void;
  onExpandToChat: (initialPrompt?: string) => void;
}

const SIMULATED_SCREEN_CONTEXT = `App: Signal · Conversation with Alex Rivera (Online)
Message 1 (Alex): Deploying the Tailscale relay patch tonight at 11 PM. Can you check the exit node latency before we cut over?
Message 2 (Me): Running diagnostics now, give me 2 mins.
Message 3 (Alex): Also send the updated wg0.conf snippet if packet loss is still above 2%.`;

export function QuickInvokeOverlay({
  open,
  activeProject,
  inference,
  onClose,
  onExpandToChat,
}: QuickInvokeOverlayProps) {
  const [contextVisible, setContextVisible] = useState(true);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);
  const [preview, setPreview] = useState(
    'Alex wants an exit-node latency check and updated wg0.conf before the 11:00 PM patch.'
  );

  if (!open) return null;

  const runQuickPrompt = async (prompt: string) => {
    setBusy(true);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: inference.provider,
          model: inference.model,
          reasoningEffort: inference.reasoningEffort,
          message: prompt,
          systemInstruction: `${activeProject.systemPrompt}\nRespond in 1–2 crisp sentences suited for a floating overlay.`,
          contextNote: contextVisible ? SIMULATED_SCREEN_CONTEXT : '',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPreview(data.error || 'Unable to reach inference provider right now.');
      } else {
        setPreview(data.text);
      }
    } catch {
      setPreview('Network error reaching the server runtime.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAction = (action: 'summarize' | 'task' | 'reply') => {
    if (action === 'summarize') {
      void runQuickPrompt('Summarize this screen conversation in one sentence.');
    } else if (action === 'task') {
      void runQuickPrompt('Extract the single concrete task and deadline from this screen.');
    } else {
      setDraft('Latency is 14ms with 0.2% loss—good for 11 PM cutover.');
    }
  };

  const handleSend = () => {
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    setDraft('');
    void runQuickPrompt(trimmed);
  };

  const handleDragStart = (e: React.TouchEvent<HTMLElement>) => {
    startYRef.current = e.touches[0]?.clientY ?? null;
    setDragY(0);
  };

  const handleDragMove = (e: React.TouchEvent<HTMLElement>) => {
    if (startYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? startYRef.current;
    const dy = currentY - startYRef.current;
    setDragY(Math.max(-64, dy));
  };

  const handleDragEnd = () => {
    if (dragY > 72) {
      setDragY(0);
      onClose();
    } else if (dragY < -48) {
      setDragY(0);
      onExpandToChat(draft.trim() || undefined);
    } else {
      setDragY(0);
    }
    startYRef.current = null;
  };

  return (
    <div
      className="absolute inset-0 z-50 flex flex-col justify-end overflow-hidden fade-enter"
      role="dialog"
      aria-modal="true"
      aria-label="Aether Quick-Invoke Assistant"
    >
      {/* Simulated background app context */}
      <div
        className="absolute inset-0 z-0 flex flex-col bg-surface-container-lowest px-page-margin pt-safe gap-gutter-md select-none"
        onClick={onClose}
        aria-hidden="true"
      >
        <div className="flex items-center justify-between py-gutter-sm border-b border-outline-variant/40">
          <div className="flex items-center gap-gutter-sm">
            <Icon name="arrow_back" className="text-title-md text-on-surface-variant" />
            <div className="w-9 h-9 rounded-full bg-surface-container-high flex items-center justify-center text-on-surface font-title text-label-lg">
              AR
            </div>
            <div>
              <p className="font-body text-label-lg text-on-surface">Alex Rivera</p>
              <p className="font-mono text-mono-sm text-outline">Signal · Online</p>
            </div>
          </div>
          <Icon name="call" className="text-title-md text-outline" />
        </div>

        <div className="flex flex-col gap-gutter-sm pt-1">
          <div className="max-w-[85%] p-gutter-md rounded-md rounded-bl-sm bg-surface-container-low border border-outline-variant/40">
            <p className="font-body text-body-md text-on-surface-variant">
              Deploying the Tailscale relay patch tonight at 11 PM. Can you check the exit node
              latency before we cut over?
            </p>
          </div>
          <div className="self-end max-w-[78%] p-gutter-md rounded-md rounded-br-sm bg-cosmic-blue/40 border border-sapphire/30">
            <p className="font-body text-body-md text-on-surface">
              Running diagnostics now, give me 2 mins.
            </p>
          </div>
        </div>
      </div>

      <button
        type="button"
        aria-label="Dismiss Quick-Invoke overlay"
        onClick={onClose}
        className="absolute inset-0 z-10 bg-obsidian/65 backdrop-blur-sm cursor-pointer"
      />

      <div
        className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 h-1.5 bg-gradient-to-r from-sapphire via-cosmic-violet to-amethyst blur-sm bottom-edge-aura"
        aria-hidden="true"
      />

      <section
        style={dragY !== 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        className="relative z-20 w-full max-h-[82dvh] overflow-y-auto overscroll-contain rounded-t-[28px] bg-surface/94 backdrop-blur-2xl border-t border-x border-outline-variant/70 px-page-margin pt-1 pb-safe-inset flex flex-col gap-gutter-md shadow-2xl shadow-cosmic-indigo/40 sheet-enter transition-transform duration-150 aether-glass"
      >
        {/* Touch-Draggable Grab Pill + Header */}
        <div
          onTouchStart={handleDragStart}
          onTouchMove={handleDragMove}
          onTouchEnd={handleDragEnd}
          className="flex flex-col touch-none select-none"
        >
          <button
            type="button"
            onClick={() => onExpandToChat(draft.trim() || undefined)}
            aria-label="Drag down to dismiss or up to expand to Main Chat"
            className="w-full min-h-[44px] flex items-center justify-center cursor-pointer"
          >
            <span className="w-11 h-1.5 rounded-full bg-outline/70" />
          </button>

          <header className="flex items-center justify-between gap-gutter-xs">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <div className="w-8 h-8 shrink-0 rounded-full bg-gradient-to-br from-sapphire to-amethyst flex items-center justify-center text-obsidian shadow-md shadow-sapphire/30">
                <Icon name="auto_awesome" className="text-body-md" />
              </div>
              <div className="min-w-0">
                <div className="font-title text-title-md text-on-surface leading-tight truncate">
                  Aether
                </div>
                <div className="font-mono text-mono-sm text-on-surface-variant truncate">
                  {activeProject.name} · Overlay
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => onExpandToChat(draft.trim() || undefined)}
                aria-label="Expand to full-screen Main Chat"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-surface-container-low/80 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer"
              >
                <Icon name="open_in_full" className="text-body-lg" />
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close overlay"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-surface-container-low/80 border border-outline-variant/60 text-on-surface-variant active:scale-95 transition-transform cursor-pointer"
              >
                <Icon name="close" className="text-body-lg" />
              </button>
            </div>
          </header>
        </div>

        <div className="flex flex-col gap-gutter-sm">
          {contextVisible && (
            <div className="flex items-center justify-between gap-2 px-3 min-h-[44px] rounded-DEFAULT bg-cosmic-blue/25 border border-sapphire/50 text-on-surface">
              <div className="flex items-center gap-gutter-xs min-w-0">
                <Icon name="visibility" className="text-body-md text-primary shrink-0" />
                <span className="font-mono text-mono-sm text-primary truncate">
                  Screen: Signal · Text + Snapshot
                </span>
              </div>
              <button
                type="button"
                onClick={() => setContextVisible(false)}
                aria-label="Remove screen context"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-on-surface-variant cursor-pointer shrink-0"
              >
                <Icon name="close" className="text-body-md" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-gutter-xs overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => handleQuickAction('summarize')}
              className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
            >
              <Icon name="summarize" className="text-body-md text-primary" />
              <span className="font-label text-label-md">Summarize</span>
            </button>
            <button
              type="button"
              onClick={() => handleQuickAction('task')}
              className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
            >
              <Icon name="task_alt" className="text-body-md text-secondary" />
              <span className="font-label text-label-md">Extract task</span>
            </button>
            <button
              type="button"
              onClick={() => handleQuickAction('reply')}
              className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
            >
              <Icon name="reply" className="text-body-md text-success" />
              <span className="font-label text-label-md">Draft reply</span>
            </button>
          </div>
        </div>

        <div className="p-gutter-md rounded-md bg-surface-container-lowest/80 border border-outline-variant/50 flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-xs">
              <span className={`w-2 h-2 rounded-full shrink-0 ${busy ? 'bg-warning' : 'bg-success'}`} />
              <span className="font-mono text-mono-sm text-on-surface-variant">
                {busy ? 'Analyzing screen...' : 'Context ready'}
              </span>
            </div>
            <div className="flex items-center gap-1 h-4" aria-hidden="true">
              {[0, 140, 280, 420, 560].map((delay, idx) => (
                <span
                  key={delay}
                  className={`w-0.5 rounded-full wave-bar ${
                    idx % 3 === 0 ? 'h-3 bg-sapphire' : idx % 3 === 1 ? 'h-4 bg-primary' : 'h-2.5 bg-amethyst'
                  }`}
                  style={{ animationDelay: `${delay}ms` }}
                />
              ))}
            </div>
          </div>
          <p className="font-body text-body-md text-on-surface text-pretty break-words">{preview}</p>
        </div>

        <div className="p-1.5 rounded-xl bg-surface-container-low/85 backdrop-blur-xl border border-outline-variant/70 flex items-end gap-1.5">
          <button
            type="button"
            onClick={() => setContextVisible(true)}
            aria-label="Re-attach screen context"
            className="min-w-[44px] min-h-[44px] shrink-0 rounded-full flex items-center justify-center text-on-surface-variant active:bg-surface-container cursor-pointer"
          >
            <Icon name="attach_file" className="text-title-md" />
          </button>

          <div className="flex-1 min-w-0 py-2">
            <textarea
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Ask about this screen..."
              className="w-full bg-transparent border-0 p-0 font-body text-base text-on-surface placeholder:text-outline focus:outline-none focus:ring-0 resize-none max-h-24 leading-snug"
            />
          </div>

          <button
            type="button"
            onClick={handleSend}
            disabled={busy}
            aria-label={draft.trim() ? 'Send message' : 'Summarize screen'}
            className="min-w-[44px] min-h-[44px] shrink-0 rounded-full bg-gradient-to-br from-sapphire to-amethyst text-obsidian flex items-center justify-center shadow-lg shadow-cosmic-indigo/40 active:scale-95 transition-transform disabled:opacity-50 cursor-pointer"
          >
            <Icon name={draft.trim() ? 'arrow_upward' : 'mic'} className="text-title-md" />
          </button>
        </div>
      </section>
    </div>
  );
}
