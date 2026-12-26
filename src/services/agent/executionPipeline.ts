import type { DeviceCapabilityTool, CapabilitiesConfigMap } from '../device/capabilities';
import type { InboxThreadRecord } from '../inbox/inboxCache';
import { isNativeAndroidInboxAvailable } from '../inbox/androidInboxBridge';
import { getGmailAccessToken } from '../inbox/googleAuth';
import { VALID_MEMORY_CATEGORIES } from '../memory/memoryVault';
import type { AgentMemoryCandidate } from '../memory/memoryVault';
import type {
  AgentExecutionStep,
  DiagnosticActionId,
  MemoryCategory,
} from '../../types';

export type DetectedToolDomain =
  | 'gmail'
  | 'whatsapp'
  | 'device_sensor'
  | 'mcp_relay'
  | 'shizuku';

export interface InstructionAnalysis {
  requestedDomains: DetectedToolDomain[];
  requestedSensorHint: string | null;
  requiresExternalTool: boolean;
}

const DOMAIN_RULES: Array<{ domain: DetectedToolDomain; pattern: RegExp }> = [
  {
    domain: 'gmail',
    pattern:
      /\b(gmail|e-?mail|emails|inbox|unread mail|check my mail|send an email|draft an email|reply to email|mail from)\b/i,
  },
  {
    domain: 'whatsapp',
    pattern:
      /\b(whatsapp|wa message|android notifications?|unread notifications?|check notifications?|reply on whatsapp)\b/i,
  },
  {
    domain: 'shizuku',
    pattern: /\b(shizuku|adb shell|run adb|dumpsys|pm list packages)\b/i,
  },
  {
    domain: 'mcp_relay',
    pattern: /\b(mcp relay|remote mcp|desktop bridge|run mcp tool)\b/i,
  },
  {
    domain: 'device_sensor',
    pattern:
      /\b(battery level|battery status|my location|gps coordinates?|current location|compass heading|device tilt|bubble level|network status|wifi status|clipboard)\b/i,
  },
];

const SENSOR_HINTS: Array<{ id: string; pattern: RegExp }> = [
  { id: 'battery', pattern: /\b(battery)\b/i },
  { id: 'geolocation', pattern: /\b(location|gps|coordinates?)\b/i },
  { id: 'network', pattern: /\b(network|wifi|connection speed)\b/i },
  { id: 'compass', pattern: /\b(compass|heading|north)\b/i },
  { id: 'bubble_level', pattern: /\b(tilt|pitch|roll|bubble level)\b/i },
  { id: 'clipboard', pattern: /\b(clipboard)\b/i },
];

export function analyzeInstructionAndDomains(message: string): InstructionAnalysis {
  const requestedDomains: DetectedToolDomain[] = [];
  for (const rule of DOMAIN_RULES) {
    if (rule.pattern.test(message)) {
      requestedDomains.push(rule.domain);
    }
  }
  let requestedSensorHint: string | null = null;
  if (requestedDomains.includes('device_sensor')) {
    for (const hint of SENSOR_HINTS) {
      if (hint.pattern.test(message)) {
        requestedSensorHint = hint.id;
        break;
      }
    }
  }
  return {
    requestedDomains,
    requestedSensorHint,
    requiresExternalTool: requestedDomains.length > 0,
  };
}

export interface PreflightContext {
  analysis: InstructionAnalysis;
  gmailConnected: boolean;
  gmailUserEmail: string | null;
  gmailThreads: InboxThreadRecord[];
  cachedInboxThreads: InboxThreadRecord[];
  attachedInboxThread: InboxThreadRecord | null;
  capabilities: DeviceCapabilityTool[];
  capabilitiesConfig: CapabilitiesConfigMap;
  relayState: string;
  killSwitchEngaged: boolean;
}

