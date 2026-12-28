import type { FieldToolId } from '../../types';

export interface AssistScreenPayload {
  screenshotDataUrl?: string;
  screenText?: string;
  packageName?: string;
  capturedAt?: number;
}

export interface NativeAndroidBridge {
  saveGroqVoiceKey?: (value: string) => boolean;
  hasGroqVoiceKey?: () => boolean;
  clearGroqVoiceKey?: () => boolean;
  startGroqTranscription?: (audio: string, mime: string) => string;
  pollGroqTranscription?: (job: string) => string;
  cancelGroqTranscription?: (job: string) => void;
  saveServerAccess?: (origin: string, token: string) => boolean;
  loadServerAccess?: (origin: string) => string;
  clearServerAccess?: () => boolean;
  isNativeApk?: () => boolean;
  getDeviceAbi?: () => string;
  queueTimer?: (seconds: number, label: string) => string;
  queueOpenClock?: (screen: string) => string;
  queueAlarm?: (hour: number, minutes: number, label: string) => string;
  pollClockRequest?: (id: string) => string;
  cancelClockRequest?: (id: string) => void;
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

export const MAX_ANDROID_TIMER_SECONDS = 86400;
export interface ClockResult { ok: boolean; message: string; foregroundRequested?: boolean }

export async function awaitClockRequest(
  native: NativeAndroidBridge | undefined,
  enqueue: () => string,
  signal: AbortSignal,
): Promise<ClockResult> {
  if (!native?.pollClockRequest || !native.cancelClockRequest) return { ok: false, message: 'Update the Android app to use Clock tools.' };
  if (signal.aborted) return { ok: false, message: 'Clock request cancelled.' };
  let id = '';
  try {
    id = enqueue();
    if (!id) return { ok: false, message: 'Clock request rejected or assistant is closed.' };
    const cancel = () => native.cancelClockRequest?.(id);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const deadline = Date.now() + 10000;
      while (!signal.aborted && Date.now() < deadline) {
        const raw = native.pollClockRequest(id);
        if (raw) {
          const result = JSON.parse(raw);
          if (typeof result.ok !== 'boolean' || typeof result.message !== 'string') throw new Error('Invalid Clock response.');
          return result;
        }
        await new Promise(resolve => setTimeout(resolve, 80));
      }
      cancel();
      return { ok: false, message: 'Clock request cancelled or its outcome is unknown. Check Clock before retrying.' };
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  } catch {
    if (id) native.cancelClockRequest(id);
    return { ok: false, message: 'Unable to confirm Clock handoff. Check Clock before retrying.' };
  }
}

export async function startAndroidTimer(
  seconds: number, label = 'Aether Timer',
  signal = new AbortController().signal,
  native = typeof window === 'undefined' ? undefined : window.AetherNative
): Promise<ClockResult> {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > MAX_ANDROID_TIMER_SECONDS) {
    return { ok: false, message: 'Timer must be between 1 second and 24 hours; no timer requested.' };
  }
  const safeLabel = label.trim().slice(0, 64) || 'Aether Timer';
  if (!native?.queueTimer) return { ok: false, message: 'The Android Clock tool is unavailable. Update the app.' };
  const result = await awaitClockRequest(native, () => native.queueTimer!(seconds, safeLabel), signal);
  return { ...result, message: result.ok ? `${result.message} (${formatDuration(seconds)} · ${safeLabel})` : result.message };
}

// Strict full-input grammar for offline shortcuts. Natural language outside this
// grammar is handled as conversation instead of immediately executing a tool.
const politePrefix = /^(?:please\s+|(?:can|could|would|will) you\s+|i (?:want|need|would like) you to\s+|i'd like you to\s+)+/i;
function commandText(prompt: string): string {
  return prompt.trim().replace(politePrefix, '').replace(/[.!?]+$/, '').trim();
}

export function parseQuickTimerCommand(prompt: string): { seconds: number; label: string } | null {
  const command = commandText(prompt).replace(/(\d)\s*[-–]\s*(?=[a-z])/gi, '$1 ');
  const unit = '(sec(?:ond)?s?|s|min(?:ute)?s?|m|h(?:ou)?rs?|h)';
  const amount = '(\\d+(?:\\.\\d+)?)';
  const match = command.match(new RegExp('^(?:(?:start|set|create|begin)\\s+(?:a\\s+)?)?' + amount + '\\s*' + unit + '\\s+timer(?:\\s+(?:on (?:my|your|the) phone|for me))?(?:\\s+(?:called|named|for)\\s+(.+))?$', 'i'))
    ?? command.match(new RegExp('^(?:(?:start|set|create|begin)\\s+(?:a\\s+)?)?timer\\s+(?:for\\s+)?' + amount + '\\s*' + unit + '(?:\\s+(?:called|named|for)\\s+(.+))?$', 'i'));
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;
  const scale = match[2].toLowerCase().startsWith('h') ? 3600 : match[2].toLowerCase().startsWith('m') ? 60 : 1;
  return { seconds: value * scale, label: (match[3] ?? '').trim() || 'Aether Timer' };
}

export function parseQuickFieldToolCommand(prompt: string): FieldToolId | null {
  const command = commandText(prompt).toLowerCase()
    .replace(/^(?:open|launch|show(?: me)?|bring up|pull up|whip (?:up|out))\s+/, '')
    .replace(/^(?:the|a|my)\s+/, '').replace(/\s+for me$/, '');
  if (/^(?:bubble\s*level|spirit\s*level|surface\s*level|level)$/.test(command)) return 'bubble_level';
  if (/^(?:ocr(?:\s*reader)?|scan\s*text|read\s*text\s*from\s*(?:camera|image))$/.test(command)) return 'ocr_reader';
  if (/^(?:qr(?:\s*code)?(?:\s*scan(?:ner)?)?|barcode\s*scan(?:ner)?)$/.test(command)) return 'qr_scanner';
  return null;
}

// State-changing tools are exposed only for requests directed at the assistant,
// never for quoted, descriptive, negated, or hypothetical discussion.
export function requestedDeviceActions(prompt: string): Set<string> {
  const command = commandText(prompt).replace(/^(?:(?:listen|okay|ok|hey|you know what)[,!? ]+)+/i, '');
  const actions = new Set<string>();
  if (/["“”]|\b(?:do not|don['’]t|not to|never|instead of|hypothetically|what if|if i|if we|example|yesterday|how to|how do|how can|what is|what are|explain|the meaning of)\b/i.test(command)) return actions;
  const timer = parseQuickTimerCommand(command);
  const field = parseQuickFieldToolCommand(command);
  if (timer || (/^(?:start|set|create|begin)\b/i.test(command) && /\btimer\b/i.test(command))) actions.add('android_start_timer');
  if (/^(?:set|create|start|schedule)\b/i.test(command) && /\balarm\b/i.test(command)) actions.add('android_set_alarm');
  if (/^(?:open|launch|show(?: me)?|bring up|pull up|whip (?:up|out))\b/i.test(command) && /\b(?:clock|alarms?|timers?)\b/i.test(command)) actions.add('android_open_clock');
  if (field || (/^(?:open|launch|show(?: me)?|bring up|pull up|whip (?:up|out)|activate|scan|read)\b/i.test(command) && /\b(?:bubble\s*level|spirit\s*level|surface\s*level|ocr|qr|barcode|scan text)\b/i.test(command))) actions.add('android_open_field_tool');
  return actions;
}

export function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m${secs ? ` ${secs}s` : ''}`;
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
