import crypto from 'crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { DesktopScheduler, runScheduledHeretic } from './src/services/server/scheduler';
import { runDesktopPython } from './src/services/server/pythonSandbox';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import {
  embedTextsWithGemini,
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

import { VALID_PROVIDERS, isAllowedModel, parseStreamRequest, hasKey as hasEnvKey } from './src/services/providers/requests';
const hasKey = (name: string) => hasEnvKey(name, process.env);

const app = express();
app.use(express.json({ limit: '10mb' }));
// Allow the packaged WebView to reach an authenticated HTTPS backend.
app.use('/api', (req, res, next) => {
  if (req.get('Origin') === 'https://appassets.androidplatform.net') {
    if (!process.env.AETHER_ACCESS_TOKEN) {
      res.status(403).json({ error: 'Configure server access authentication for native clients.' });
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', 'https://appassets.androidplatform.net');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') { res.sendStatus(204); return; }
  }
  next();
});
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  const code = process.env.AETHER_ACCESS_TOKEN;
  if (!code) { res.status(503).json({error:'Server access code not configured.'}); return; }
  if (code) {
    const expected = Buffer.from('Bearer ' + code);
    const actual = Buffer.from(req.get('Authorization') || '');
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      res.status(401).json({error:'Enter the Aether access code in API Lockbox.'}); return;
    }
  }
  next();
});

// No scheduler in generic/cloud deployments; desktop state stays outside the repository.
const scheduler = process.env.AETHER_ENABLE_SCHEDULER === '1' && process.env.AETHER_SCHEDULER_FILE
  ? new DesktopScheduler(process.env.AETHER_SCHEDULER_FILE, runScheduledHeretic) : undefined;
app.get('/api/scheduler', (_req, res) => {
  if (!scheduler) {res.status(503).json({error:'Desktop scheduler is not enabled.'}); return;}
  res.json({jobs:scheduler.list()});
});
app.post('/api/scheduler', (req,res) => {
  if (!scheduler) {res.status(503).json({error:'Desktop scheduler is not enabled.'}); return;}
  try {res.status(201).json({job:scheduler.create(req.body)});}
  catch(e){res.status(400).json({error:e instanceof Error?e.message:'Unable to add job'});}
});
app.post('/api/scheduler/remove', (req,res) => {
  if (!scheduler) {res.status(503).json({error:'Desktop scheduler is not enabled.'}); return;}
  try {res.status(scheduler.remove(String(req.body?.id))?200:404).json({ok:true});}
  catch(e){res.status(409).json({error:e instanceof Error?e.message:'Unable to remove job'});}
});

app.post('/api/python/run', async (req: Request, res: Response) => {
  if (!process.env.AETHER_ACCESS_TOKEN || process.env.AETHER_ENABLE_PYTHON_SANDBOX !== '1') {
    res.status(503).json({ error: 'Desktop Python sandbox is not enabled.' }); return;
  }
  if (typeof req.body?.code !== 'string') { res.status(400).json({ error: 'Python code required.' }); return; }
  const controller = new AbortController();
  res.on('close', () => { if (!res.writableEnded) controller.abort(); });
  const result = await runDesktopPython(req.body.code, controller.signal);
  if (!res.destroyed) res.json(result);
});

