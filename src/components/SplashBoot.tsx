import { useEffect, useState } from 'react';
import { OVA_CORRIDOR_IMAGE } from '../data/seedData';
import { Icon } from './Icon';

interface SplashBootProps {
  onFinish: () => void;
}

export function SplashBoot({ onFinish }: SplashBootProps) {
  const [progress, setProgress] = useState(38);
  const [status, setStatus] = useState('Initializing local sandbox · Keystore locked · MCP standby');
  const [imageError, setImageError] = useState(false);

  // Cold-boot sequence strictly under 800 ms
  useEffect(() => {
    const t1 = window.setTimeout(() => {
      setProgress(82);
      setStatus('Verifying adapters · Keystore ready · 3 MCP armed');
    }, 240);
    const t2 = window.setTimeout(() => {
      setProgress(100);
      setStatus('Deck online · Entering workspace');
    }, 520);
    const t3 = window.setTimeout(() => {
      onFinish();
    }, 760);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
    };
  }, [onFinish]);

  return (
    <div
      className="absolute inset-0 z-50 bg-obsidian text-on-background flex flex-col overflow-hidden cursor-pointer fade-enter"
      onClick={onFinish}
      role="dialog"
      aria-modal="true"
      aria-label="Aether Deck cold-boot splash"
    >
      {!imageError ? (
        <img
          src={OVA_CORRIDOR_IMAGE}
          alt="Atmospheric nocturnal anime corridor overlooking rain-misted skyline"
          referrerPolicy="no-referrer"
          onError={() => setImageError(true)}
          className="absolute inset-0 w-full h-full object-cover object-center z-0"
        />
      ) : (
        <div className="absolute inset-0 z-0 cosmic-nebula-bg" aria-hidden="true" />
      )}

      <div
        className="absolute inset-0 z-10 bg-gradient-to-b from-obsidian/80 via-obsidian/20 to-obsidian/92 pointer-events-none"
        aria-hidden="true"
      />

      {/* 12px inset 1px border HUD frame with safe-area padding */}
      <div className="relative z-20 flex-1 px-[12px] pt-safe-inset pb-safe-inset flex flex-col w-full">
        <div className="flex-1 border border-outline-variant/75 rounded-sm p-gutter-lg flex flex-col justify-between relative overflow-hidden">
          <div className="flex items-center justify-between gap-gutter-sm">
            <span className="inline-flex items-center gap-gutter-xs px-3 py-1.5 rounded-full bg-obsidian/80 backdrop-blur-md border border-outline-variant/70 font-mono text-mono-sm text-on-surface tracking-wider">
              <span className="w-1.5 h-1.5 rounded-full bg-electric-blue" />
              01 / AETHER
            </span>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFinish();
              }}
              className="min-h-[44px] inline-flex items-center gap-gutter-xs px-4 rounded-full bg-obsidian/75 backdrop-blur-md border border-outline-variant/60 font-label text-label-md text-on-surface active:scale-95 transition-transform cursor-pointer"
            >
              <span>Enter</span>
              <Icon name="arrow_forward" className="text-body-md text-primary" />
            </button>
          </div>

          <div className="flex flex-col gap-gutter-md">
            <section className="p-gutter-lg rounded-md bg-obsidian/80 backdrop-blur-xl border border-outline-variant/70 flex flex-col gap-gutter-sm">
              <h1 className="font-display text-display-lg-mobile text-on-surface">
                Aether Deck
              </h1>
              <p className="font-mono text-mono-sm text-on-surface-variant break-words">{status}</p>
            </section>

            <div
              className="w-full h-1 rounded-full bg-surface-container-highest/70 overflow-hidden"
              role="progressbar"
              aria-valuenow={progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="System boot progress"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-sapphire to-amethyst transition-all duration-200 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
