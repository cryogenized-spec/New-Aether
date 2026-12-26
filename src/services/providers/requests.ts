import type { ChatTurn, ProviderId, ProviderStreamRequest, ReasoningEffort } from './types';
export const VALID_PROVIDERS = new Set<ProviderId>(['groq', 'nvidia', 'custom']);
const FREE_MODELS: Partial<Record<ProviderId, string[]>> = {
  nvidia: ['nvidia/nemotron-3.5-super-vl-120b-a12b'],
  groq: ['openai/gpt-oss-120b'],
  custom: ['heretic'],
};
export const isAllowedModel = (provider: ProviderId, model: string) => FREE_MODELS[provider]?.includes(model) === true;
const VALID_EFFORTS = new Set<ReasoningEffort>(['Off', 'Low', 'Med', 'High', 'Auto']);

export function hasKey(name: string, env: Record<string, string | undefined>): boolean {
  const val = env[name];
  return Boolean(val && val.trim().length > 0 && val !== 'MY_GEMINI_API_KEY');
}

export function parseStreamRequest(body: Record<string, unknown>): ProviderStreamRequest | null {
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!rawMessage) return null;

  if (typeof body.provider !== 'string' || !VALID_PROVIDERS.has(body.provider as ProviderId)) return null;
  const provider = body.provider as ProviderId;
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (!isAllowedModel(provider, model)) return null;
  const reasoningEffort: ReasoningEffort =
    typeof body.reasoningEffort === 'string' &&
    VALID_EFFORTS.has(body.reasoningEffort as ReasoningEffort)
      ? (body.reasoningEffort as ReasoningEffort)
      : typeof body.effort === 'string' && VALID_EFFORTS.has(body.effort as ReasoningEffort)
      ? (body.effort as ReasoningEffort)
      : 'Auto';

  const history: ChatTurn[] = Array.isArray(body.history)
    ? body.history
        .filter(
          (item): item is ChatTurn =>
            Boolean(item) &&
            typeof item === 'object' &&
            ((item as ChatTurn).role === 'user' || (item as ChatTurn).role === 'assistant') &&
            typeof (item as ChatTurn).content === 'string'
        )
        .slice(-12)
    : [];

  return {
    provider,
    model,
    message: rawMessage,
    systemInstruction:
      typeof body.systemInstruction === 'string' ? body.systemInstruction.trim() : undefined,
    history,
    contextNote: typeof body.contextNote === 'string' ? body.contextNote.trim() : undefined,
    reasoningEffort,
    customBaseUrl: typeof body.customBaseUrl === 'string' ? body.customBaseUrl.trim() : undefined,
  };
}