async function localModelReady(): Promise<boolean> {
  if (process.env.AETHER_LOCAL_LLAMA !== '1') return false;
  try { return (await fetch('http://127.0.0.1:8080/health', {signal: AbortSignal.timeout(1500), redirect:'error'})).ok; }
  catch { return false; }
}
const runSystemctl = promisify(execFile);
async function localStatus() {
  const enabled = process.env.AETHER_LOCAL_LLAMA === '1';
  if (!enabled) return { enabled, ready: false, state: 'disabled' };
  let state = 'unknown';
  try { state = (await runSystemctl('systemctl', ['--user','show','deck-llama.service','--property=ActiveState','--value'], {timeout:5000})).stdout.trim(); } catch {}
  return { enabled, ready: await localModelReady(), state };
}
app.get('/api/local/status', async (_req, res) => { res.json(await localStatus()); });
app.post('/api/local/wake', async (_req, res) => {
  const status = await localStatus();
  if (!status.enabled) { res.status(503).json({error:'Local model wake is not configured on this backend.'}); return; }
  if (status.ready || status.state === 'activating' || status.state === 'active') { res.json(status); return; }
  try {
    await runSystemctl('systemctl',['--user','start','--no-block','deck-llama.service'],{timeout:5000});
    res.status(202).json(await localStatus());
  } catch { res.status(503).json({error:'Could not start deck-llama.service. Check the desktop service.'}); }
});
app.get('/api/health', async (_req: Request, res: Response) => {
  res.json({
    ok: true,
    scheduler: Boolean(scheduler),
    python: { enabled: Boolean(process.env.AETHER_ACCESS_TOKEN && process.env.AETHER_ENABLE_PYTHON_SANDBOX === '1') },
    providers: {
      google: hasKey('GEMINI_API_KEY'),
      openai: hasKey('OPENAI_API_KEY'),
      anthropic: hasKey('ANTHROPIC_API_KEY'),
      groq: hasKey('GROQ_API_KEY'),
      nvidia: hasKey('NVIDIA_API_KEY'),
      custom: await localModelReady() || hasKey('CUSTOM_LLM_API_KEY'),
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
    res.status(400).json({ error: 'Select a supported free model and enter a message.', code: 'upstream' });
    return;
  }

  if (parsed.provider === 'custom' && !(await localModelReady())) { res.status(503).json({error:'Heretic is not ready. Open Lockbox and choose Wake Heretic.'}); return; }
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const controller = new AbortController();
  res.on('close', () => {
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
    res.status(400).json({ error: 'Select a supported free model and enter a message.' });
    return;
  }

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  const adapter = getProviderAdapter(parsed.provider);
  let text = '';
  let latencyMs = 0;
  const toolCalls: Array<{ id: string; name: string; args?: Record<string, unknown>; result?: string }> = [];

  for await (const event of adapter.stream(parsed, controller.signal)) {
    if (event.type === 'text') {
      text += event.text;
    } else if (event.type === 'tool_call') {
      toolCalls.push(event);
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

  res.json({ text: text.trim(), provider: parsed.provider, model: parsed.model, latencyMs, toolCalls });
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
  res.on('close', () => {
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

// Read-only model discovery with fixed provider URLs; never infer or send user text.
app.get('/api/models/:provider', async (req: Request, res: Response) => {
  const targets: Record<string, {url: string; key: string}> = {
    nvidia: {url:'https://integrate.api.nvidia.com/v1/models', key:'NVIDIA_API_KEY'},
    groq: {url:'https://api.groq.com/openai/v1/models', key:'GROQ_API_KEY'},
  };
  const target = targets[req.params.provider];
  if (!target || !hasKey(target.key)) { res.status(503).json({error:'Model discovery is not configured for this provider.'}); return; }
  try {
    const upstream = await fetch(target.url, {headers:{Authorization:'Bearer '+process.env[target.key]}, redirect:'error', signal:AbortSignal.timeout(10000)});
    if (!upstream.ok) {res.status(502).json({error:`Model discovery HTTP ${upstream.status}`}); return;}
    const data = await upstream.json();
    const models: string[] = (Array.isArray(data.data) ? data.data : []).map((v: {id?: unknown}) => v.id)
      .filter((v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._:/-]{1,180}$/.test(v));
    res.json({models:[...new Set(models)].filter(id => isAllowedModel(req.params.provider as ProviderId, id)).sort(), pricingVerified:false});
  } catch { res.status(502).json({error:'Model discovery unavailable.'}); }
});

app.post('/api/ping', async (req: Request, res: Response) => {
  const provider = req.body?.provider as ProviderId;
  const keys: Record<ProviderId, string> = { google:'GEMINI_API_KEY', openai:'OPENAI_API_KEY', anthropic:'ANTHROPIC_API_KEY', groq:'GROQ_API_KEY', nvidia:'NVIDIA_API_KEY', custom:'CUSTOM_LLM_API_KEY' };
  if (!VALID_PROVIDERS.has(provider)) { res.status(400).json({error:'Unknown provider'}); return; }
  const configured=provider === 'custom' && req.body?.model === 'heretic' ? await localModelReady() : hasKey(keys[provider]);
  res.status(configured?200:503).json({ok:configured,configured,provider,error:configured?undefined:'Provider key not configured'});
});

app.post('/api/embeddings', async (req: Request, res: Response) => {
  const rawTexts = req.body?.texts;
  if (!Array.isArray(rawTexts) || rawTexts.length === 0 || rawTexts.length > 16) {
    res.status(400).json({ error: 'Provide between 1 and 16 text strings.', code: 'upstream' });
    return;
  }
  const texts = rawTexts
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    .map((item) => item.trim().slice(0, 2000));
  if (texts.length === 0) {
    res.status(400).json({ error: 'At least one non-empty text string is required.', code: 'upstream' });
    return;
  }
  try {
    const result = await embedTextsWithGemini(texts, process.env);
    res.json(result);
  } catch (err: unknown) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 503;
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: string }).code)
        : status === 429
        ? 'quota_429'
        : 'upstream';
    const message = err instanceof Error ? err.message : 'Embeddings request failed.';
    res.status(status >= 400 && status < 600 ? status : 503).json({ error: message, code });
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

  app.listen(PORT, process.env.HOST || '127.0.0.1', () => {
    console.log(`Aether Deck server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Aether Deck server:', err);
  process.exit(1);
});