export interface PreflightResult {
  status: 'done' | 'skipped' | 'blocked';
  summary: string;
  detail: string;
  blockedDiagnostics: string[];
  groundedToolData: string[];
  diagnosticAction?: { id: DiagnosticActionId; label: string };
}

/**
 * Deterministic Step 03 Fail-Fast Preflight Gate:
 * - Verifies live prerequisites BEFORE model generation so Aether never loops or fabricates data.
 * - Executes at most 1 bounded read-only local sensor check when available & enabled.
 * - Halts immediately with clear diagnostic guidance when auth/bridge/permission is missing.
 */
export async function runToolPreflight(ctx: PreflightContext): Promise<PreflightResult> {
  const { analysis } = ctx;
  if (!analysis.requiresExternalTool) {
    return {
      status: 'skipped',
      summary: 'No external tools needed',
      detail: 'Direct reasoning and Librarian recall only (0 tool rounds).',
      blockedDiagnostics: [],
      groundedToolData: [],
    };
  }

  const blockedDiagnostics: string[] = [];
  const groundedToolData: string[] = [];
  let diagnosticAction: { id: DiagnosticActionId; label: string } | undefined;

  for (const domain of analysis.requestedDomains) {
    if (domain === 'gmail') {
      const hasToken = Boolean(getGmailAccessToken());
      if (!ctx.gmailConnected || !hasToken) {
        blockedDiagnostics.push(
          'Gmail is not connected (Google OAuth sign-in is required). No live Gmail messages are accessible.'
        );
        diagnosticAction ??= {
          id: 'open_inbox_gmail',
          label: 'Open Inbox & Sign In',
        };
      } else {
        const recent = ctx.gmailThreads.slice(0, 6).map((t) => ({
          sender: t.sender,
          subject: t.title,
          snippet: t.snippet,
          unread: t.unread,
        }));
        groundedToolData.push(
          `[Gmail Preflight OK (${ctx.gmailUserEmail ?? 'connected'}) — Recent inbox metadata (${recent.length} threads)]\n${JSON.stringify(recent)}`
        );
      }
    } else if (domain === 'whatsapp') {
      const nativeReady = isNativeAndroidInboxAvailable();
      const cachedWa = ctx.cachedInboxThreads.filter(
        (t) => t.source === 'whatsapp' || t.source === 'android_notification'
      );
      if (!nativeReady && cachedWa.length === 0 && !ctx.attachedInboxThread) {
        blockedDiagnostics.push(
          'Automatic WhatsApp / Android notification listening is unavailable in browser PWA mode (native Android shell required), and no WhatsApp clips are cached yet. Use "+ Clip" in Universal Inbox or Android Share to pass a message.'
        );
        diagnosticAction ??= {
          id: 'open_inbox_gmail',
          label: 'Open Universal Inbox',
        };
      } else {
        const recentWa = cachedWa.slice(0, 5).map((t) => ({
          source: t.source,
          sender: t.sender,
          snippet: t.snippet,
          cachedMessages: t.messages.length,
        }));
        groundedToolData.push(
          `[Universal Inbox WhatsApp/Notification Cache (${nativeReady ? 'native bridge live' : 'PWA cached clips'})]\n${JSON.stringify(recentWa)}`
        );
      }
    } else if (domain === 'shizuku') {
      blockedDiagnostics.push(
        'Shizuku / ADB shell execution is native-only and unavailable in the browser PWA runtime. Do not fabricate shell output.'
      );
      diagnosticAction ??= {
        id: 'open_sensors',
        label: 'View Device Capabilities',
      };
    } else if (domain === 'mcp_relay') {
      if (ctx.killSwitchEngaged) {
        blockedDiagnostics.push(
          'Remote MCP Relay Kill Switch is engaged. Remote tool execution is intentionally halted.'
        );
        diagnosticAction ??= {
          id: 'open_connectors',
          label: 'Open MCP Connectors',
        };
      } else if (ctx.relayState !== 'connected') {
        blockedDiagnostics.push(
          `Remote MCP Relay is currently ${ctx.relayState}. Connect the relay before running remote MCP tools.`
        );
        diagnosticAction ??= {
          id: 'open_connectors',
          label: 'Open MCP Connectors',
        };
      } else {
        groundedToolData.push('[MCP Relay Preflight OK — Relay connected and ready]');
      }
    } else if (domain === 'device_sensor') {
      const hint = analysis.requestedSensorHint;
      const cap = hint
        ? ctx.capabilities.find((c) => c.id === hint)
        : ctx.capabilities.find((c) => c.status === 'available' && ctx.capabilitiesConfig[c.id]?.enabled);

      if (!cap) {
        blockedDiagnostics.push(
          `Requested device sensor (${hint ?? 'sensor'}) is not supported in this browser runtime.`
        );
        diagnosticAction ??= { id: 'open_sensors', label: 'Open Device Sensors' };
      } else if (cap.status === 'native_only' || cap.status === 'unavailable') {
        blockedDiagnostics.push(
          `${cap.name} is ${cap.status === 'native_only' ? 'native-only' : 'unavailable'} on this device.`
        );
        diagnosticAction ??= { id: 'open_sensors', label: 'Open Device Sensors' };
      } else if (!ctx.capabilitiesConfig[cap.id]?.enabled) {
        blockedDiagnostics.push(
          `${cap.name} is currently disabled in Device Sensors & APIs settings.`
        );
        diagnosticAction ??= { id: 'open_sensors', label: 'Enable in Sensors' };
      } else if (ctx.capabilitiesConfig[cap.id]?.confirmBeforeRun) {
        blockedDiagnostics.push(
          `${cap.name} requires explicit permission/confirmation before reading. Tap the sensor in Settings > Device Sensors to test it.`
        );
        diagnosticAction ??= { id: 'open_sensors', label: 'Open Device Sensors' };
      } else {
        // Single bounded read (max 1 attempt, 2.5s timeout — zero retry loops)
        try {
          const readResult = await Promise.race([
            cap.read(),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2500)),
          ]);
          if (readResult && readResult.ok) {
            groundedToolData.push(
              `[Live Device Sensor Read (${cap.name})]\n${readResult.summary}`
            );
          } else {
            blockedDiagnostics.push(
              `${cap.name} could not be read (${readResult?.summary ?? 'timed out or permission required'}).`
            );
            diagnosticAction ??= { id: 'open_sensors', label: 'Open Device Sensors' };
          }
        } catch {
          blockedDiagnostics.push(`${cap.name} read failed or permission was denied.`);
          diagnosticAction ??= { id: 'open_sensors', label: 'Open Device Sensors' };
        }
      }
    }
  }

  if (blockedDiagnostics.length > 0) {
    return {
      status: 'blocked',
      summary: blockedDiagnostics[0].slice(0, 76),
      detail: blockedDiagnostics.join('\n'),
      blockedDiagnostics,
      groundedToolData,
      diagnosticAction,
    };
  }

  return {
    status: 'done',
    summary: `Preflight passed (${analysis.requestedDomains.join(', ')})`,
    detail: groundedToolData.join('\n\n') || 'All requested capabilities are ready.',
    blockedDiagnostics: [],
    groundedToolData,
  };
}

