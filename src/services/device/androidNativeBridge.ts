import type { FieldToolId } from '../../types';

export interface AssistScreenPayload {
  screenshotDataUrl?: string;
  screenText?: string;
  packageName?: string;
  capturedAt?: number;
}

export interface NativeAndroidBridge {
  startNativeWav?: () => string;
  stopNativeWav?: () => string;
  cancelNativeWav?: () => void;
  copyDiagnosticText?: (text: string) => void;
  nativePermissionReport?: () => string;
  saveDeviceProviderKey?: (provider: string, key: string) => boolean;
  hasDeviceProviderKey?: (provider: string) => boolean;
  clearDeviceProviderKey?: (provider: string) => boolean;
  startDeviceProviderCheck?: (provider: string, model: string) => string;
  pollDeviceProviderCheck?: (id: string) => string;
  startDeviceInference?: (request: string) => string;
  pollDeviceInference?: (id: string) => string;
  cancelDeviceInference?: (id: string) => void;
  saveGroqVoiceKey?: (value: string) => boolean;
  hasGroqVoiceKey?: () => boolean;
  reuseGroqVoiceKeyForInference?: () => boolean;
  clearGroqVoiceKey?: () => boolean;
  startGroqTranscription?: (audio: string, mime: string) => string;
  pollGroqTranscription?: (job: string) => string;
  cancelGroqTranscription?: (job: string) => void;
  saveServerAccess?: (origin: string, token: string) => boolean;
  loadServerAccess?: (origin: string) => string;
  clearServerAccess?: () => boolean;
  isNativeApk?: () => boolean;
  getDeviceAbi?: () => string;
  startTimer?: (seconds: number, label: string) => boolean;
  setAlarm?: (hour: number, minutes: number, label: string) => boolean;
  requestRuntimePermissions?: () => void;
  openAssistantSettings?: () => void;
  openNotificationAccessSettings?: () => void;
  requestAssistContext?: () => string;
  dismissAssistOverlay?: () => void;
  expandToFullApp?: (prompt: string) => void;
}

declare global {
  interface Window {
    AetherNative?: NativeAndroidBridge;
    __AETHER_BACKEND_URL__?: string;
    __AETHER_ASSIST_CONTEXT__?: AssistScreenPayload;
  }
}

export function isNativeAndroidApk(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(window.AetherNative?.isNativeApk?.() ?? window.AetherNative);
  } catch {
    return false;
  }
}

export function startAndroidTimer(seconds: number, label = 'Aether Timer'): {
  ok: boolean;
  message: string;
} {
  const safeSeconds = Math.max(1, Math.min(86400, Math.round(seconds)));
  const safeLabel = label.trim().slice(0, 64) || 'Aether Timer';

  if (typeof window !== 'undefined' && window.AetherNative?.startTimer) {
    try {
      const started = window.AetherNative.startTimer(safeSeconds, safeLabel);
      if (started) {
        return {
          ok: true,
          message: `Started Android timer (${formatDuration(safeSeconds)} · ${safeLabel}).`,
        };
      }
    } catch {
      // fall through
    }
  }

  return {
    ok: false,
    message: `Timer intent (${formatDuration(safeSeconds)} · ${safeLabel}) requires the installed Android APK.`,
  };
}

export function parseQuickTimerCommand(prompt: string): {
  seconds: number;
  label: string;
} | null {
  const match = prompt.match(
    /\b(?:start|set|create|begin)?\s*(?:a\s+)?(\d+(?:\.\d+)?)\s*(sec(?:ond)?s?|s|min(?:ute)?s?|m|h(?:ou)?rs?|h)\s+timer(?:\s+(?:for|called|named)\s+(.+))?/i
  ) ??
    prompt.match(
      /\btimer\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*(sec(?:ond)?s?|s|min(?:ute)?s?|m|h(?:ou)?rs?|h)(?:\s+(?:for|called|named)\s+(.+))?/i
    );

  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2].toLowerCase();
  const multiplier = unit.startsWith('h') ? 3600 : unit.startsWith('m') ? 60 : 1;
  const seconds = Math.round(amount * multiplier);
  const label = (match[3] ?? '').replace(/[.!?]+$/, '').trim() || 'Aether Timer';
  return { seconds, label };
}

export function parseQuickFieldToolCommand(prompt: string): FieldToolId | null {
  const lower = prompt.toLowerCase();
  if (/\b(bubble\s*level|spirit\s*level|surface\s*level|open\s*level|whip\s*up\s*(?:the\s*)?level)\b/.test(lower)) {
    return 'bubble_level';
  }
  if (/\b(ocr\s*reader|scan\s*text|read\s*text\s*from\s*(?:camera|image)|open\s*ocr)\b/.test(lower)) {
    return 'ocr_reader';
  }
  if (/\b(qr\s*(?:code\s*)?scan(?:ner)?|barcode\s*scan(?:ner)?|open\s*qr)\b/.test(lower)) {
    return 'qr_scanner';
  }
  return null;
}

export function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0 && secs > 0) return `${mins}m ${secs}s`;
  if (mins > 0) return `${mins}m`;
  return `${secs}s`;
}

export function readNativeAssistContext(): AssistScreenPayload | null {
  if (typeof window === 'undefined') return null;
  if (window.__AETHER_ASSIST_CONTEXT__) {
    return window.__AETHER_ASSIST_CONTEXT__;
  }
  if (window.AetherNative?.requestAssistContext) {
    try {
      const raw = window.AetherNative.requestAssistContext();
      if (raw) {
        const parsed = JSON.parse(raw) as AssistScreenPayload;
        window.__AETHER_ASSIST_CONTEXT__ = parsed;
        return parsed;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function subscribeNativeAssistContext(
  onPayload: (payload: AssistScreenPayload) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: Event) => {
    const detail = (event as CustomEvent<AssistScreenPayload>).detail;
    if (detail && (detail.screenshotDataUrl || detail.screenText)) {
      window.__AETHER_ASSIST_CONTEXT__ = detail;
      onPayload(detail);
    }
  };
  window.addEventListener('aether:assist_context', handler);
  return () => window.removeEventListener('aether:assist_context', handler);
}

export function openAndroidAssistantSettings(): boolean {
  if (typeof window !== 'undefined' && window.AetherNative?.openAssistantSettings) {
    window.AetherNative.openAssistantSettings();
    return true;
  }
  return false;
}

export function requestAndroidRuntimePermissions(): boolean {
  if (typeof window !== 'undefined' && window.AetherNative?.requestRuntimePermissions) {
    window.AetherNative.requestRuntimePermissions();
    return true;
  }
  return false;
}

export function dismissNativeAssistOverlay(): boolean {
  if (typeof window !== 'undefined' && window.AetherNative?.dismissAssistOverlay) {
    window.AetherNative.dismissAssistOverlay();
    return true;
  }
  return false;
}

export function expandNativeAssistToApp(prompt = ''): boolean {
  if (typeof window !== 'undefined' && window.AetherNative?.expandToFullApp) {
    window.AetherNative.expandToFullApp(prompt);
    return true;
  }
  return false;
}
