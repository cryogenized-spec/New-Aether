import { apiFetch } from '../apiFetch';
import {
  getAdvertisedCapabilities,
  type CapabilitiesConfigMap,
  type DeviceCapabilityTool,
  type ToolResult,
} from '../device/capabilities';

export type RelayConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'killed';

export interface RelayLogEntry {
  id: string;
  time: string;
  direction: 'in' | 'out' | 'sys';
  method: string;
  summary: string;
}

export interface RelayConfig {
  endpointUrl: string;
  killSwitchEngaged: boolean;
}

export type ConfirmationDecision = 'approved_once' | 'always_allowed' | 'denied';

export interface RemoteRelayCallbacks {
  getTools: () => DeviceCapabilityTool[];
  getCapabilitiesConfig: () => CapabilitiesConfigMap;
  onStateChange: (state: RelayConnectionState, detail?: string) => void;
  onLog: (entry: RelayLogEntry) => void;
  onRequestConfirmation: (
    tool: DeviceCapabilityTool,
    args: Record<string, unknown>
  ) => Promise<ConfirmationDecision>;
}

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

const PRIVATE_HOST_REGEX =
  /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|169\.254\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0)$/i;

/**
 * Validates and normalizes a remote HTTPS/WSS MCP relay endpoint.
 * Strictly requires TLS (https/wss) and blocks loopback/private/link-local hosts.
 */
export function normalizeRelayEndpoint(rawUrl: string): { ok: true; wssUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, error: 'Enter a remote HTTPS or WSS relay URL.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'wss:') {
    return { ok: false, error: 'Relay URL must use https:// or wss:// (TLS required).' };
  }
  if (PRIVATE_HOST_REGEX.test(parsed.hostname)) {
    return { ok: false, error: 'Loopback and private network addresses are blocked.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Do not embed credentials inside the relay URL.' };
  }
  parsed.protocol = 'wss:';
  return { ok: true, wssUrl: parsed.toString() };
}

/**
 * Retrieves an authenticated relay bearer token from native Android Keystore
 * or requests a short-lived server-signed handshake token from /api/mcp/relay-session.
 * Never reads or persists plaintext tokens in localStorage.
 */
export async function resolveLockboxRelayToken(): Promise<{
  ok: boolean;
  token?: string;
  source?: 'android-keystore' | 'server-lockbox';
  error?: string;
}> {
  if (typeof window !== 'undefined') {
    const nativeBridge = (
      window as unknown as {
        AetherKeystore?: { getSecret?: (key: string) => Promise<string | null> | string | null };
      }
    ).AetherKeystore;
    if (nativeBridge?.getSecret) {
      const nativeToken = await nativeBridge.getSecret('mcp_relay_bearer_token');
      if (nativeToken && nativeToken.trim()) {
        return { ok: true, token: nativeToken.trim(), source: 'android-keystore' };
      }
    }
  }

  try {
    const res = await apiFetch('/api/mcp/relay-session', { method: 'POST' });
    const data = await res.json();
    if (!res.ok || !data?.token) {
      return {
        ok: false,
        error: data?.error || 'MCP_RELAY_BEARER_TOKEN is not configured in API Lockbox.',
      };
    }
    return { ok: true, token: String(data.token), source: 'server-lockbox' };
  } catch {
    return { ok: false, error: 'Unable to reach server API Lockbox for relay session.' };
  }
}

function nowClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export class RemoteMcpRelayClient {
  private ws: WebSocket | null = null;
  private state: RelayConnectionState = 'disconnected';
  private killSwitchEngaged = false;
  private callbacks: RemoteRelayCallbacks;

  constructor(callbacks: RemoteRelayCallbacks) {
    this.callbacks = callbacks;
  }

  public getState(): RelayConnectionState {
    return this.state;
  }

  public isKilled(): boolean {
    return this.killSwitchEngaged;
  }

  private setState(next: RelayConnectionState, detail?: string): void {
    this.state = next;
    this.callbacks.onStateChange(next, detail);
  }

  private emitLog(direction: RelayLogEntry['direction'], method: string, summary: string): void {
    this.callbacks.onLog({
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: nowClock(),
      direction,
      method,
      summary,
    });
  }

  private sendJson(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public async connect(endpointUrl: string): Promise<void> {
    if (this.killSwitchEngaged) {
      this.setState('killed', 'Disengage Kill Switch before connecting.');
      return;
    }

    const validated = normalizeRelayEndpoint(endpointUrl);
    if (validated.ok === false) {
      this.setState('error', validated.error);
      this.emitLog('sys', 'validate', validated.error);
      return;
    }

    this.disconnectSocketOnly();
    this.setState('connecting', 'Requesting Lockbox token...');

    const auth = await resolveLockboxRelayToken();
    if (!auth.ok || !auth.token) {
      this.setState('error', auth.error || 'Missing Lockbox relay token.');
      this.emitLog('sys', 'auth', auth.error || 'Relay token missing in Lockbox');
      return;
    }

    if (this.killSwitchEngaged) {
      this.setState('killed', 'Kill Switch engaged.');
      return;
    }

    try {
      const ws = new WebSocket(validated.wssUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.killSwitchEngaged) {
          ws.close(4000, 'Kill switch engaged');
          return;
        }
        // Authenticate over encrypted TLS frame (never in query string)
        this.sendJson({
          jsonrpc: '2.0',
          method: 'auth/authenticate',
          params: {
            authorization: `Bearer ${auth.token}`,
            client: 'aether-deck-android-pwa',
          },
        });
        this.setState('connected', `Connected (${auth.source})`);
        this.emitLog('out', 'auth/authenticate', `TLS handshake opened (${auth.source})`);
      };

      ws.onmessage = (event: MessageEvent) => {
        if (typeof event.data === 'string') {
          void this.handleIncomingMessage(event.data);
        }
      };

      ws.onerror = () => {
        if (this.killSwitchEngaged) return;
        this.setState('error', 'WebSocket relay error — verify Worker endpoint & TLS.');
        this.emitLog('sys', 'ws/error', 'Connection error on remote relay');
      };

      ws.onclose = (ev: CloseEvent) => {
        if (this.ws === ws) {
          this.ws = null;
        }
        if (this.killSwitchEngaged) {
          this.setState('killed', 'Disconnected by Kill Switch.');
          return;
        }
        if (this.state !== 'error') {
          this.setState('disconnected', ev.reason || `Closed (${ev.code})`);
        }
        this.emitLog('sys', 'ws/close', `Socket closed (code ${ev.code})`);
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open WebSocket.';
      this.setState('error', msg);
      this.emitLog('sys', 'ws/error', msg);
    }
  }

  private disconnectSocketOnly(): void {
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore close errors
      }
      this.ws = null;
    }
  }

  public disconnect(): void {
    this.disconnectSocketOnly();
    this.setState(this.killSwitchEngaged ? 'killed' : 'disconnected', 'Disconnected');
    this.emitLog('sys', 'disconnect', 'Closed remote MCP relay connection');
  }

  /**
   * One-tap Kill Switch: immediately severs the socket and blocks outbound/inbound tool calls.
   */
  public setKillSwitch(engaged: boolean): void {
    this.killSwitchEngaged = engaged;
    if (engaged) {
      this.disconnectSocketOnly();
      this.setState('killed', 'Kill Switch engaged — relay severed');
      this.emitLog('sys', 'kill_switch', 'Engaged Kill Switch; all relay traffic blocked');
    } else {
      this.setState('disconnected', 'Kill Switch disarmed — ready to connect');
      this.emitLog('sys', 'kill_switch', 'Kill Switch disarmed');
    }
  }

  /**
   * Handles incoming JSON-RPC 2.0 MCP messages (`tools/list` and `tools/call`).
   * Can also be invoked directly for local dry-run diagnostics.
   */
  public async handleIncomingMessage(rawJson: string): Promise<Record<string, unknown> | null> {
    if (this.killSwitchEngaged) {
      return null;
    }

    let msg: JsonRpcRequest;
    try {
      msg = JSON.parse(rawJson) as JsonRpcRequest;
    } catch {
      this.emitLog('in', 'parse_error', 'Ignored malformed JSON-RPC frame');
      return null;
    }

    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return null;
    }

    if (msg.method === 'tools/list') {
      const advertised = getAdvertisedCapabilities(
        this.callbacks.getTools(),
        this.callbacks.getCapabilitiesConfig()
      );
      const response = {
        jsonrpc: '2.0',
        id: msg.id ?? null,
        result: {
          tools: advertised.map((tool) => ({
            name: tool.id,
            title: tool.name,
            description: tool.description,
            category: tool.category,
            inputSchema: { type: 'object', properties: {} },
          })),
        },
      };
      this.sendJson(response);
      this.emitLog('out', 'tools/list', `Advertised ${advertised.length} enabled+available tool(s)`);
      return response;
    }

    if (msg.method === 'tools/call') {
      const toolName = typeof msg.params?.name === 'string' ? msg.params.name : '';
      const toolArgs =
        msg.params?.arguments && typeof msg.params.arguments === 'object'
          ? (msg.params.arguments as Record<string, unknown>)
          : {};

      this.emitLog('in', 'tools/call', `Requested ${toolName || '(unknown)'}`);

      const config = this.callbacks.getCapabilitiesConfig();
      const advertised = getAdvertisedCapabilities(this.callbacks.getTools(), config);
      const target = advertised.find((t) => t.id === toolName);

      if (!target) {
        const errResp = {
          jsonrpc: '2.0',
          id: msg.id ?? null,
          error: {
            code: -32602,
            message: `Tool "${toolName}" is not enabled or not available on this device.`,
          },
        };
        this.sendJson(errResp);
        this.emitLog('out', 'tools/call', `Blocked ${toolName} (disabled or unavailable)`);
        return errResp;
      }

      const needsConfirm = Boolean(config[target.id]?.confirmBeforeRun);
      if (needsConfirm) {
        const decision = await this.callbacks.onRequestConfirmation(target, toolArgs);
        if (this.killSwitchEngaged || decision === 'denied') {
          const denyResp = {
            jsonrpc: '2.0',
            id: msg.id ?? null,
            error: {
              code: -32001,
              message: `Owner denied remote execution of "${target.name}".`,
            },
          };
          this.sendJson(denyResp);
          this.emitLog('out', 'tools/call', `Denied ${target.id} by owner`);
          return denyResp;
        }
      }

      const result: ToolResult = await target.read();
      const okResp = {
        jsonrpc: '2.0',
        id: msg.id ?? null,
        result: {
          content: [{ type: 'text', text: result.summary }],
          structuredContent: result,
          isError: !result.ok,
        },
      };
      this.sendJson(okResp);
      this.emitLog('out', 'tools/call', `${target.id} → ${result.summary}`);
      return okResp;
    }

    return null;
  }
}
