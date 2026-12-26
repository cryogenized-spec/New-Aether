import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';

interface QrScannerProps {
  compact?: boolean;
  onSendToChat: (text: string) => void;
  onToast: (msg: string) => void;
}

type PayloadKind = 'URL' | 'Wi-Fi' | 'Email' | 'Phone' | 'Code' | 'Text';

interface DecodedScan {
  rawValue: string;
  format: string;
  kind: PayloadKind;
  safeUrl: string | null;
  engine: 'BarcodeDetector' | 'jsQR';
}

interface NativeBarcodeResult {
  rawValue?: string;
  format?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeBarcodeResult[]>;
}

/**
 * Strictly validates an untrusted URL from a QR payload.
 * Allows ONLY http: and https: URLs; blocks javascript:, data:, vbscript:, file:, etc.
 */
function parseSafeHttpUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function classifyPayload(raw: string, format: string): { kind: PayloadKind; safeUrl: string | null } {
  const trimmed = raw.trim();
  const safeUrl = parseSafeHttpUrl(trimmed);
  if (safeUrl) return { kind: 'URL', safeUrl };
  if (/^WIFI:/i.test(trimmed)) return { kind: 'Wi-Fi', safeUrl: null };
  if (/^mailto:/i.test(trimmed) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return { kind: 'Email', safeUrl: null };
  }
  if (/^tel:/i.test(trimmed) || /^\+?[0-9\s\-()]{7,18}$/.test(trimmed)) {
    return { kind: 'Phone', safeUrl: null };
  }
  if (format.toLowerCase() !== 'qr_code' && /^[0-9A-Za-z\-]+$/.test(trimmed)) {
    return { kind: 'Code', safeUrl: null };
  }
  return { kind: 'Text', safeUrl: null };
}

