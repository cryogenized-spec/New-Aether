import { runCompactAgent } from '../services/device/compactAgent';
import { useEffect, useRef, useState } from 'react';
import {
  dismissNativeAssistOverlay,
  expandNativeAssistToApp,
  isNativeAndroidApk,
  parseQuickFieldToolCommand,
  parseQuickTimerCommand,
  readNativeAssistContext,
  startAndroidTimer,
  subscribeNativeAssistContext,
  type AssistScreenPayload,
} from '../services/device/androidNativeBridge';
import { runPython } from '../services/pythonBridge';
import type { FieldToolId, InferenceSelection, ProjectConfig } from '../types';
import { Icon } from './Icon';
import { MarkdownText } from './MarkdownText';

interface QuickInvokeOverlayProps {
  open: boolean;
  nativeAssistMode?: boolean;
  activeProject: ProjectConfig;
  globalPrompt: string;
  inference: InferenceSelection;
  onClose: () => void;
  onExpandToChat: (initialPrompt?: string) => void;
  onOpenFieldTool?: (toolId: FieldToolId) => void;
}

export function QuickInvokeOverlay({
  open,
  nativeAssistMode = false,
  activeProject,
  globalPrompt,
  inference,
  onClose,
  onExpandToChat,
  onOpenFieldTool,
}: QuickInvokeOverlayProps) {
  const [contextVisible, setContextVisible] = useState(false);
  const [screenContext, setScreenContext] = useState('');
  const [assistPayload, setAssistPayload] = useState<AssistScreenPayload | null>(null);
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [quickTurns, setQuickTurns] = useState<Array<{role:'user'|'assistant';content:string}>>([]);
  const [busy, setBusy] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);
  const [preview, setPreview] = useState(
    'Ask anything, grab screen context, start a timer, or open a tool.'
  );

  const isNative = isNativeAndroidApk();

  useEffect(() => {
    if (!open) return;
    const existing = readNativeAssistContext();
    if (existing && (existing.screenshotDataUrl || existing.screenText)) {
      setAssistPayload(existing);
      if (existing.screenText) {
        setScreenContext(existing.screenText);
      }
      setContextVisible(true);
      setPreview(
        existing.screenshotDataUrl
          ? 'Screen captured via Android Assistant. Ask about it or pick an action.'
          : 'Screen text captured. Ask about it or pick an action.'
      );
    }

    return subscribeNativeAssistContext((payload) => {
      setAssistPayload(payload);
      if (payload.screenText) {
        setScreenContext(payload.screenText);
      }
      setContextVisible(true);
      if (!activeRequest.current) setPreview('Screen captured via Android Assistant. Ask about it or tap Summarize.');
    });
  }, [open]);

  const cancelActiveRequest = () => {
    const controller = activeRequest.current;
    activeRequest.current = null;
    controller?.abort();
    setBusy(false);
  };

  useEffect(() => {
    if (!open) { setBusy(false); return; }
    const onHidden = () => cancelActiveRequest();
    const onShown = () => { cancelActiveRequest(); setPreview('Ask Aether anything.'); };
    const onVisibility = () => { if (document.visibilityState === 'hidden') onHidden(); };
    window.addEventListener('aether:assist_hidden', onHidden);
    window.addEventListener('aether:assist_shown', onShown);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      activeRequest.current?.abort();
      activeRequest.current = null;
      window.removeEventListener('aether:assist_hidden', onHidden);
      window.removeEventListener('aether:assist_shown', onShown);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [open]);

  if (!open) return null;

  const handleClose = () => {
    cancelActiveRequest();
    if (nativeAssistMode && dismissNativeAssistOverlay()) return;
    onClose();
  };

  const handleExpand = (prompt?: string) => {
    cancelActiveRequest();
    if (nativeAssistMode) {
      try {
        window.localStorage.setItem('aether.assistHandoff', JSON.stringify({
          projectId: activeProject.id, turns: quickTurns, draft: prompt ?? '', createdAt: Date.now()
        }));
      } catch { /* draft fallback passed directly to Android */ }
      if (expandNativeAssistToApp(prompt ?? '')) return;
    }
    onExpandToChat(prompt);
  };

  const handleGrabScreen = () => {
    const payload = readNativeAssistContext();
    if (payload && (payload.screenshotDataUrl || payload.screenText)) {
      setAssistPayload(payload);
      if (payload.screenText) setScreenContext(payload.screenText);
      setContextVisible(true);
      setPreview('Attached captured Android screen context.');
    } else if (isNative) {
      setPreview(
        'No system screen snapshot arrived yet. Ensure "Use screen context" & "Use screenshot" are enabled in Android Digital Assistant settings.'
      );
      setPasteBoxOpen(true);
    } else {
      setPasteBoxOpen((v) => !v);
      setPreview('Paste screen text below (automatic screenshots activate in the Android APK).');
    }
  };

  const runQuickPrompt = async (prompt: string, direct = false) => {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    const { signal } = controller;
    setBusy(true);
    const show = (text: string) => {
      if (!signal.aborted && activeRequest.current === controller) setPreview(text);
    };
    try {
      const timerCmd = parseQuickTimerCommand(prompt);
      // The default NVIDIA agent receives typed requests and calls device tools.
      // Direct chips and explicit offline/alternate-provider shortcuts still work.
      if (timerCmd && (direct || !navigator.onLine || inference.provider !== 'nvidia')) {
        const result = await startAndroidTimer(timerCmd.seconds, timerCmd.label, signal);
        show(result.message);
        return;
      }
      const fieldTool = parseQuickFieldToolCommand(prompt);
      if (fieldTool && onOpenFieldTool && (direct || !navigator.onLine || inference.provider !== 'nvidia')) {
        onOpenFieldTool(fieldTool);
        return;
      }
      if (prompt.startsWith('/py ')) {
        const pyRes = await runPython(prompt.slice(4).trim(), signal);
        show(pyRes.exitCode === 0 ? `Python (${pyRes.durationMs}ms):\n${pyRes.stdout || '(no output)'}` : pyRes.stderr || pyRes.stdout);
        return;
      }
      const combinedContext = [
        contextVisible && assistPayload?.packageName ? `Active Android app: ${assistPayload.packageName}` : '',
        contextVisible && assistPayload?.screenshotDataUrl ? '[Android Assistant screenshot attached on-device]' : '',
        contextVisible ? screenContext.trim() : '',
      ].filter(Boolean).join('\n');
      const text = await runCompactAgent({
        provider: inference.provider,
        model: inference.model,
        reasoningEffort: inference.reasoningEffort,
        message: prompt,
        systemInstruction: [globalPrompt, activeProject.systemPrompt, "Respond briefly for the compact Android Assistant overlay."].filter(Boolean).join("\n\n"),
        contextNote: combinedContext,
        history: quickTurns.slice(-12),
      }, onOpenFieldTool, signal);
      show(text);
      if (!signal.aborted && activeRequest.current === controller) {
        setQuickTurns(previous => [...previous, {role:'user',content:prompt}, {role:'assistant',content:text}].slice(-12) as Array<{role:'user'|'assistant';content:string}>);
      }
    } catch (error) {
      show(error instanceof Error ? error.message : 'Unable to reach the agent runtime.');
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setBusy(false);
      }
    }
  };

  const handleQuickAction = (action: 'summarize' | 'task' | 'reply' | 'timer5') => {
    if (action === 'timer5') {
      void runQuickPrompt('Start a 5 minute timer called Quick Timer', true);
      return;
    }
    if (!contextVisible || (!screenContext.trim() && !assistPayload?.screenshotDataUrl)) {
      setPasteBoxOpen(true);
      setPreview('Tap Grab Screen in the Android APK or paste screen text below first.');
      return;
    }
    if (action === 'summarize') {
      void runQuickPrompt('Summarize this screen in one concise sentence.');
    } else if (action === 'task') {
      void runQuickPrompt('Extract the single concrete task and deadline from this screen.');
    } else {
      void runQuickPrompt('Draft a concise reply to this screen content without inventing facts.');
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
      handleClose();
    } else if (dragY < -48) {
      setDragY(0);
      handleExpand(draft.trim() || undefined);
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
      <button
        type="button"
        aria-label="Dismiss Quick-Invoke overlay"
        onClick={handleClose}
        className={`absolute inset-0 z-10 cursor-pointer ${
          nativeAssistMode ? 'bg-obsidian/30' : 'bg-obsidian/65 backdrop-blur-sm'
        }`}
      />

      <div
        className="pointer-events-none absolute bottom-0 left-0 right-0 z-30 h-1.5 bg-gradient-to-r from-sapphire via-cosmic-violet to-amethyst blur-sm bottom-edge-aura"
        aria-hidden="true"
      />

      <section
        style={dragY !== 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        className="relative z-20 w-full max-h-[78dvh] overflow-y-auto overscroll-contain rounded-t-[28px] bg-surface/95 backdrop-blur-2xl border-t border-x border-outline-variant/70 px-page-margin pt-1 pb-safe-inset flex flex-col gap-gutter-sm shadow-2xl shadow-cosmic-indigo/40 sheet-enter transition-transform duration-150 aether-glass"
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
            onClick={() => handleExpand(draft.trim() || undefined)}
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
                  {activeProject.name} · {isNative ? 'Android Assist' : 'Quick Sheet'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleExpand(draft.trim() || undefined)}
                aria-label="Expand to full-screen Main Chat"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-surface-container-low/80 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer"
              >
                <Icon name="open_in_full" className="text-body-lg" />
              </button>
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close overlay"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-full bg-surface-container-low/80 border border-outline-variant/60 text-on-surface-variant active:scale-95 transition-transform cursor-pointer"
              >
                <Icon name="close" className="text-body-lg" />
              </button>
            </div>
          </header>
        </div>

        {/* Captured Screenshot & Screen Context Strip */}
        {contextVisible && (assistPayload?.screenshotDataUrl || screenContext.trim()) && (
          <div className="p-2.5 rounded-md bg-cosmic-blue/20 border border-sapphire/50 flex items-center gap-2.5 max-w-full">
            {assistPayload?.screenshotDataUrl && (
              <img
                src={assistPayload.screenshotDataUrl}
                alt="Captured Android screen"
                referrerPolicy="no-referrer"
                className="w-12 h-16 rounded-sm object-cover border border-outline-variant/60 shrink-0"
              />
            )}
            <div className="min-w-0 flex-1">
              <div className="font-mono text-mono-sm text-primary truncate">
                {assistPayload?.screenshotDataUrl ? 'Android Screenshot Attached' : 'Screen Text Attached'}
              </div>
              <p className="font-body text-body-sm text-on-surface-variant truncate">
                {assistPayload?.packageName
                  ? `${assistPayload.packageName} · ${screenContext.slice(0, 60) || 'Visual snapshot'}`
                  : screenContext.slice(0, 72)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setContextVisible(false);
                setAssistPayload(null);
              }}
              aria-label="Remove screen context"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-on-surface-variant cursor-pointer shrink-0"
            >
              <Icon name="close" className="text-body-md" />
            </button>
          </div>
        )}

        {/* Quick Android Tools & Assist Actions Row */}
        <div className="flex items-center gap-gutter-xs overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={handleGrabScreen}
            className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-sapphire/15 border border-sapphire/55 text-primary active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
          >
            <Icon name="photo_camera" className="text-body-md" />
            <span className="font-label text-label-sm">Grab screen</span>
          </button>
          <button
            type="button"
            onClick={() => handleQuickAction('timer5')}
            disabled={busy}
            className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
          >
            <Icon name="bolt" className="text-body-md text-warning" />
            <span className="font-label text-label-sm">5m Timer</span>
          </button>
          {onOpenFieldTool && (
            <>
              <button
                type="button"
                onClick={() => void runQuickPrompt('Open bubble level', true)}
                disabled={busy}
                className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
              >
                <Icon name="gauge" className="text-body-md text-primary" />
                <span className="font-label text-label-sm">Bubble Level</span>
              </button>
              <button
                type="button"
                onClick={() => void runQuickPrompt('Open OCR reader', true)}
                disabled={busy}
                className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
              >
                <Icon name="scan_text" className="text-body-md text-secondary" />
                <span className="font-label text-label-sm">OCR</span>
              </button>
              <button
                type="button"
                onClick={() => void runQuickPrompt('Open QR scanner', true)}
                disabled={busy}
                className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
              >
                <Icon name="qr_code" className="text-body-md text-electric-blue" />
                <span className="font-label text-label-sm">QR</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => handleQuickAction('summarize')}
            disabled={busy}
            className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
          >
            <Icon name="summarize" className="text-body-md text-primary" />
            <span className="font-label text-label-sm">Summarize</span>
          </button>
          <button
            type="button"
            onClick={() => handleQuickAction('reply')}
            disabled={busy}
            className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-3 rounded-full bg-surface-container-low/90 border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
          >
            <Icon name="reply" className="text-body-md text-success" />
            <span className="font-label text-label-sm">Reply</span>
          </button>
        </div>

        {/* Optional Manual Screen Context Input */}
        {pasteBoxOpen && (
          <textarea
            aria-label="Paste screen context"
            placeholder="Paste screen text here…"
            value={screenContext}
            onChange={(e) => {
              setScreenContext(e.target.value);
              setContextVisible(Boolean(e.target.value.trim()));
            }}
            rows={2}
            className="w-full rounded-md bg-surface-container-low p-2.5 text-base text-on-surface border border-outline-variant focus:outline-none focus:border-sapphire"
          />
        )}

        {/* Compact Live Answer / Tool Output Card */}
        <div className="p-gutter-md rounded-md bg-surface-container-lowest/80 border border-outline-variant/50 flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-xs">
              <span className={`w-2 h-2 rounded-full shrink-0 ${busy ? 'bg-warning' : 'bg-success'}`} />
              <span className="font-mono text-mono-sm text-on-surface-variant">
                {busy ? 'Working…' : 'Ready'}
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
          <MarkdownText text={preview} streaming={busy} />
        </div>

        {/* Quick Command Input Bar */}
        <div className="p-1.5 rounded-xl bg-surface-container-low/85 backdrop-blur-xl border border-outline-variant/70 flex items-end gap-1.5">
          <button
            type="button"
            onClick={() => setPasteBoxOpen((v) => !v)}
            aria-label="Toggle screen text box"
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
              aria-label="Ask Aether"
              placeholder="Ask, '5m timer', 'bubble level', or /py…"
              className="w-full bg-transparent border-0 p-0 font-body aether-chat-text text-on-surface placeholder:text-outline focus:outline-none focus:ring-0 resize-none max-h-24 leading-snug"
            />
          </div>

          <button
            type="button"
            onClick={handleSend}
            disabled={busy || !draft.trim()}
            aria-label="Send command"
            className="min-w-[44px] min-h-[44px] shrink-0 rounded-full bg-gradient-to-br from-sapphire to-amethyst text-obsidian flex items-center justify-center shadow-lg shadow-cosmic-indigo/40 active:scale-95 transition-transform disabled:opacity-50 cursor-pointer"
          >
            <Icon name="arrow_upward" className="text-title-md" />
          </button>
        </div>
      </section>
    </div>
  );
}
