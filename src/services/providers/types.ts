export type ProviderId = 'google' | 'openai' | 'anthropic' | 'groq' | 'nvidia' | 'custom';
export type ReasoningEffort = 'Off' | 'Low' | 'Med' | 'High' | 'Auto';

export type StreamErrorCode =
  | 'quota_429'
  | 'missing_key'
  | 'offline'
  | 'aborted'
  | 'invalid_url'
  | 'upstream';

export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'reasoning'; text: string }
  | {
      type: 'tool_call';
      id: string;
      name: string;
      args?: Record<string, unknown>;
      result?: string;
    }
  | {
      type: 'error';
      code: StreamErrorCode;
      message: string;
      provider?: ProviderId;
      status?: number;
    }
  | {
      type: 'done';
      model: string;
      provider: ProviderId;
      latencyMs: number;
    };

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface ProviderStreamRequest {
  provider: ProviderId;
  model: string;
  message: string;
  systemInstruction?: string;
  history?: ChatTurn[];
  contextNote?: string;
  reasoningEffort?: ReasoningEffort;
  customBaseUrl?: string;
  responseSchema?: Record<string, unknown>;
  deviceTools?: string[];
  deviceToolResults?: Array<{ id: string; name: string; args: Record<string, unknown>; result: string }>;
}

export interface ProviderAdapter {
  id: ProviderId;
  stream: (
    req: ProviderStreamRequest,
    signal: AbortSignal,
    env?: Record<string, string | undefined>
  ) => AsyncGenerator<StreamEvent, void, unknown>;
}

export interface SttResponse {
  text: string;
  providerUsed: 'cloudflare' | 'groq';
  failedOver: boolean;
  latencyMs: number;
}