function createNativeDetector(): NativeBarcodeDetector | null {
  if (typeof window === 'undefined' || !('BarcodeDetector' in window)) return null;
  const Ctor = (window as unknown as {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => NativeBarcodeDetector;
  }).BarcodeDetector;
  if (!Ctor) return null;
  try {
    return new Ctor({
      formats: [
        'qr_code',
        'ean_13',
        'ean_8',
        'code_128',
        'code_39',
        'upc_a',
        'upc_e',
        'pdf417',
        'aztec',
        'data_matrix',
      ],
    });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

export function QrScanner({ compact = false, onSendToChat, onToast }: QrScannerProps) {
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [engineLabel, setEngineLabel] = useState<'BarcodeDetector' | 'jsQR'>(() =>
    typeof window !== 'undefined' && 'BarcodeDetector' in window ? 'BarcodeDetector' : 'jsQR'
  );
  const [decoded, setDecoded] = useState<DecodedScan | null>(null);
  const [confirmOpenLink, setConfirmOpenLink] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectorRef = useRef<NativeBarcodeDetector | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  }, []);

  useEffect(() => {
    detectorRef.current = createNativeDetector();
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const decodeCanvasWithJsQr = useCallback(
    async (canvas: HTMLCanvasElement): Promise<DecodedScan | null> => {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { default: jsQR } = await import('jsqr');
      const hit = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: 'dontInvert',
      });
      if (!hit || !hit.data) return null;
      const { kind, safeUrl } = classifyPayload(hit.data, 'qr_code');
      return {
        rawValue: hit.data,
        format: 'QR_CODE',
        kind,
        safeUrl,
        engine: 'jsQR',
      };
    },
    []
  );

  const decodeFrameSource = useCallback(
    async (
      source: HTMLVideoElement | HTMLImageElement,
      width: number,
      height: number
    ): Promise<DecodedScan | null> => {
      if (width <= 0 || height <= 0) return null;

      // 1. Prefer native BarcodeDetector when available
      if (detectorRef.current) {
        try {
          const hits = await detectorRef.current.detect(source);
          const first = hits.find((h) => h.rawValue);
          if (first?.rawValue) {
            const fmt = (first.format || 'qr_code').toUpperCase();
            const { kind, safeUrl } = classifyPayload(first.rawValue, fmt);
            setEngineLabel('BarcodeDetector');
            return {
              rawValue: first.rawValue,
              format: fmt,
              kind,
              safeUrl,
              engine: 'BarcodeDetector',
            };
          }
        } catch {
          // Fall back to jsQR if native detect rejects this source
        }
      }

      // 2. Canvas + jsQR fallback
      const canvas = canvasRef.current ?? document.createElement('canvas');
      canvasRef.current = canvas;
      const maxDim = 720;
      const scale = Math.min(1, maxDim / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

      setEngineLabel('jsQR');
      return decodeCanvasWithJsQr(canvas);
    },
    [decodeCanvasWithJsQr]
  );

  useEffect(() => {
    if (!scanning || !videoRef.current || !streamRef.current) return;
    const video = videoRef.current;
    video.srcObject = streamRef.current;
    void video.play().catch(() => {});

    let cancelled = false;
    let busy = false;
    let lastTick = 0;

    const loop = (ts: number) => {
      if (cancelled) return;
      if (!busy && ts - lastTick >= 220 && video.readyState >= 2 && video.videoWidth > 0) {
        busy = true;
        lastTick = ts;
        void decodeFrameSource(video, video.videoWidth, video.videoHeight)
          .then((result) => {
            if (!cancelled && result) {
              setDecoded(result);
              setConfirmOpenLink(false);
              if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
                try {
                  navigator.vibrate(25);
                } catch {
                  // ignore
                }
              }
              stopCamera();
              onToast(`Decoded ${result.format} (${result.kind})`);
            }
          })
          .finally(() => {
            busy = false;
          });
      }
      rafRef.current = window.requestAnimationFrame(loop);
    };

    rafRef.current = window.requestAnimationFrame(loop);

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scanning, decodeFrameSource, stopCamera, onToast]);

  const handleStartCamera = async () => {
    setCameraError(null);
    setConfirmOpenLink(false);
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraError('Live camera API unavailable — upload a QR or barcode image instead.');
      return;
    }

    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setScanning(true);
    } catch {
      setCameraError('Camera permission denied or unavailable. Use Upload Image to scan.');
    }
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setCameraError(null);
    setConfirmOpenLink(false);
    stopCamera();

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        const result = await decodeFrameSource(img, img.naturalWidth, img.naturalHeight);
        if (result) {
          setDecoded(result);
          onToast(`Decoded ${result.format} via ${result.engine}`);
        } else {
          onToast('No QR code or barcode detected in image');
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      onToast('Could not read selected image');
    };
    img.src = objectUrl;
    e.target.value = '';
  };

  const handleCopy = async () => {
    if (!decoded) return;
    try {
      await navigator.clipboard.writeText(decoded.rawValue);
      onToast('Decoded payload copied');
    } catch {
      onToast('Clipboard unavailable');
    }
  };

  const safeUrlOrigin = decoded?.safeUrl
    ? (() => {
        try {
          return new URL(decoded.safeUrl).origin;
        } catch {
          return decoded.safeUrl;
        }
      })()
    : null;

  return (
    <div className="flex flex-col gap-gutter-md max-w-full">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleUploadImage}
      />

      {/* Engine Status Strip */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/50">
        <span className="font-mono text-mono-sm text-outline">Decoder Engine</span>
        <span className="font-mono text-mono-sm text-electric-blue">
          {engineLabel === 'BarcodeDetector' ? 'Native BarcodeDetector' : 'jsQR Fallback'}
        </span>
      </div>

      {/* Scanner Controls */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => (scanning ? stopCamera() : void handleStartCamera())}
          className={`min-h-[48px] px-3 rounded-DEFAULT border font-label text-label-md inline-flex items-center justify-center gap-2 active:scale-95 transition-transform cursor-pointer ${
            scanning
              ? 'bg-error-container/35 border-error/50 text-error'
              : 'bg-gradient-to-r from-sapphire to-amethyst border-transparent text-obsidian font-semibold'
          }`}
        >
          <Icon name={scanning ? 'stop' : 'photo_camera'} className="text-title-md" />
          <span>{scanning ? 'Stop Scan' : 'Live Camera'}</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[48px] px-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant/70 text-on-surface font-label text-label-md inline-flex items-center justify-center gap-2 active:scale-95 transition-transform cursor-pointer"
        >
          <Icon name="upload_file" className="text-title-md text-secondary" />
          <span>Scan Image</span>
        </button>
      </div>

      {cameraError && (
        <p className="font-mono text-mono-sm text-warning break-words">{cameraError}</p>
      )}

      {/* Live Scanner Viewfinder */}
      {scanning && (
        <div className="relative rounded-md overflow-hidden border border-sapphire/60 bg-obsidian">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full object-contain ${compact ? "h-[230px]" : "h-[62dvh]"}`}
          />
          {/* Corner Targeting Reticle */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <div className={`rounded-lg border-2 border-sapphire/80 shadow-[0_0_0_999px_rgba(7,8,18,0.45)] ${compact ? "w-40 h-40" : "w-[65%] aspect-square"}`} />
          </div>
          <div className="absolute bottom-2 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-obsidian/85 border border-sapphire/50 font-mono text-mono-sm text-primary">
            Align QR or barcode inside frame
          </div>
        </div>
      )}

      {!scanning && !decoded && (
        <div className="p-5 rounded-md bg-surface-container-lowest/75 border border-dashed border-outline-variant/60 flex flex-col items-center text-center gap-1.5">
          <Icon name="qr_code" className="text-[28px] text-primary" />
          <span className="font-label text-label-lg text-on-surface">
            QR &amp; Barcode Scanner
          </span>
          <span className="font-body text-body-sm text-on-surface-variant">
            Uses native BarcodeDetector on Android Chrome with automatic jsQR canvas fallback.
          </span>
        </div>
      )}

      {/* Decoded Payload Card */}
      {decoded && (
        <section className="p-gutter-md rounded-md bg-surface-container-lowest/95 border border-sapphire/55 flex flex-col gap-gutter-sm max-w-full">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="px-2.5 py-0.5 rounded-full bg-sapphire/20 border border-sapphire/50 font-mono text-mono-sm text-primary">
                {decoded.kind}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-surface-container-low border border-outline-variant/60 font-mono text-mono-sm text-on-surface-variant">
                {decoded.format}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setDecoded(null);
                setConfirmOpenLink(false);
              }}
              aria-label="Clear decoded result"
              className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-on-surface-variant cursor-pointer"
            >
              <Icon name="close" className="text-body-lg" />
            </button>
          </div>

          <div className="max-w-full overflow-x-auto p-3 rounded-DEFAULT bg-obsidian/90 border border-outline-variant/50 font-mono text-mono-sm text-on-surface break-all select-all">
            {decoded.rawValue}
          </div>

          {/* Primary Actions */}
          <div className={`grid gap-2 ${decoded.safeUrl ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="min-h-[44px] px-2 rounded-DEFAULT bg-surface-container-low border border-outline-variant/70 text-on-surface font-label text-label-sm inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
            >
              <Icon name="copy" className="text-body-md text-primary" />
              <span>Copy</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onSendToChat(`Scanned ${decoded.format} (${decoded.kind}):\n${decoded.rawValue}`)
              }
              className="min-h-[44px] px-2 rounded-DEFAULT bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-sm font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
            >
              <Icon name="send" className="text-body-md" />
              <span>To Chat</span>
            </button>

            {decoded.safeUrl && (
              <button
                type="button"
                onClick={() => setConfirmOpenLink((prev) => !prev)}
                className="min-h-[44px] px-2 rounded-DEFAULT bg-surface-container-low border border-amethyst/50 text-secondary font-label text-label-sm inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
              >
                <Icon name="open_in_new" className="text-body-md" />
                <span>Open Link</span>
              </button>
            )}
          </div>

          {/* Explicit Untrusted Link Confirmation Panel */}
          {confirmOpenLink && decoded.safeUrl && (
            <div className="p-3 rounded-DEFAULT bg-warning/10 border border-warning/50 flex flex-col gap-2">
              <div className="flex items-start gap-2">
                <Icon name="shield" className="text-title-md text-warning shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="font-label text-label-md text-on-surface">
                    Confirm external link destination
                  </div>
                  <div className="font-mono text-mono-sm text-warning break-all">
                    {safeUrlOrigin}
                  </div>
                  <div className="font-mono text-mono-sm text-on-surface-variant break-all mt-0.5">
                    {decoded.safeUrl}
                  </div>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setConfirmOpenLink(false)}
                  className="min-h-[44px] px-4 rounded-full bg-surface-container-low border border-outline-variant/60 font-label text-label-sm text-on-surface-variant cursor-pointer"
                >
                  Cancel
                </button>
                <a
                  href={decoded.safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setConfirmOpenLink(false)}
                  className="min-h-[44px] px-4 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-sm font-semibold inline-flex items-center gap-1.5"
                >
                  <Icon name="open_in_new" className="text-body-md" />
                  <span>Confirm &amp; Open</span>
                </a>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
