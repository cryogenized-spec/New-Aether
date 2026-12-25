import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';

interface BubbleLevelProps {
  onSendToChat?: (text: string) => void;
  onToast: (msg: string) => void;
}

interface OrientationSample {
  x: number; // roll (gamma)
  y: number; // pitch (beta)
}

type SensorStatus = 'waiting' | 'live' | 'needs_permission' | 'unavailable';

const LEVEL_TOLERANCE_DEG = 0.5;
const MAX_DISPLAY_DEG = 30;
const HAPTIC_COOLDOWN_MS = 900;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatDeg(val: number): string {
  const fixed = Math.abs(val) < 0.05 ? '0.0' : val.toFixed(1);
  const sign = val > 0.04 ? '+' : '';
  return `${sign}${fixed}°`;
}

export function BubbleLevel({ onSendToChat, onToast }: BubbleLevelProps) {
  const [raw, setRaw] = useState<OrientationSample>({ x: 0, y: 0 });
  const [offset, setOffset] = useState<OrientationSample>({ x: 0, y: 0 });
  const [held, setHeld] = useState(false);
  const [heldSample, setHeldSample] = useState<OrientationSample>({ x: 0, y: 0 });
  const [sensorStatus, setSensorStatus] = useState<SensorStatus>('waiting');
  const [listeningEnabled, setListeningEnabled] = useState(true);

  const wasLevelRef = useRef(false);
  const lastVibrateRef = useRef(0);
  const receivedEventRef = useRef(false);

  const checkNeedsExplicitPermission = useCallback((): boolean => {
    const DOE = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    return typeof DOE?.requestPermission === 'function';
  }, []);

  const requestSensorPermission = async () => {
    const DOE = window.DeviceOrientationEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof DOE?.requestPermission !== 'function') {
      setListeningEnabled(true);
      return;
    }
    try {
      const res = await DOE.requestPermission();
      if (res === 'granted') {
        setListeningEnabled(true);
        setSensorStatus('waiting');
        onToast('Orientation sensor access granted');
      } else {
        setSensorStatus('needs_permission');
        onToast('Orientation sensor permission denied');
      }
    } catch {
      setSensorStatus('needs_permission');
      onToast('Could not request orientation sensor access');
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setSensorStatus('unavailable');
      return;
    }

    if (checkNeedsExplicitPermission() && !receivedEventRef.current) {
      setSensorStatus('needs_permission');
    }

    if (!listeningEnabled) return;

    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.beta === null && e.gamma === null) return;
      receivedEventRef.current = true;
      setSensorStatus('live');
      const nextX = clamp(e.gamma ?? 0, -90, 90);
      const nextY = clamp(e.beta ?? 0, -90, 90);
      setRaw({ x: nextX, y: nextY });
    };

    window.addEventListener('deviceorientation', handleOrientation);

    const fallbackTimer = window.setTimeout(() => {
      if (!receivedEventRef.current) {
        setSensorStatus((prev) =>
          prev === 'waiting'
            ? checkNeedsExplicitPermission()
              ? 'needs_permission'
              : 'unavailable'
            : prev
        );
      }
    }, 1300);

    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      window.clearTimeout(fallbackTimer);
    };
  }, [checkNeedsExplicitPermission, listeningEnabled]);

  const calibratedX = raw.x - offset.x;
  const calibratedY = raw.y - offset.y;

  const displayX = held ? heldSample.x : calibratedX;
  const displayY = held ? heldSample.y : calibratedY;

  const isLevel =
    Math.abs(displayX) <= LEVEL_TOLERANCE_DEG && Math.abs(displayY) <= LEVEL_TOLERANCE_DEG;

  // Subtle haptic cue when entering within ±0.5° of level
  useEffect(() => {
    if (sensorStatus !== 'live' || held) {
      wasLevelRef.current = false;
      return;
    }
    if (isLevel && !wasLevelRef.current) {
      const now = Date.now();
      if (now - lastVibrateRef.current >= HAPTIC_COOLDOWN_MS) {
        lastVibrateRef.current = now;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          try {
            navigator.vibrate(25);
          } catch {
            // ignore unsupported vibration call
          }
        }
      }
    }
    wasLevelRef.current = isLevel;
  }, [isLevel, sensorStatus, held]);

  const handleZeroCalibrate = () => {
    setOffset({ x: raw.x, y: raw.y });
    if (held) {
      setHeldSample({ x: 0, y: 0 });
    }
    onToast('Zero offset calibrated for flat surface');
  };

  const handleResetZero = () => {
    setOffset({ x: 0, y: 0 });
    onToast('Calibration offset cleared');
  };

  const handleToggleHold = () => {
    if (!held) {
      setHeldSample({ x: calibratedX, y: calibratedY });
      setHeld(true);
      onToast('Reading frozen (Hold)');
    } else {
      setHeld(false);
    }
  };

  const isCalibrated = Math.abs(offset.x) > 0.05 || Math.abs(offset.y) > 0.05;

  // Map X/Y degrees into circular SVG bullseye coordinates (radius <= 92px inside r=108 outer ring)
  const normX = displayX / MAX_DISPLAY_DEG;
  const normY = displayY / MAX_DISPLAY_DEG;
  const vecMag = Math.hypot(normX, normY);
  const clampedScale = vecMag > 1 ? 1 / vecMag : 1;
  const maxTravel = 88;
  const bubbleCx = 130 + normX * clampedScale * maxTravel;
  const bubbleCy = 130 + normY * clampedScale * maxTravel;

  const totalTilt = Math.hypot(displayX, displayY);

  return (
    <div className="flex flex-col gap-gutter-md max-w-full">
      {/* Sensor Status / Permission Banner */}
      {sensorStatus === 'needs_permission' && (
        <div className="p-gutter-sm rounded-DEFAULT bg-warning/10 border border-warning/45 flex items-center justify-between gap-2">
          <span className="font-body text-body-sm text-on-surface">
            Tap to grant orientation sensor access.
          </span>
          <button
            type="button"
            onClick={() => void requestSensorPermission()}
            className="min-h-[44px] px-3.5 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold shrink-0 cursor-pointer"
          >
            Enable
          </button>
        </div>
      )}

      {sensorStatus === 'unavailable' && (
        <div className="p-gutter-sm rounded-DEFAULT bg-surface-container-low/90 border border-outline-variant/60 flex items-start gap-2">
          <Icon name="warning" className="text-body-lg text-warning shrink-0 mt-0.5" />
          <p className="font-body text-body-sm text-on-surface-variant">
            Orientation sensors are unavailable on this device or browser context. Open on an Android phone over HTTPS for live 2D tilt sensing.
          </p>
        </div>
      )}

      {/* Circular SVG Bullseye */}
      <div className="relative flex flex-col items-center justify-center py-2">
        <div className="relative w-[244px] h-[244px] flex items-center justify-center">
          <svg
            viewBox="0 0 260 260"
            className="w-full h-full drop-shadow-[0_0_24px_rgba(59,130,246,0.18)]"
            role="img"
            aria-label={`2D surface bubble level showing X ${formatDeg(displayX)} and Y ${formatDeg(displayY)}`}
          >
            <defs>
              <radialGradient id="aetherBullseyeBg" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="#131934" />
                <stop offset="70%" stopColor="#0B0E1E" />
                <stop offset="100%" stopColor="#070812" />
              </radialGradient>
              <linearGradient id="aetherBubbleGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={isLevel ? '#4ADE80' : '#3B82F6'} />
                <stop offset="100%" stopColor={isLevel ? '#22C55E' : '#A855F7'} />
              </linearGradient>
              <filter id="aetherBubbleGlow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Outer Glass Rim */}
            <circle
              cx="130"
              cy="130"
              r="120"
              fill="url(#aetherBullseyeBg)"
              stroke={isLevel ? 'rgba(74,222,128,0.65)' : 'rgba(99,102,241,0.45)'}
              strokeWidth="1.5"
            />

            {/* Concentric Calibration Rings */}
            <circle
              cx="130"
              cy="130"
              r="96"
              fill="none"
              stroke="rgba(148,163,184,0.16)"
              strokeWidth="1"
              strokeDasharray="3 5"
            />
            <circle
              cx="130"
              cy="130"
              r="62"
              fill="none"
              stroke="rgba(148,163,184,0.2)"
              strokeWidth="1"
            />
            <circle
              cx="130"
              cy="130"
              r="28"
              fill="none"
              stroke={isLevel ? 'rgba(74,222,128,0.8)' : 'rgba(96,165,250,0.45)'}
              strokeWidth="1.4"
            />

            {/* Crosshair Axes */}
            <line
              x1="18"
              y1="130"
              x2="242"
              y2="130"
              stroke="rgba(148,163,184,0.22)"
              strokeWidth="1"
            />
            <line
              x1="130"
              y1="18"
              x2="130"
              y2="242"
              stroke="rgba(148,163,184,0.22)"
              strokeWidth="1"
            />

            {/* Cardinal Degree Markers */}
            <text
              x="130"
              y="26"
              textAnchor="middle"
              fill="rgba(148,163,184,0.6)"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              -Y
            </text>
            <text
              x="130"
              y="243"
              textAnchor="middle"
              fill="rgba(148,163,184,0.6)"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              +Y
            </text>
            <text
              x="26"
              y="125"
              textAnchor="middle"
              fill="rgba(148,163,184,0.6)"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              -X
            </text>
            <text
              x="234"
              y="125"
              textAnchor="middle"
              fill="rgba(148,163,184,0.6)"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              +X
            </text>

            {/* Glowing Bubble Indicator */}
            <g
              style={{
                transform: `translate(${bubbleCx - 130}px, ${bubbleCy - 130}px)`,
                transition: 'transform 70ms linear',
              }}
            >
              <circle
                cx="130"
                cy="130"
                r="19"
                fill="url(#aetherBubbleGrad)"
                filter="url(#aetherBubbleGlow)"
                opacity="0.95"
              />
              <circle
                cx="124"
                cy="123"
                r="5.5"
                fill="rgba(255,255,255,0.45)"
              />
            </g>

            {/* Center ±0.5° Pinpoint Dot */}
            <circle
              cx="130"
              cy="130"
              r="3"
              fill={isLevel ? '#4ADE80' : 'rgba(226,232,240,0.6)'}
            />
          </svg>
        </div>

        {/* Status Pill */}
        <div className="flex items-center gap-2 mt-1">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border font-mono text-mono-sm ${
              held
                ? 'bg-warning/15 border-warning/50 text-warning'
                : isLevel
                ? 'bg-success/15 border-success/50 text-success'
                : 'bg-surface-container-low border-sapphire/45 text-primary'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                held ? 'bg-warning' : isLevel ? 'bg-success' : 'bg-sapphire'
              }`}
            />
            <span>
              {held
                ? 'HOLD FROZEN'
                : isLevel
                ? 'LEVEL ±0.5°'
                : `TILT ${totalTilt.toFixed(1)}°`}
            </span>
          </span>
          {isCalibrated && (
            <span className="px-2.5 py-1 rounded-full bg-secondary/15 border border-secondary/40 font-mono text-mono-sm text-secondary">
              ZEROED
            </span>
          )}
        </div>
      </div>

      {/* Large JetBrains Mono X° / Y° Readout */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-gutter-md rounded-md bg-surface-container-lowest/90 border border-outline-variant/60 flex flex-col items-center gap-0.5">
          <span className="font-mono text-mono-sm text-outline">X · ROLL</span>
          <span className="font-mono text-[26px] leading-tight font-medium text-electric-blue tabular-nums">
            {formatDeg(displayX)}
          </span>
        </div>
        <div className="p-gutter-md rounded-md bg-surface-container-lowest/90 border border-outline-variant/60 flex flex-col items-center gap-0.5">
          <span className="font-mono text-mono-sm text-outline">Y · PITCH</span>
          <span className="font-mono text-[26px] leading-tight font-medium text-secondary tabular-nums">
            {formatDeg(displayY)}
          </span>
        </div>
      </div>

      {/* Controls: Zero / Calibrate + Hold */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={handleZeroCalibrate}
          className="min-h-[48px] px-3 rounded-DEFAULT bg-surface-container-low border border-sapphire/50 text-primary font-label text-label-md font-medium inline-flex items-center justify-center gap-2 active:scale-95 transition-transform cursor-pointer"
        >
          <Icon name="crosshair" className="text-title-md" />
          <span>Zero / Calibrate</span>
        </button>

        <button
          type="button"
          onClick={handleToggleHold}
          aria-pressed={held}
          className={`min-h-[48px] px-3 rounded-DEFAULT border font-label text-label-md font-semibold inline-flex items-center justify-center gap-2 active:scale-95 transition-transform cursor-pointer ${
            held
              ? 'bg-gradient-to-r from-sapphire to-amethyst border-transparent text-obsidian'
              : 'bg-surface-container-low border-outline-variant/70 text-on-surface'
          }`}
        >
          <Icon name={held ? 'play_circle' : 'pause'} className="text-title-md" />
          <span>{held ? 'Resume' : 'Hold'}</span>
        </button>
      </div>

      {/* Secondary Row: Reset Zero + Send Reading */}
      <div className="flex items-center justify-between gap-2">
        {isCalibrated ? (
          <button
            type="button"
            onClick={handleResetZero}
            className="min-h-[44px] px-3.5 rounded-full bg-surface-container-lowest/90 border border-outline-variant/60 font-mono text-mono-sm text-on-surface-variant cursor-pointer"
          >
            Clear Offset ({offset.x.toFixed(1)}°, {offset.y.toFixed(1)}°)
          </button>
        ) : (
          <span className="font-mono text-mono-sm text-outline">
            Haptic pulse at ±0.5° lock
          </span>
        )}

        {onSendToChat && (
          <button
            type="button"
            onClick={() =>
              onSendToChat(
                `Bubble Level measurement: X (roll) ${formatDeg(displayX)}, Y (pitch) ${formatDeg(
                  displayY
                )} · ${isLevel ? 'LEVEL (±0.5°)' : `Tilt ${totalTilt.toFixed(1)}°`}${
                  isCalibrated ? ' [zero-calibrated]' : ''
                }.`
              )
            }
            className="min-h-[44px] px-3.5 rounded-full bg-surface-container-low border border-outline-variant/60 text-on-surface font-label text-label-sm inline-flex items-center gap-1.5 active:scale-95 transition-transform cursor-pointer shrink-0"
          >
            <Icon name="send" className="text-body-md text-primary" />
            <span>Log to Chat</span>
          </button>
        )}
      </div>
    </div>
  );
}
