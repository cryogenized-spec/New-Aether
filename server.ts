import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  getProviderAdapter,
  transcribeWithFailover,
} from './src/services/providers/serverAdapters';
import type {
  ChatTurn,
  ProviderId,
  ProviderStreamRequest,
  ReasoningEffort,
} from './src/services/providers/types';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

const VALID_PROVIDERS = new Set<ProviderId>(['google', 'openai', 'anthropic', 'groq', 'custom']);
const VALID_EFFORTS = new Set<ReasoningEffort>(['Off', 'Low', 'Med', 'High', 'Auto']);

function hasKey(name: string): boolean {
  const val = process.env[name];
  return Boolean(val && val.trim().length > 0 && val !== 'MY_GEMINI_API_KEY');
}

function parseStreamRequest(body: Record<string, unknown>): ProviderStreamRequest | null {
  const rawMessage = typeof body.message === 'string' ? body.message.trim() : '';
  if (!rawMessage) return null;

  const provider: ProviderId =
    typeof body.provider === 'string' && VALID_PROVIDERS.has(body.provider as ProviderId)
      ? (body.provider as ProviderId)
      : 'google';

  const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim() : 'gemini-helium';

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

const app = express();
app.use(express.json({ limit: '10mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    providers: {
      google: hasKey('GEMINI_API_KEY'),
      openai: hasKey('OPENAI_API_KEY'),
      anthropic: hasKey('ANTHROPIC_API_KEY'),
      groq: hasKey('GROQ_API_KEY'),
      custom: hasKey('CUSTOM_LLM_API_KEY'),
    },
    stt: {
      cloudflare: hasKey('CLOUDFLARE_ACCOUNT_ID') && hasKey('CLOUDFLARE_API_TOKEN'),
      groq: hasKey('GROQ_API_KEY'),
    },
    mcpRelay: hasKey('MCP_RELAY_BEARER_TOKEN'),
    timestamp: new Date().toISOString(),
  });
});

app.post('/api/mcp/relay-session', (_req: Request, res: Response) => {
  const secret = process.env.MCP_RELAY_BEARER_TOKEN?.trim();
  if (!secret) {
    res.status(503).json({
      error: 'MCP_RELAY_BEARER_TOKEN is not configured on the server.',
      code: 'missing_key',
    });
    return;
  }
  const issuedAt = Math.floor(Date.now() / 1000);
  const nonce = crypto.randomBytes(12).toString('hex');
  const payload = `aether-relay:${issuedAt}:${nonce}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  res.json({
    token: `${payload}.${sig}`,
    expiresInSec: 300,
  });
});

app.post('/api/chat/stream', async (req: Request, res: Response) => {
  const parsed = parseStreamRequest((req.body ?? {}) as Record<string, unknown>);
  if (!parsed) {
    res.status(400).json({ error: 'Message text is required.', code: 'upstream' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  const adapter = getProviderAdapter(parsed.provider);
  try {
    for await (const event of adapter.stream(parsed, controller.signal)) {
      if (res.writableEnded) break;
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    }
  } catch (err: unknown) {
    if (!res.writableEnded && !controller.signal.aborted) {
      const msg = err instanceof Error ? err.message : 'Unexpected streaming error.';
      res.write(
        `data: ${JSON.stringify({ type: 'error', code: 'upstream', provider: parsed.provider, message: msg })}\n\n`
      );
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/chat', async (req: Request, res: Response) => {
  const parsed = parseStreamRequest((req.body ?? {}) as Record<string, unknown>);
  if (!parsed) {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  const adapter = getProviderAdapter(parsed.provider);
  let text = '';
  let latencyMs = 0;

  for await (const event of adapter.stream(parsed, controller.signal)) {
    if (event.type === 'text') {
      text += event.text;
    } else if (event.type === 'done') {
      latencyMs = event.latencyMs;
    } else if (event.type === 'error') {
      const httpStatus =
        event.code === 'quota_429'
          ? 429
          : event.code === 'missing_key'
          ? 503
          : event.status && event.status >= 400
          ? event.status
          : 500;
      res.status(httpStatus).json({ error: event.message, code: event.code });
      return;
    }
  }

  res.json({ text: text.trim(), provider: parsed.provider, model: parsed.model, latencyMs });
});

app.post('/api/stt', async (req: Request, res: Response) => {
  const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
  const mimeType =
    typeof req.body?.mimeType === 'string' && req.body.mimeType.startsWith('audio/')
      ? req.body.mimeType
      : 'audio/webm';

  if (!audioBase64 || audioBase64.length > 12_000_000) {
    res.status(400).json({ error: 'Valid audio payload is required.' });
    return;
  }

  const controller = new AbortController();
  req.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  try {
    const result = await transcribeWithFailover(audioBase64, mimeType, controller.signal);
    res.json(result);
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 503;
    const message = err instanceof Error ? err.message : 'Speech-to-text failed.';
    res.status(status >= 400 && status < 600 ? status : 503).json({
      error: message,
      code: status === 429 ? 'quota_429' : 'missing_key',
    });
  }
});

app.post('/api/ping', async (req: Request, res: Response) => {
  const start = Date.now();
  const provider: ProviderId =
    typeof req.body?.provider === 'string' && VALID_PROVIDERS.has(req.body.provider as ProviderId)
      ? (req.body.provider as ProviderId)
      : 'google';
  const model = typeof req.body?.model === 'string' ? req.body.model : 'gemini-helium';
  const customBaseUrl = typeof req.body?.customBaseUrl === 'string' ? req.body.customBaseUrl : undefined;

  const adapter = getProviderAdapter(provider);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    for await (const event of adapter.stream(
      {
        provider,
        model,
        message: 'Reply with OK.',
        reasoningEffort: 'Off',
        customBaseUrl,
      },
      controller.signal
    )) {
      if (event.type === 'error') {
        clearTimeout(timeout);
        res.status(event.code === 'quota_429' ? 429 : 503).json({
          ok: false,
          provider,
          code: event.code,
          latencyMs: Date.now() - start,
          error: event.message,
        });
        return;
      }
      if (event.type === 'text' || event.type === 'done') {
        clearTimeout(timeout);
        controller.abort();
        res.json({
          ok: true,
          provider,
          model,
          latencyMs: Date.now() - start,
        });
        return;
      }
    }
    clearTimeout(timeout);
    res.json({ ok: true, provider, model, latencyMs: Date.now() - start });
  } catch (err: unknown) {
    clearTimeout(timeout);
    res.status(502).json({
      ok: false,
      provider,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : 'Ping failed.',
    });
  }
});

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const staticDir = fs.existsSync(distDir) ? distDir : path.resolve(process.cwd(), 'dist');
    app.use(express.static(staticDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Aether Deck server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Aether Deck server:', err);
  process.exit(1);
});