export function buildExecutionPolicyDirective(options: {
  preflight: PreflightResult;
  autoWriteMemory: boolean;
  projectScopeId: string | null;
}): string {
  const lines: string[] = [
    '[Execution Guardrails & Anti-Reward-Hacking Policy]',
    '- Follow the exact verified context provided above. Never invent emails, messages, sensor readings, or tool outputs.',
    '- Never attempt out-of-scope workarounds or silent fallbacks when a requested integration is unavailable.',
  ];

  if (options.preflight.blockedDiagnostics.length > 0) {
    lines.push(
      '[DIAGNOSTIC-ONLY MODE — REQUESTED TOOL BLOCKED]',
      ...options.preflight.blockedDiagnostics.map((d) => `- Blocker: ${d}`),
      '- Respond concisely: state the exact blocker clearly, do NOT pretend to access the unavailable service, and give the user the direct next step to enable or sign in.'
    );
  }

  if (options.autoWriteMemory) {
    lines.push(
      '[Self-Learning Memory Vault Protocol]',
      '- Only if the user explicitly stated a durable, reusable fact, personal preference, recurring workflow, project decision, or contact note worth remembering in future conversations, append AT MOST 2 compact tags at the very end of your reply:',
      '  <aether_memory_write title="Short title" category="preference|fact|project|workflow|contact" tags="tag1,tag2" scope="project|global">One concise, self-contained sentence.</aether_memory_write>',
      '- NEVER emit a memory tag for greetings, transient questions, blocked tool errors, or information already present in Librarian Vault Recall.'
    );
  }

  return lines.join('\n');
}

