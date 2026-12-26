import { useRef, useState } from 'react';
import type { FieldToolId } from '../../types';
import { Icon } from '../Icon';
import { BubbleLevel } from './BubbleLevel';
import { OcrReader } from './OcrReader';
import { QrScanner } from './QrScanner';

interface FieldToolSheetProps {
  activeTool: FieldToolId | null;
  compact?: boolean;
  onSelectTool: (tool: FieldToolId) => void;
  onClose: () => void;
  onSendToChat: (text: string) => void;
  onSaveToArtifacts: (text: string, sourceName: string) => void;
  onToast: (msg: string) => void;
}

const FIELD_TOOL_TABS: Array<{ id: FieldToolId; label: string; title: string; icon: string }> = [
  { id: 'bubble_level', label: 'Level', title: '2D Surface Bubble Level', icon: 'gauge' },
  { id: 'ocr_reader', label: 'OCR', title: 'OCR Reader', icon: 'scan_text' },
  { id: 'qr_scanner', label: 'QR / Bar', title: 'QR & Barcode Scanner', icon: 'qr_code' },
];

export function FieldToolSheet({
  activeTool,
  compact = false,
  onSelectTool,
  onClose,
  onSendToChat,
  onSaveToArtifacts,
  onToast,
}: FieldToolSheetProps) {
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);

  if (!activeTool) return null;

  const currentMeta =
    FIELD_TOOL_TABS.find((t) => t.id === activeTool) ?? FIELD_TOOL_TABS[0];

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    if (!t) return;
    startYRef.current = t.clientY;
    setDragY(0);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const startY = startYRef.current;
    const t = e.touches[0];
    if (startY === null || !t) return;
    const dy = t.clientY - startY;
    if (dy > 0) setDragY(dy);
  };

  const handleTouchEnd = () => {
    if (dragY > 72) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
    startYRef.current = null;
  };

  return (
    <div
      className="absolute inset-0 z-40 flex flex-col justify-end fade-enter"
      role="dialog"
      aria-modal="true"
      aria-label={currentMeta.title}
    >
      {compact && <button
        type="button"
        aria-label="Close field tool sheet"
        onClick={onClose}
        className="flex-1 min-h-0 bg-obsidian/75 backdrop-blur-sm cursor-pointer"
      />}

      <section
        style={compact && dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        className={`relative z-20 w-full min-h-0 bg-surface/96 backdrop-blur-2xl flex flex-col overflow-hidden ${compact ? "max-h-[90%] rounded-t-[28px] border-t border-x border-sapphire/45 shadow-2xl shadow-obsidian/95 transition-transform duration-150 sheet-enter" : "h-full flex-1"}`}
      >
        {/* Touch-Draggable Grab Pill + Header */}
        <div
          onTouchStart={compact ? handleTouchStart : undefined}
          onTouchMove={compact ? handleTouchMove : undefined}
          onTouchEnd={compact ? handleTouchEnd : undefined}
          className="px-gutter-md pt-2.5 pb-gutter-sm border-b border-outline-variant/50 bg-obsidian/80 flex flex-col gap-2 shrink-0"
        >
          {compact && <div className="w-11 h-1.5 rounded-full bg-outline-variant/80 mx-auto" />}

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-sapphire/25 to-amethyst/25 border border-sapphire/50 flex items-center justify-center shrink-0">
                <Icon name={currentMeta.icon} className="text-title-md text-primary" />
              </div>
              <h2 className="font-headline text-headline-sm text-on-surface break-words">
                {currentMeta.title}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close tool"
              className="min-w-[44px] min-h-[44px] shrink-0 rounded-full bg-surface-container-low/80 border border-outline-variant/60 flex items-center justify-center text-on-surface-variant active:scale-95 transition-transform cursor-pointer"
            >
              <Icon name="close" className="text-title-md" />
            </button>
          </div>

          {/* 3-Way One-Thumb Tool Switcher */}
          <div
            role="tablist"
            aria-label="Field Utility Tools"
            className="grid grid-cols-3 gap-1.5 p-1 rounded-full bg-surface-container-lowest/90 border border-outline-variant/60"
          >
            {FIELD_TOOL_TABS.map((tab) => {
              const selected = activeTool === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onSelectTool(tab.id)}
                  className={`min-h-[44px] rounded-full inline-flex items-center justify-center gap-1.5 font-label text-label-md transition-colors cursor-pointer ${
                    selected
                      ? 'bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-semibold'
                      : 'text-on-surface-variant'
                  }`}
                >
                  <Icon name={tab.icon} className="text-body-md shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tool Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-gutter-md pt-gutter-md pb-safe-inset">
          {activeTool === 'bubble_level' && (
            <BubbleLevel onSendToChat={onSendToChat} onToast={onToast} />
          )}
          {activeTool === 'ocr_reader' && (
            <OcrReader
              compact={compact}
              onSendToChat={onSendToChat}
              onSaveToArtifacts={onSaveToArtifacts}
              onToast={onToast}
            />
          )}
          {activeTool === 'qr_scanner' && (
            <QrScanner compact={compact} onSendToChat={onSendToChat} onToast={onToast} />
          )}
        </div>
      </section>
    </div>
  );
}
