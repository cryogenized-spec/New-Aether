import { apiFetch } from '../apiFetch';
import type { ProviderStreamRequest, StreamEvent, SttResponse } from './types';

export async function* streamChatCompletion(
  req: ProviderStreamRequest,
  signal: AbortSignal
): AsyncGenerator<StreamEvent, void, unknown> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    yield {
      type: 'error',
      code: 'offline',
      provider: req.provider,
      message: 'Device appears offline. Reconnect to reach the inference server.',
    };
    return;
  }

  const native = window.AetherNative;
  if (native?.hasDeviceProviderKey?.(req.provider)) {
    const job = native.startDeviceInference?.(JSON.stringify(req));
    if (!job) {
      yield {type:'error',code:'upstream',provider:req.provider,message:'Direct device inference could not start. Check the selected supported model and try again.'};
      return;
    }
    try {
      const started = Date.now();
      while (!signal.aborted && Date.now() - started < 300000) {
        const raw = native.pollDeviceInference?.(job);
        if (raw) {
          const batch = JSON.parse(raw) as {finished:boolean;events:StreamEvent[]};
          for (const event of batch.events) {
            yield event;
            if (event.type === 'done' || event.type === 'error') return;
          }
          if (batch.finished) break;
        }
        await new Promise(resolve => setTimeout(resolve, 120));
      }
      yield {type:'error',code:signal.aborted?'aborted':'upstream',provider:req.provider,message:signal.aborted?'Generation stopped.':'Direct provider stream ended or timed out.'};
    } finally { native.cancelDeviceInference?.(job); }
    return;
  }

  if (native?.isNativeApk?.() && ['nvidia','groq'].includes(req.provider)) {
    yield {type:'error',code:'upstream',provider:req.provider,message:'Configure this provider in the Android device keychain (Lockbox). No desktop key fallback.'};
    return;
  }

  let response: Response;
  try {
    response = await apiFetch('/api/chat/stream', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
  } catch (err: unknown) {
    if (signal.aborted) {
      yield { type: 'error', code: 'aborted', provider: req.provider, message: 'Generation stopped.' };
      return;
    }
    yield {
      type: 'error',
      code: 'offline',
      provider: req.provider,
      message: err instanceof Error ? err.message : 'Unable to reach inference server.',
    };
    return;
  }

  if (!response.ok || !response.body) {
    let payload: { error?: string; code?: StreamEvent extends { type: 'error' } ? never : string } = {};
    try {
      payload = await response.json();
    } catch {
      // ignore
    }
    yield {
      type: 'error',
      code:
        response.status === 429
          ? 'quota_429'
          : response.status === 503 || response.status === 401 || response.status === 403
          ? 'missing_key'
          : 'upstream',
      status: response.status,
      provider: req.provider,
      message: payload.error || `Server error (${response.status})`,
    };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const line = frame
          .split('\n')
          .find((l) => l.startsWith('data:'));
        if (!line) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;
        try {
          const event = JSON.parse(jsonStr) as StreamEvent;
          yield event;
        } catch {
          // Ignore heartbeat lines
        }
      }
    }
  } catch (err: unknown) {
    if (signal.aborted) {
      yield { type: 'error', code: 'aborted', provider: req.provider, message: 'Generation stopped.' };
      return;
    }
    yield {
      type: 'error',
      code: 'upstream',
      provider: req.provider,
      message: err instanceof Error ? err.message : 'Stream interrupted.',
    };
  } finally {
    reader.releaseLock();
  }
}

export async function transcribeAudioBlob(
  blob: Blob,
  signal?: AbortSignal
): Promise<SttResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Offline: unable to reach Cloudflare or Groq Whisper.');
  }

  const arrayBuf = await blob.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const audioBase64 = btoa(binary);

  const native = window.AetherNative;
  if (native?.hasGroqVoiceKey?.()) {
    if (blob.size > 25000000) throw new Error('Recording exceeds the Groq free-tier 25 MB file limit.');
    const job = native.startGroqTranscription?.(audioBase64, blob.type || 'audio/webm');
    if (!job) throw new Error('Unable to start device Groq transcription.');
    try {
      for (let attempt = 0; attempt < 120; attempt++) {
        if (signal?.aborted) throw new Error('Transcription cancelled.');
        const result = native.pollGroqTranscription?.(job);
        if (result) {
          const data = JSON.parse(result);
          if (data.error) throw Object.assign(new Error(data.error), {status: data.status});
          return data as SttResponse;
        }
        await new Promise(resolve => setTimeout(resolve, 500));
      }
      throw new Error('Direct Groq voice transcription timed out.');
    } finally { native.cancelGroqTranscription?.(job); }
  }

  if (native?.isNativeApk?.()) throw new Error('Configure Groq Whisper in the Android Lockbox. No desktop key fallback.');
  const res = await apiFetch('/api/stt', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      audioBase64,
      mimeType: blob.type || 'audio/webm',
    }),
  });

  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data.error || `STT failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = data.code;
    throw err;
  }
  return data as SttResponse;
}