const COMPLETE_MEMORY_TAG_RE =
  /<aether_memory_write\b([^>]*)>([\s\S]*?)<\/aether_memory_write>/gi;

/**
 * Strips completed and in-flight partial `<aether_memory_write ...>` blocks from
 * assistant prose so raw directives never flicker or leak into rendered Markdown.
 */
export function stripMemoryWriteTags(rawText: string): string {
  let cleaned = rawText.replace(COMPLETE_MEMORY_TAG_RE, '');
  // Hide partial trailing tag while streaming
  const partialIdx = cleaned.lastIndexOf('<aether_memory_write');
  if (partialIdx !== -1) {
    cleaned = cleaned.slice(0, partialIdx);
  }
  return cleaned.trimEnd();
}

function parseTagAttr(attrString: string, name: string): string {
  const re = new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = attrString.match(re);
  return (m?.[1] ?? m?.[2] ?? '').trim();
}

export function extractMemoryWriteDirectives(
  rawText: string,
  activeProjectId: string
): AgentMemoryCandidate[] {
  const candidates: AgentMemoryCandidate[] = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(COMPLETE_MEMORY_TAG_RE.source, 'gi');

  while ((match = re.exec(rawText)) !== null && candidates.length < 2) {
    const attrs = match[1] ?? '';
    const body = (match[2] ?? '').replace(/\s+/g, ' ').trim();
    if (!body) continue;

    const title = parseTagAttr(attrs, 'title');
    const rawCat = parseTagAttr(attrs, 'category').toLowerCase() as MemoryCategory;
    const category: MemoryCategory = VALID_MEMORY_CATEGORIES.includes(rawCat)
      ? rawCat
      : 'fact';
    const rawTags = parseTagAttr(attrs, 'tags');
    const tags = rawTags
      ? rawTags
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .filter(Boolean)
      : [];
    const scope = parseTagAttr(attrs, 'scope').toLowerCase();
    const projectId = scope === 'global' ? null : activeProjectId;

    candidates.push({
      title,
      body,
      category,
      tags,
      projectId,
    });
  }

  return candidates;
}

export function createInitialExecutionSteps(projectName: string): AgentExecutionStep[] {
  return [
    {
      id: 'step-1',
      order: 1,
      phase: 'system_check',
      title: 'System & prompt check',
      status: 'running',
      summary: `Loading ${projectName} instructions…`,
    },
    {
      id: 'step-2',
      order: 2,
      phase: 'librarian_search',
      title: 'Librarian memory search',
      status: 'pending',
      summary: 'Waiting for query keywords',
    },
    {
      id: 'step-3',
      order: 3,
      phase: 'tool_preflight',
      title: 'Tool preflight & scope check',
      status: 'pending',
      summary: 'Pending domain check',
    },
    {
      id: 'step-4',
      order: 4,
      phase: 'generate_response',
      title: 'Generate response',
      status: 'pending',
      summary: 'Waiting for context assembly',
    },
  ];
}
