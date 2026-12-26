import { useRef, useState } from 'react';
import { VENDOR_MODELS } from '../data/seedData';
import type { EffortLevel, InferenceSelection, VendorId, ProviderConfig } from '../types';
import { Icon } from './Icon';
import { ToggleSwitch } from './ToggleSwitch';

interface QuickInferenceSheetProps {
  open: boolean;
  providers: ProviderConfig[];
  active: InferenceSelection;
  defaultSelection: InferenceSelection;
  rememberLastUsed: boolean;
  onChangeActive: (next: InferenceSelection) => void;
  onChangeRemember: (next: boolean) => void;
  onSetDefault: (next: InferenceSelection) => void;
  onClose: () => void;
}

const VENDORS: Array<{ id: VendorId; label: string }> = [
  { id: 'google', label: 'Google' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'groq', label: 'Groq' },
  { id: 'nvidia', label: 'NVIDIA' },
  { id: 'custom', label: 'Custom' },
];

const EFFORTS: EffortLevel[] = ['Off', 'Low', 'Med', 'High', 'Auto'];

export function QuickInferenceSheet({
  open,
  providers,
  active,
  defaultSelection,
  rememberLastUsed,
  onChangeActive,
  onChangeRemember,
  onSetDefault,
  onClose,
}: QuickInferenceSheetProps) {
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);

  if (!open) return null;

  const modelCatalog = (provider: VendorId) => {
    const known = VENDOR_MODELS[provider];
    const ids = providers.find(p => p.id === provider)?.models ?? known.map(m => m.id);
    return [...new Set([...ids, ...(provider === active.provider ? [active.model] : [])])].map(id =>
      known.find(m => m.id === id) ?? {id, label:id, shortLabel:id.split('/').pop() || id, badge:'Pricing unverified'});
  };
  const models = modelCatalog(active.provider);
  const currentModelMeta = models.find((m) => m.id === active.model) ?? models[0];
  const isDefault =
    active.provider === defaultSelection.provider &&
    active.model === defaultSelection.model &&
    active.reasoningEffort === defaultSelection.reasoningEffort;

  const handleDragStart = (e: React.TouchEvent<HTMLElement>) => {
    startYRef.current = e.touches[0]?.clientY ?? null;
    setDragY(0);
  };

  const handleDragMove = (e: React.TouchEvent<HTMLElement>) => {
    if (startYRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? startYRef.current;
    const dy = currentY - startYRef.current;
    if (dy > 0) {
      setDragY(dy);
    }
  };

  const handleDragEnd = () => {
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
      className="absolute inset-0 z-50 bg-obsidian/65 backdrop-blur-sm flex flex-col justify-end items-center fade-enter"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Inference Sheet"
    >
      <section
        style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        className="w-full max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-[28px] bg-surface/96 backdrop-blur-2xl border-t border-x border-outline-variant/70 px-page-margin pt-1 pb-safe-inset flex flex-col gap-gutter-md shadow-2xl shadow-cosmic-indigo/40 sheet-enter transition-transform duration-150 aether-glass"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Touch-Draggable Grab Handle */}
        <div
          onTouchStart={handleDragStart}
          onTouchMove={handleDragMove}
          onTouchEnd={handleDragEnd}
          className="flex flex-col items-center touch-none select-none"
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Drag down or tap to close Quick Inference Sheet"
            className="w-full min-h-[44px] flex items-center justify-center cursor-pointer"
          >
            <span className="w-11 h-1.5 rounded-full bg-outline/70" />
          </button>

          <header className="w-full flex items-center justify-between gap-gutter-sm pb-1">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <Icon name="tune" className="text-title-md text-primary shrink-0" />
              <h2 className="font-title text-title-md text-on-surface truncate">
                Quick Inference
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Quick Inference"
              className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-on-surface-variant cursor-pointer"
            >
              <Icon name="close" className="text-title-md" />
            </button>
          </header>
        </div>

        {/* Vendor Selector */}
        <div className="flex flex-col gap-gutter-xs">
          <span className="font-label text-label-md text-on-surface-variant">Vendor</span>
          <div
            role="tablist"
            aria-label="Model vendor"
            className="flex items-center gap-gutter-xs overflow-x-auto no-scrollbar pb-1"
          >
            {VENDORS.map((vendor) => {
              const selected = active.provider === vendor.id;
              return (
                <button
                  key={vendor.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    const firstModel = modelCatalog(vendor.id)[0].id;
                    onChangeActive({ ...active, provider: vendor.id, model: firstModel });
                  }}
                  className={`shrink-0 min-h-[44px] px-4 rounded-full font-label text-label-md transition-colors cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'font-semibold bg-gradient-to-r from-sapphire to-amethyst text-obsidian shadow-sm shadow-sapphire/30'
                      : 'bg-surface-container-low/90 border border-outline-variant/60 text-on-surface-variant'
                  }`}
                >
                  {vendor.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Model Selector (16px text-base prevents Android focus zoom) */}
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <label
              htmlFor="quick-model-select"
              className="font-label text-label-md text-on-surface-variant"
            >
              Model
            </label>
            <span className="font-mono text-mono-sm text-electric-blue tabular-nums whitespace-nowrap">
              {currentModelMeta.badge}
            </span>
          </div>
          <div className="relative">
            <select
              id="quick-model-select"
              value={active.model}
              onChange={(e) => onChangeActive({ ...active, model: e.target.value })}
              className="w-full min-h-[48px] appearance-none rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/70 px-gutter-md py-2.5 pr-11 font-mono text-base text-on-surface focus:border-sapphire focus:ring-1 focus:ring-sapphire focus:outline-none"
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <Icon
              name="expand_more"
              className="text-title-md text-outline pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2"
            />
          </div>
        </div>

        {active.provider==="nvidia"&&<p className="text-outline text-body-sm">Nemotron: Off disables thinking; Low, Med and High set reasoning budgets. Auto uses the endpoint default.</p>}
        {/* Reasoning Effort */}
        <div className="flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="font-label text-label-md text-on-surface-variant">
              Reasoning effort
            </span>
            <span className="font-mono text-mono-sm text-primary">{active.reasoningEffort}</span>
          </div>
          <div
            role="radiogroup"
            aria-label="Reasoning effort"
            className="grid grid-cols-5 gap-1 p-1 rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60"
          >
            {(active.provider === 'groq' && active.model === 'openai/gpt-oss-120b' ? EFFORTS.filter(e => e !== 'Off') : EFFORTS).map((effort) => {
              const selected = active.reasoningEffort === effort;
              return (
                <button
                  key={effort}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onChangeActive({ ...active, reasoningEffort: effort })}
                  className={`min-h-[44px] rounded-sm font-label text-label-md transition-colors cursor-pointer ${
                    selected
                      ? 'font-semibold bg-gradient-to-r from-sapphire to-amethyst text-obsidian'
                      : 'text-on-surface-variant'
                  }`}
                >
                  {effort}
                </button>
              );
            })}
          </div>
        </div>

        {/* Persistence Footer */}
        <footer className="pt-gutter-sm border-t border-outline-variant/50 flex items-center justify-between gap-gutter-sm">
          <div className="inline-flex items-center gap-1 min-w-0">
            <ToggleSwitch
              checked={rememberLastUsed}
              onChange={onChangeRemember}
              ariaLabel="Remember last used"
              size="sm"
            />
            <span className="font-label text-label-md text-on-surface truncate">
              Remember last
            </span>
          </div>

          <button
            type="button"
            onClick={() => onSetDefault(active)}
            className={`shrink-0 min-h-[44px] inline-flex items-center gap-gutter-xs px-4 rounded-full font-label text-label-md transition-all cursor-pointer ${
              isDefault
                ? 'font-semibold bg-gradient-to-r from-sapphire to-amethyst text-obsidian shadow-sm shadow-sapphire/30'
                : 'bg-surface-container-low/90 border border-sapphire/60 text-primary'
            }`}
          >
            <span>{isDefault ? 'Default ✓' : 'Set Default'}</span>
          </button>
        </footer>
      </section>
    </div>
  );
}
