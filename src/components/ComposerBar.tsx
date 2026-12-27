import { useEffect, useRef, useState } from 'react';
import { transcribeAudioBlob } from '../services/providers/clientStream';
import type { InlineBannerState } from '../types';
import { Icon } from './Icon';

interface AttachmentItem {
  id: string;
  name: string;
  kind: 'Documents' | 'Images' | 'Camera' | 'Files';
}

interface ComposerBarProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string, attachments: string[]) => void;
  onStopStreaming?: () => void;
  onSwipeUpComposer?: () => void;
  isStreaming?: boolean;
  placeholder?: string;
  onAttachFile?: (file:File)=>Promise<void>;
  onAttach?: (name: string) => void;
  onBannerError?: (banner: InlineBannerState) => void;
  onToast?: (msg: string) => void;
  pinned?: boolean;
}

export function ComposerBar({
  value,
  onChange,
  onSend,
  onStopStreaming,
  onSwipeUpComposer,
  isStreaming = false,
  placeholder = 'Message Aether or /py ...',
  onAttach,
  onAttachFile,
  onBannerError,
  onToast,
  pinned = false,
}: ComposerBarProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [voiceActive, setVoiceActive] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingKindRef = useRef<AttachmentItem['kind']>('Files');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const swipeStartYRef = useRef<number | null>(null);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 112)}px`;
  }, [value]);

  useEffect(() => {
    if (!voiceActive) {
      setVoiceSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setVoiceSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [voiceActive]);

  const hasTextOrAttachment = value.trim().length > 0 || attachments.length > 0;
  const buttonState: 'streaming' | 'hasTextOrAttachment' | 'empty' = isStreaming
    ? 'streaming'
    : hasTextOrAttachment
    ? 'hasTextOrAttachment'
    : 'empty';

  const formattedTime = `${Math.floor(voiceSeconds / 60)}:${String(voiceSeconds % 60).padStart(
    2,
    '0'
  )}`;

  const stopTracks = (stream?: MediaStream) => {
    stream?.getTracks().forEach((t) => t.stop());
  };

  const nativeRecording = useRef(false);
  const starting = useRef(false);
  useEffect(() => () => {
    if (nativeRecording.current) window.AetherNative?.cancelNativeWav?.();
    const r = recorderRef.current;
    if (r && r.state !== 'inactive') r.stop();
  }, []);

  const startRecording = async () => {
    if (starting.current) return;
    starting.current = true;
    chunksRef.current = [];
    let stream: MediaStream | undefined;
    try {
      if (window.AetherNative?.startNativeWav) {
        const result = JSON.parse(window.AetherNative.startNativeWav());
        if (!result.ok) throw new Error(result.error);
        nativeRecording.current = true;
      } else {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone capture unavailable');
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        recorderRef.current = recorder;
        recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
        recorder.onstop = () => stopTracks(stream);
        recorder.start();
      }
      setVoiceActive(true);
    } catch (err) {
      stopTracks(stream);
      recorderRef.current = null;
      onToast?.(err instanceof Error ? err.message : 'Unable to capture microphone');
    } finally { starting.current = false; }
  };

  const finishRecordingAndTranscribe = async () => {
    setVoiceActive(false);
    const recorder = recorderRef.current;
    recorderRef.current = null;
    let audioBlob: Blob;
    try {
      if (nativeRecording.current) {
        nativeRecording.current = false;
        const result = JSON.parse(window.AetherNative?.stopNativeWav?.() || '{}');
        if (!result.ok || !result.audio_b64) throw new Error(result.error || 'No captured WAV');
        audioBlob = new Blob([Uint8Array.from(atob(result.audio_b64), c => c.charCodeAt(0))], {type:'audio/wav'});
      } else if (recorder && recorder.state !== 'inactive') {
        audioBlob = await new Promise<Blob>((resolve) => {
          const prevStop = recorder.onstop;
          recorder.onstop = (ev) => {
            if (typeof prevStop === 'function') prevStop.call(recorder, ev);
            resolve(new Blob(chunksRef.current, {type: recorder.mimeType || 'audio/webm'}));
          };
          recorder.stop();
        });
      } else throw new Error('No microphone recording was captured');
      if (audioBlob.size <= 64) throw new Error('Recording is empty');
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Capture failed');
      return;
    }
    setTranscribing(true);
    try {
      const result = await transcribeAudioBlob(audioBlob);
      if (result.text) {
        onChange(value ? `${value} ${result.text}` : result.text);
        onToast?.(
          result.failedOver
            ? `Transcribed via Groq Whisper failover (${result.latencyMs} ms)`
            : `Transcribed via ${result.providerUsed === 'cloudflare' ? 'Cloudflare' : 'Groq'} Whisper (${result.latencyMs} ms)`
        );
      }
    } catch (err: unknown) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status)
          : 503;
      const msg =
        err instanceof Error
          ? err.message
          : 'Cloudflare Whisper V3 and Groq fallback are not configured.';
      onBannerError?.({
        code: status === 429 ? 'quota_429' : 'missing_key',
        message: msg,
      });
    } finally {
      setTranscribing(false);
    }
  };

  const cancelRecording = () => {
    if (nativeRecording.current) { window.AetherNative?.cancelNativeWav?.(); nativeRecording.current = false; }
    setVoiceActive(false);
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
  };

  const triggerSend = () => {
    const trimmed = value.trim();
    const attachedNames = attachments.map((a) => a.name);
    if (!trimmed && attachedNames.length === 0) return;
    const messageBody =
      trimmed || `Analyze attached file(s): ${attachedNames.join(', ')}`;
    onChange('');
    setAttachments([]);
    setSheetOpen(false);
    onSend(messageBody, attachedNames);
  };

  const handlePrimaryAction = () => {
    if (buttonState === 'streaming') {
      onStopStreaming?.();
      return;
    }
    if (voiceActive) {
      void finishRecordingAndTranscribe();
      return;
    }
    if (buttonState === 'hasTextOrAttachment') {
      triggerSend();
      return;
    }
    void startRecording();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (buttonState === 'hasTextOrAttachment') {
        triggerSend();
      }
    }
  };

  const attachOptions: Array<{
    kind: AttachmentItem['kind'];
    label: string;
    icon: string;
    accept: string;
    boxClass: string;
  }> = [
    {
      kind: 'Documents',
      label: 'Docs',
      icon: 'description',
      accept: '.pdf,.doc,.docx,.txt,.md,.csv,.json',
      boxClass: 'bg-cosmic-blue/30 border-sapphire/40 text-primary',
    },
    {
      kind: 'Images',
      label: 'Images',
      icon: 'image',
      accept: 'image/*',
      boxClass: 'bg-cosmic-indigo/30 border-amethyst/40 text-secondary',
    },
    {
      kind: 'Camera',
      label: 'Camera',
      icon: 'photo_camera',
      accept: 'image/*',
      boxClass: 'bg-surface-container-high border-outline-variant/60 text-on-surface',
    },
    {
      kind: 'Files',
      label: 'Files',
      icon: 'folder_open',
      accept: '*/*',
      boxClass: 'bg-surface-container-high border-outline-variant/60 text-success',
    },
  ];

  return (
    <div
      onTouchStart={(e) => {
        swipeStartYRef.current = e.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(e) => {
        const startY = swipeStartYRef.current;
        const endY = e.changedTouches[0]?.clientY ?? null;
        swipeStartYRef.current = null;
        if (startY !== null && endY !== null && startY - endY > 40) {
          onSwipeUpComposer?.();
        }
      }}
      className={
        pinned
          ? 'shrink-0 z-20 px-3 pt-2 pb-safe bg-gradient-to-t from-obsidian via-obsidian/95 to-obsidian/40 border-t border-outline-variant/25'
          : 'w-full'
      }
    >
      <div className="w-full flex flex-col gap-2">
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            setSheetOpen(false);
            if (file) {
              try {await onAttachFile?.(file);} catch {return;}
              setAttachments((prev) => [
                ...prev,
                { id: `att-${Date.now()}`, name: file.name, kind: pendingKindRef.current },
              ]);
              onAttach?.(file.name);
            }
          }}
        />

        {/* Compact Attachment Sheet: Documents, Images, Camera, Files */}
        {sheetOpen && (
          <div className="p-2.5 rounded-lg bg-surface/95 backdrop-blur-xl border border-outline-variant/60 grid grid-cols-4 gap-1.5 sheet-enter aether-glass">
            {attachOptions.map((opt) => (
              <button
                key={opt.kind}
                type="button"
                onClick={() => {
                  pendingKindRef.current = opt.kind;
                  if (fileInputRef.current) {
                    fileInputRef.current.accept = opt.accept;
                    fileInputRef.current.click();
                  }
                }}
                className="min-h-[68px] flex flex-col items-center justify-center gap-1.5 p-1.5 rounded-DEFAULT active:bg-surface-container-low transition-colors cursor-pointer"
              >
                <span
                  className={`w-11 h-11 rounded-full border flex items-center justify-center ${opt.boxClass}`}
                >
                  <Icon name={opt.icon} className="text-title-md" />
                </span>
                <span className="font-label text-label-sm text-on-surface whitespace-nowrap">
                  {opt.label}
                </span>
              </button>
            ))}
          </div>
        )}

        {/* Queued Attachment Chips */}
        {attachments.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 max-w-full">
            {attachments.map((att) => (
              <span
                key={att.id}
                className="inline-flex items-center gap-1 pl-3 pr-1 min-h-[44px] max-w-full rounded-full bg-surface-container-low/90 border border-sapphire/45 font-mono text-mono-sm text-primary"
              >
                <Icon name="attach_file" className="text-body-sm shrink-0" />
                <span className="truncate max-w-[160px]">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                  aria-label={`Remove ${att.name}`}
                  className="min-w-[44px] min-h-[44px] -my-1 flex items-center justify-center text-on-surface-variant cursor-pointer shrink-0"
                >
                  <Icon name="close" className="text-body-md" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Frosted Mobile Composer Pill (44x44 controls + 16px text-base input) */}
        <div className="p-1.5 rounded-[24px] bg-surface/88 backdrop-blur-xl border border-outline-variant/70 flex items-end gap-1.5 shadow-lg shadow-obsidian/60 aether-glass">
          <button
            type="button"
            onClick={() => setSheetOpen((prev) => !prev)}
            aria-label="Attach Documents, Images, Camera, or Files"
            className={`min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 rounded-full flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
              sheetOpen
                ? 'text-primary bg-surface-container-low'
                : 'text-on-surface-variant active:bg-surface-container-low'
            }`}
          >
            <Icon name="attach_file" className="text-title-md" />
          </button>

          {!voiceActive ? (
            <div className="flex-1 min-w-0 py-2">
              <textarea
                ref={textareaRef}
                rows={1}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={transcribing ? 'Transcribing audio...' : placeholder}
                disabled={transcribing}
                className="w-full bg-transparent border-0 p-0 font-body aether-chat-text text-on-surface placeholder:text-outline focus:outline-none focus:ring-0 resize-none max-h-28 leading-snug disabled:opacity-60"
              />
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-between gap-2 px-1 min-h-[44px] min-w-0">
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="w-2.5 h-2.5 rounded-full bg-error" />
                <span className="font-mono text-mono-sm text-on-surface tabular-nums">
                  {formattedTime}
                </span>
              </div>
              <div className="flex items-center gap-1 h-6" aria-hidden="true">
                {[0, 120, 240, 360, 480].map((delay, idx) => (
                  <span
                    key={delay}
                    className={`w-1 rounded-full wave-bar ${
                      idx % 3 === 0
                        ? 'h-5 bg-sapphire'
                        : idx % 3 === 1
                        ? 'h-4 bg-primary'
                        : 'h-6 bg-amethyst'
                    }`}
                    style={{ animationDelay: `${delay}ms` }}
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={cancelRecording}
                className="min-h-[44px] px-2.5 font-label text-label-md text-error whitespace-nowrap shrink-0 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}

          {/* 3-State Primary Circular Button (44x44px): empty (Mic) | hasTextOrAttachment (Send) | streaming (Stop) */}
          <button
            type="button"
            disabled={transcribing}
            onClick={handlePrimaryAction}
            aria-label={
              buttonState === 'streaming'
                ? 'Stop streaming'
                : voiceActive
                ? 'Finish voice recording'
                : buttonState === 'hasTextOrAttachment'
                ? 'Send message'
                : 'Record voice message'
            }
            className={`min-w-[44px] min-h-[44px] w-11 h-11 shrink-0 rounded-full flex items-center justify-center active:scale-95 transition-all duration-120 disabled:opacity-50 cursor-pointer ${
              buttonState === 'streaming'
                ? 'bg-error-container border border-error/70 text-on-error-container shadow-lg shadow-error-container/40'
                : buttonState === 'empty' && !voiceActive
                ? 'bg-gradient-to-br from-sapphire to-amethyst text-obsidian shadow-[0_0_20px_rgba(96,165,250,0.45)]'
                : 'bg-gradient-to-br from-sapphire to-amethyst text-obsidian shadow-lg shadow-cosmic-indigo/40'
            }`}
          >
            <Icon
              name={
                buttonState === 'streaming'
                  ? 'stop'
                  : voiceActive || buttonState === 'hasTextOrAttachment'
                  ? 'arrow_upward'
                  : 'mic'
              }
              filled={buttonState === 'streaming'}
              className="text-title-md"
            />
          </button>
        </div>
      </div>
    </div>
  );
}
