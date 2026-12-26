import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import type {
  AgentExecutionStep,
  DiagnosticActionId,
  MemoryWriteReceipt,
} from '../types';

interface ExecutionTimelineProps {
  steps: AgentExecutionStep[];
  memoryWrites?: MemoryWriteReceipt[];
  isActiveStreaming?: boolean;
  onDiagnosticAction?: (actionId: DiagnosticActionId) => void;
  onUndoMemoryWrite?: (receiptId: string) => void;
}

export function ExecutionTimeline({
  steps,
  memoryWrites = [],
  isActiveStreaming = false,
  onDiagnosticAction,
  onUndoMemoryWrite,
}: ExecutionTimelineProps) {
  const hasRunning = steps.some((s) => s.status === 'running');
  const hasBlocked = steps.some((s) => s.status === 'blocked');
  const [expanded, setExpanded] = useState<boolean>(isActiveStreaming || hasRunning);
  const [openDetailIds, setOpenDetailIds] = useState<string[]>([]);
  const prevRunningRef = useRef<boolean>(isActiveStreaming || hasRunning);

  // Stay expanded live while executing; smoothly auto-collapse once generation completes
  useEffect(() => {
    const currentlyRunning = isActiveStreaming || hasRunning;
    if (currentlyRunning) {
      setExpanded(true);
    } else if (prevRunningRef.current && !currentlyRunning) {
      setExpanded(false);
    }
    prevRunningRef.current = currentlyRunning;
  }, [isActiveStreaming, hasRunning]);

  if (steps.length === 0 && memoryWrites.length === 0) return null;

  const toggleDetail = (stepId: string) => {
    setOpenDetailIds((prev) =>
      prev.includes(stepId) ? prev.filter((id) => id !== stepId) : [...prev, stepId]
    );
  };

  const totalDurationMs = steps.reduce((sum, s) => sum + (s.durationMs ?? 0), 0);
  const runningStep = steps.find((s) => s.status === 'running');
  const blockedStep = steps.find((s) => s.status === 'blocked');
  const librarianStep = steps.find((s) => s.phase === 'librarian_search');

  const summaryHeadline = runningStep
    ? `Step 0${runningStep.order} · ${runningStep.title}`
    : blockedStep
    ? `Diagnostic halt · ${blockedStep.summary}`
    : `${steps.length} steps completed`;

  const durationText =
    totalDurationMs >= 1000
      ? `${(totalDurationMs / 1000).toFixed(1)}s`
      : totalDurationMs > 0
      ? `${totalDurationMs}ms`
      : null;

  return (
    <div className="flex flex-col gap-2 max-w-full">
      {steps.length > 0 && (
        <section
          aria-label="Agent execution sequence"
          className="max-w-full rounded-md bg-surface/75 backdrop-blur-xl border border-outline-variant/60 overflow-hidden aether-glass"
        >
          {/* Compact Tappable Summary Header (44px+ touch target) */}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="w-full min-h-[44px] px-3 py-2 flex items-center justify-between gap-2 text-left active:opacity-80 transition-opacity cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Icon
                name={
                  runningStep
                    ? 'psychology'
                    : hasBlocked
                    ? 'warning'
                    : 'task_alt'
                }
                className={`text-body-lg shrink-0 ${
                  runningStep
                    ? 'text-primary animate-pulse'
                    : hasBlocked
                    ? 'text-warning'
                    : 'text-success'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="font-title text-label-md text-on-surface truncate">
                  {summaryHeadline}
                </div>
                <div className="flex items-center gap-1.5 font-mono text-mono-sm text-outline tabular-nums truncate">
                  <span>{librarianStep?.summary ?? 'Pipeline ready'}</span>
                  {durationText && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{durationText}</span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <Icon
              name={expanded ? 'expand_less' : 'expand_more'}
              className="text-title-md text-outline shrink-0"
            />
          </button>

          {/* Vertical Numbered Timeline */}
          {expanded && (
            <ol className="px-3 pb-3 pt-1 border-t border-outline-variant/40 flex flex-col">
              {steps.map((step, index) => {
                const isLast = index === steps.length - 1;
                const detailOpen = openDetailIds.includes(step.id);
                const hasDetail = Boolean(step.detail?.trim());
                const stepNum = String(step.order).padStart(2, '0');

                const nodeStyle =
                  step.status === 'running'
                    ? 'border-sapphire bg-sapphire/20 text-primary'
                    : step.status === 'done'
                    ? 'border-success/70 bg-success/15 text-success'
                    : step.status === 'blocked'
                    ? 'border-warning/80 bg-warning/15 text-warning'
                    : step.status === 'error'
                    ? 'border-error/80 bg-error/15 text-error'
                    : 'border-outline-variant/60 bg-surface-container-lowest/70 text-outline';

                return (
                  <li key={step.id} className="relative flex gap-3 min-w-0">
                    {/* Numbered Node + Vertical Connector */}
                    <div className="flex flex-col items-center shrink-0 pt-2">
                      <span
                        className={`w-6 h-6 rounded-full border flex items-center justify-center font-mono text-[11px] tabular-nums ${nodeStyle}`}
                      >
                        {step.status === 'done' ? (
                          <Icon name="check" className="text-[12px]" />
                        ) : step.status === 'blocked' ? (
                          <Icon name="warning" className="text-[12px]" />
                        ) : (
                          stepNum
                        )}
                      </span>
                      {!isLast && (
                        <span
                          aria-hidden="true"
                          className="w-px flex-1 min-h-[16px] bg-outline-variant/55 my-1"
                        />
                      )}
                    </div>

                    {/* Step Body */}
                    <div className="flex-1 min-w-0 pb-2.5 pt-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          disabled={!hasDetail}
                          onClick={() => hasDetail && toggleDetail(step.id)}
                          className={`flex-1 min-w-0 text-left ${
                            hasDetail ? 'cursor-pointer active:opacity-80' : 'cursor-default'
                          }`}
                        >
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-title text-label-md text-on-surface">
                              {step.title}
                            </span>
                            <span className="font-mono text-[11px] text-outline tabular-nums">
                              {step.status === 'running'
                                ? 'Running'
                                : step.status === 'blocked'
                                ? 'Blocked'
                                : step.status === 'skipped'
                                ? 'Skipped'
                                : step.durationMs !== undefined
                                ? `${step.durationMs}ms`
                                : 'Done'}
                            </span>
                          </div>
                          <p
                            className={`font-body text-body-sm mt-0.5 break-words ${
                              step.status === 'blocked'
                                ? 'text-warning'
                                : step.status === 'error'
                                ? 'text-error'
                                : 'text-on-surface-variant'
                            }`}
                          >
                            {step.summary}
                          </p>
                        </button>

                        {hasDetail && (
                          <button
                            type="button"
                            onClick={() => toggleDetail(step.id)}
                            aria-label={detailOpen ? `Hide ${step.title} details` : `Show ${step.title} details`}
                            className="min-w-[44px] min-h-[44px] -mt-2 -mr-2 flex items-center justify-center text-outline shrink-0 cursor-pointer"
                          >
                            <Icon
                              name={detailOpen ? 'expand_less' : 'expand_more'}
                              className="text-body-lg"
                            />
                          </button>
                        )}
                      </div>

                      {detailOpen && step.detail && (
                        <pre className="mt-2 p-2.5 rounded-DEFAULT bg-surface-container-lowest/85 border border-outline-variant/50 font-mono text-mono-sm text-on-surface-variant whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                          {step.detail}
                        </pre>
                      )}

                      {step.diagnosticAction && onDiagnosticAction && (
                        <button
                          type="button"
                          onClick={() => onDiagnosticAction(step.diagnosticAction!.id)}
                          className="mt-2 min-h-[44px] px-3.5 rounded-md bg-surface-container-low/95 border border-sapphire/60 text-primary font-label text-label-sm inline-flex items-center gap-1.5 active:scale-[0.98] transition-transform cursor-pointer"
                        >
                          <Icon name="open_in_new" className="text-body-md" />
                          <span>{step.diagnosticAction.label}</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}

      {/* Compact Auto-Saved Memory Receipt Strip with 1-Tap Undo */}
      {memoryWrites.length > 0 && (
        <div className="flex flex-col gap-1.5 max-w-full">
          {memoryWrites.map((receipt) => (
            <div
              key={receipt.id}
              className="min-h-[44px] px-3 py-1.5 rounded-md bg-surface/75 border border-outline-variant/60 flex items-center justify-between gap-2 max-w-full"
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <Icon
                  name={receipt.undone ? 'restart_alt' : 'database'}
                  className={`text-body-md shrink-0 ${
                    receipt.undone ? 'text-outline' : 'text-secondary'
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-mono-sm text-on-surface truncate">
                    {receipt.undone
                      ? `Reverted · ${receipt.title}`
                      : `${receipt.action === 'merged' ? 'Memory merged' : 'Memory saved'} · ${receipt.title}`}
                  </div>
                  <div className="font-body text-[12px] text-on-surface-variant truncate">
                    {receipt.category} · {receipt.bodyPreview}
                  </div>
                </div>
              </div>
              {!receipt.undone && onUndoMemoryWrite && (
                <button
                  type="button"
                  onClick={() => onUndoMemoryWrite(receipt.id)}
                  className="min-h-[44px] px-3 rounded-md bg-surface-container-low/90 border border-outline-variant/60 font-label text-label-sm text-primary shrink-0 active:scale-95 transition-transform cursor-pointer"
                >
                  Undo
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
