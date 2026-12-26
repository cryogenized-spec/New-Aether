import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';

interface OcrReaderProps {
  compact?: boolean;
  onSendToChat: (text: string) => void;
  onSaveToArtifacts: (text: string, sourceName: string) => void;
  onToast: (msg: string) => void;
}

export function OcrReader({
  compact = false,
  onSendToChat,
  onSaveToArtifacts,
  onToast,
}: OcrReaderProps) {
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string>('ocr_capture');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [isRunningOcr, setIsRunningOcr] = useState(false);
  const [ocrStatus, setOcrStatus] = useState<string>('');
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [extractedText, setExtractedText] = useState<string>('');
  const [confidence, setConfidence] = useState<number | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraActive]);

  const setPreviewFromBlob = (blob: Blob, label: string) => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
    }
    const url = URL.createObjectURL(blob);
    objectUrlRef.current = url;
    setImagePreviewUrl(url);
    setSourceLabel(label);
    setExtractedText(''); setConfidence(null); setOcrProgress(0); setOcrStatus('');
    setCameraError(null);
  };

  const handleOpenRearCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      cameraFallbackInputRef.current?.click();
      return;
    }

    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      setCameraError('Live camera unavailable — use Snapshot File or Upload Image below.');
      cameraFallbackInputRef.current?.click();
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      onToast('Camera frame not ready yet');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        setPreviewFromBlob(blob, `camera_${Date.now()}.png`);
        stopCamera();
        onToast('Snapshot captured — tap Run OCR');
      },
      'image/png',
      0.92
    );
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setPreviewFromBlob(file, file.name);
    stopCamera();
    e.target.value = '';
  };

  // Lazy-load tesseract.js ONLY when the user triggers OCR
  const handleRunOcr = async () => {
    if (!imagePreviewUrl || isRunningOcr) return;
    setIsRunningOcr(true);
    setOcrStatus('Loading OCR engine...');
    setOcrProgress(5);

    let worker: Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>> | null = null;

    try {
      const tesseract = await import('tesseract.js');
      setOcrStatus('Initializing language worker...');
      const ocrBase = new URL('/ocr/', window.location.origin).href;
      // AAPT automatically expands .gz assets in the APK; the PWA keeps the compressed file.
      const native = Boolean(window.AetherNative?.isNativeApk?.());
      let languageResponse = await fetch(ocrBase + (native ? 'eng.traineddata' : 'eng.traineddata.gz'), { signal: AbortSignal.timeout(15000) });
      if (!languageResponse.ok) languageResponse = await fetch(ocrBase + (native ? 'eng.traineddata.gz' : 'eng.traineddata'), { signal: AbortSignal.timeout(15000) });
      if (!languageResponse.ok) throw new Error('Bundled OCR language data unavailable: HTTP ' + languageResponse.status);
      const language = new Uint8Array(await languageResponse.arrayBuffer());
      if (language.byteLength < 100000) throw new Error('Bundled OCR language data is incomplete');

      // Pass bytes into the worker rather than relying on WebView worker fetch or IndexedDB.
      // Some Android WebViews stall on cache access or worker asset fetches.
      let initializationRejected = false;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      let rejectInitialization: (error: Error) => void = () => {};
      const initializationFailure = new Promise<never>((_, reject) => {
        rejectInitialization = reject;
        timeoutId = setTimeout(() => reject(new Error('OCR initialization timed out; close the tool and retry.')), 30000);
      });
      const startup = tesseract.createWorker([{code:'eng',data:language}], 1, {
        workerPath: ocrBase + 'worker.min.js',
        corePath: ocrBase + 'tesseract-core-lstm.wasm.js',
        langPath: ocrBase,
        workerBlobURL: false,
        cacheMethod: 'none',
        errorHandler: (error: unknown) => rejectInitialization(new Error(String(error))),
        logger: (m: { status?: string; progress?: number }) => {
          if (initializationRejected) return;
          if (m.status) setOcrStatus(m.status);
          if (typeof m.progress === 'number') setOcrProgress(Math.max(8, Math.round(m.progress * 100)));
        },
      }).then(async (readyWorker) => {
        if (initializationRejected) await readyWorker.terminate();
        return readyWorker;
      });
      try { worker = await Promise.race([startup, initializationFailure]); }
      catch (err) { initializationRejected = true; throw err; }
      finally { if (timeoutId) clearTimeout(timeoutId); }

      const img = new Image();
      img.src = imagePreviewUrl;
      await img.decode();
      const canvas = document.createElement('canvas');
      const scale = Math.min(2, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Image processing unavailable');
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.filter = 'grayscale(1) contrast(1.5)';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      await worker.setParameters({ tessedit_pageseg_mode: tesseract.PSM.SPARSE_TEXT });
      let result = await worker.recognize(canvas);
      if (result.data.confidence < 75 || result.data.text.trim().length < 12) {
        setOcrStatus('Checking original image...');
        await worker.setParameters({ tessedit_pageseg_mode: tesseract.PSM.AUTO });
        const alternative = await worker.recognize(imagePreviewUrl);
        const score = (r: typeof result) => r.data.confidence * Math.min(1, r.data.text.trim().length / 20);
        if (score(alternative) > score(result)) result = alternative;
      }
      const text = (result.data.text || '').trim();
      setConfidence(Math.round(result.data.confidence));
      setExtractedText(text);
      setOcrProgress(100);
      setOcrStatus(text ? (result.data.confidence < 75 ? 'Low confidence — check text or retake' : 'Extraction complete — review text') : 'No legible text detected');
      onToast(text ? `Extracted ${text.length} characters` : 'No text detected in image');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'OCR failed';
      setOcrStatus(`Error: ${msg}`);
      onToast('OCR engine error — verify network or image clarity');
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch {
          // ignore cleanup failure
        }
      }
      setIsRunningOcr(false);
    }
  };

  const handleCopy = async () => {
    if (!extractedText.trim()) return;
    try {
      await navigator.clipboard.writeText(extractedText);
      onToast('Copied OCR text to clipboard');
    } catch {
      onToast('Clipboard access unavailable');
    }
  };

  return (
    <div className="flex flex-col gap-gutter-md max-w-full">
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={cameraFallbackInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={handleFileChange}
      />

      <p className="text-center text-body-sm text-on-surface-variant">Fill the frame with text, keep it in focus and avoid glare.</p>
      {/* Capture Source Actions */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => (cameraActive ? stopCamera() : void handleOpenRearCamera())}
          className={`min-h-[48px] px-3 rounded-DEFAULT border font-label text-label-md inline-flex items-center justify-center gap-2 active:scale-95 transition-transform cursor-pointer ${
            cameraActive
              ? 'bg-error-container/35 border-error/50 text-error'
              : 'bg-surface-container-low border-sapphire/50 text-primary'
          }`}
        >
          <Icon name={cameraActive ? 'close' : 'photo_camera'} className="text-title-md" />
          <span>{cameraActive ? 'Close Cam' : 'Rear Camera'}</span>
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[48px] px-3 rounded-DEFAULT bg-surface-container-low border border-outline-variant/70 text-on-surface font-label text-label-md inline-flex items-center justify-center gap-2 active:scale-95 transition-transform cursor-pointer"
        >
          <Icon name="upload_file" className="text-title-md text-secondary" />
          <span>Upload Image</span>
        </button>
      </div>

      {cameraError && (
        <p className="font-mono text-mono-sm text-warning break-words">{cameraError}</p>
      )}

      {/* Live Rear Camera Viewfinder */}
      {cameraActive && (
        <div className="relative rounded-md overflow-hidden border border-sapphire/60 bg-obsidian">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className={`w-full object-contain ${compact ? "max-h-[300px]" : "h-[58dvh]"}`}
          />
          <div className="p-2.5 bg-obsidian/90 border-t border-outline-variant/40 flex justify-center">
            <button
              type="button"
              onClick={handleCaptureFrame}
              className="min-h-[44px] px-6 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold active:scale-95 transition-transform cursor-pointer"
            >
              Capture Snapshot
            </button>
          </div>
        </div>
      )}

      {/* Image Preview + Run OCR Trigger */}
      {imagePreviewUrl && !cameraActive && (
        <div className="rounded-md overflow-hidden border border-outline-variant/60 bg-surface-container-lowest/90 flex flex-col">
          <img
            src={imagePreviewUrl}
            alt="Selected document for OCR"
            className={`w-full object-contain bg-obsidian/80 ${compact ? "max-h-[240px]" : "max-h-[55dvh]"}`}
          />
          <div className="p-2.5 border-t border-outline-variant/40 flex items-center justify-between gap-2">
            <span className="font-mono text-mono-sm text-on-surface-variant min-w-0 break-all">
              {sourceLabel}
            </span>
            <button
              type="button"
              disabled={isRunningOcr}
              onClick={() => void handleRunOcr()}
              className="min-h-[44px] px-4 rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold disabled:opacity-50 active:scale-95 transition-transform shrink-0 cursor-pointer"
            >
              {isRunningOcr ? 'Reading...' : 'Run OCR'}
            </button>
          </div>
        </div>
      )}

      {!imagePreviewUrl && !cameraActive && (
        <div className="p-5 rounded-md bg-surface-container-lowest/75 border border-dashed border-outline-variant/60 flex flex-col items-center text-center gap-1.5">
          <Icon name="scan_text" className="text-[28px] text-primary" />
          <span className="font-label text-label-lg text-on-surface">
            On-Demand Local OCR
          </span>
          <span className="font-body text-body-sm text-on-surface-variant">
            Tesseract loads lazily only when you tap Run OCR — zero cold-boot overhead.
          </span>
        </div>
      )}

      {/* Progress Bar */}
      {(isRunningOcr || ocrStatus) && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 font-mono text-mono-sm">
            <span className="text-on-surface-variant min-w-0 break-words">{ocrStatus}</span>
            <span className="text-electric-blue tabular-nums shrink-0">{ocrProgress}%</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-surface-container-lowest overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-sapphire to-amethyst transition-all duration-150"
              style={{ width: `${ocrProgress}%` }}
            />
          </div>
        </div>
      )}

      {/* Editable Monospace Extracted Text */}
      <label className="flex flex-col gap-1.5">
        <span className="font-label text-label-md text-on-surface-variant">
          Extracted Text (editable){confidence !== null ? ` · OCR confidence ${confidence}%` : ''}
        </span>
        <textarea
          rows={5}
          value={extractedText}
          onChange={(e) => setExtractedText(e.target.value)}
          placeholder="Captured text will appear here..."
          className="w-full max-w-full rounded-DEFAULT bg-surface-container-lowest/95 border border-outline-variant/60 p-3 font-mono text-base text-on-surface focus:border-sapphire focus:outline-none"
        />
      </label>

      {/* Output Actions */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          disabled={!extractedText.trim()}
          onClick={() => void handleCopy()}
          className="min-h-[44px] px-2 rounded-DEFAULT bg-surface-container-low border border-outline-variant/70 text-on-surface font-label text-label-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-40 active:scale-95 transition-transform cursor-pointer"
        >
          <Icon name="copy" className="text-body-md text-primary" />
          <span>Copy</span>
        </button>

        <button
          type="button"
          disabled={!extractedText.trim()}
          onClick={() => onSendToChat(extractedText.trim())}
          className="min-h-[44px] px-2 rounded-DEFAULT bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 active:scale-95 transition-transform cursor-pointer"
        >
          <Icon name="send" className="text-body-md" />
          <span>To Chat</span>
        </button>

        <button
          type="button"
          disabled={!extractedText.trim()}
          onClick={() => onSaveToArtifacts(extractedText.trim(), sourceLabel)}
          className="min-h-[44px] px-2 rounded-DEFAULT bg-surface-container-low border border-amethyst/45 text-secondary font-label text-label-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-40 active:scale-95 transition-transform cursor-pointer"
        >
          <Icon name="bookmark" className="text-body-md" />
          <span>Artifact</span>
        </button>
      </div>
    </div>
  );
}
