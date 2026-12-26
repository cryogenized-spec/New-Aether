import { useState } from 'react';
import { ComposerBar } from '../components/ComposerBar';
import { Icon } from '../components/Icon';
import { NotificationPanel, type UniversalInboxProps } from '../components/NotificationPanel';
import type { FieldToolId, InlineBannerState, ProjectConfig } from '../types';

interface HomePlaygroundProps {
  activeProject: ProjectConfig;
  onAttachFile:(file:File)=>Promise<void>;
  modelShortLabel: string;
  mcpLiveCount: number;
  shizukuArmed: boolean;
  isOffline: boolean;
  bannerError: InlineBannerState | null;
  onDismissBanner: () => void;
  onOpenLockbox: () => void;
  onOpenHistoryDrawer: () => void;
  onOpenInferenceSheet: () => void;
  onOpenSettingsDrawer: () => void;
  onOpenQuickInvoke: () => void;
  onOpenFieldTool: (toolId: FieldToolId) => void;
  universalInbox?: UniversalInboxProps;
  onSubmitPrompt: (text: string, attachments: string[]) => void;
  onBannerError: (banner: InlineBannerState) => void;
  onToast: (msg: string) => void;
}

export function HomePlayground({
  onAttachFile,
  activeProject,
  modelShortLabel,
  mcpLiveCount,
  shizukuArmed,
  isOffline,
  bannerError,
  onDismissBanner,
  onOpenLockbox,
  onOpenHistoryDrawer,
  onOpenInferenceSheet,
  onOpenSettingsDrawer,
  onOpenQuickInvoke,
  onOpenFieldTool,
  universalInbox,
  onSubmitPrompt,
  onBannerError,
  onToast,
}: HomePlaygroundProps) {
  const [draft, setDraft] = useState('');

  const quickStarts = [
    {
      label: 'New Task',
      icon: 'add_task',
      iconClass: 'text-primary',
      prompt: 'Start a new diagnostic task for battery drain over the last 6 hours.',
    },
    {
      label: 'Run Python',
      icon: 'terminal',
      iconClass: 'text-secondary',
      prompt: '/py import matplotlib.pyplot as plt; print("Wakelock audit ready")',
    },
    {
      label: 'Read Screen',
      icon: 'visibility',
      iconClass: 'text-success',
      prompt: 'Read the active Android screen and summarize key action items.',
    },
  ];

  return (
    <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* Slim Safe-Area Top Bar (44x44 always-visible mobile controls) */}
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
            onClick={onOpenQuickInvoke}
            aria-label="Open Quick-Invoke Overlay"
            className="min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 inline-flex items-center justify-center rounded-full bg-surface/80 border border-outline-variant/60 text-primary active:scale-95 transition-transform cursor-pointer"
          >
            <Icon name="layers" className="text-title-md" />
          </button>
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

      {/* Scrollable Calm Cosmic Canvas */}
      <main className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-4 py-6 flex flex-col justify-between">
        <div className="w-full flex justify-end">
          <NotificationPanel
            banner={bannerError}
            offline={isOffline}
            onDismiss={onDismissBanner}
            onOpenLockbox={onOpenLockbox}
            inbox={universalInbox}
          />
        </div>

        <div className="my-auto flex flex-col items-center justify-center gap-6 py-8">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="relative flex items-center justify-center">
              <div
                className="absolute w-28 h-28 rounded-full bg-gradient-to-br from-sapphire/35 to-amethyst/35 blur-2xl emblem-glow"
                aria-hidden="true"
              />
              <div className="relative w-18 h-18 rounded-full bg-surface/80 backdrop-blur-xl border border-sapphire/50 flex items-center justify-center shadow-lg shadow-cosmic-indigo/40 aether-glass">
                <Icon name="auto_awesome" className="text-[30px] text-primary" />
              </div>
            </div>
            <h1 className="font-headline text-headline-lg text-on-surface">
              Aether Ready
            </h1>
            <p className="font-mono text-mono-sm text-on-surface-variant aether-muted">
              {mcpLiveCount} MCP · Python 3.12 · {shizukuArmed ? 'Shizuku armed' : 'Shizuku paused'}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 max-w-full">
            {quickStarts.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => setDraft(chip.prompt)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-4 rounded-full bg-surface/80 backdrop-blur-md border border-outline-variant/60 text-on-surface active:scale-95 transition-transform cursor-pointer aether-glass"
              >
                <Icon name={chip.icon} className={`text-body-md ${chip.iconClass}`} />
                <span className="font-label text-label-md whitespace-nowrap">{chip.label}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 max-w-full">
            {(
              [
                { id: 'bubble_level', label: 'Bubble Level', icon: 'gauge', iconClass: 'text-primary' },
                { id: 'ocr_reader', label: 'OCR Reader', icon: 'scan_text', iconClass: 'text-secondary' },
                { id: 'qr_scanner', label: 'QR Scan', icon: 'qr_code', iconClass: 'text-electric-blue' },
              ] as Array<{ id: FieldToolId; label: string; icon: string; iconClass: string }>
            ).map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => onOpenFieldTool(tool.id)}
                className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surface-container-low/85 border border-sapphire/40 text-on-surface active:scale-95 transition-transform cursor-pointer"
              >
                <Icon name={tool.icon} className={`text-body-md ${tool.iconClass}`} />
                <span className="font-mono text-mono-sm whitespace-nowrap">{tool.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="h-2" />
      </main>

      <ComposerBar
        value={draft}
        onChange={setDraft}
        onSend={onSubmitPrompt}
        onSwipeUpComposer={onOpenInferenceSheet}
        onAttachFile={onAttachFile}
        onBannerError={onBannerError}
        onToast={onToast}
        pinned
      />
    </div>
  );
}
