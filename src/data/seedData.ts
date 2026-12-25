import type {
  AndroidPermissionState,
  AndroidToolMeta,
  ArtifactItem,
  ChatThread,
  InferenceSelection,
  McpServerConfig,
  ProjectConfig,
  ProviderConfig,
  UiThemeSettings,
  VendorId,
} from '../types';

export const OVA_CORRIDOR_IMAGE =
  '/src/assets/images/ova_corridor_backdrop_1798195306032.jpg';

export const VENDOR_MODELS: Record<
  VendorId,
  Array<{ id: string; label: string; badge: string; shortLabel: string }>
> = {
  google: [
    { id: 'gemini-helium', label: 'gemini-helium', badge: '1M · 185 tok/s', shortLabel: '4H' },
    { id: 'gemini-4-neon', label: 'gemini-4-neon', badge: '1M · 92 tok/s', shortLabel: '4N' },
  ],
  openai: [
    { id: 'o3-mini', label: 'o3-mini', badge: '200K · 88 tok/s', shortLabel: 'o3' },
    { id: 'gpt-4.1', label: 'gpt-4.1', badge: '128K · 96 tok/s', shortLabel: '4.1' },
  ],
  anthropic: [
    {
      id: 'claude-3-7-sonnet-20250219',
      label: 'claude-3-7-sonnet',
      badge: '200K · 78 tok/s',
      shortLabel: '3.7',
    },
    {
      id: 'claude-3-5-haiku-20241022',
      label: 'claude-3-5-haiku',
      badge: '200K · 145 tok/s',
      shortLabel: '3.5',
    },
  ],
  groq: [
    {
      id: 'llama-3.3-70b-versatile',
      label: 'llama-3.3-70b-versatile',
      badge: '128K · 290 tok/s',
      shortLabel: '70B',
    },
    {
      id: 'deepseek-r1-distill-70b',
      label: 'deepseek-r1-distill-70b',
      badge: '128K · 240 tok/s',
      shortLabel: 'R1',
    },
  ],
  custom: [
    {
      id: 'local-qwen-2.5-coder',
      label: 'local-qwen-2.5-coder',
      badge: '32K · 54 tok/s',
      shortLabel: 'Q2.5',
    },
    {
      id: 'vllm-mistral-small',
      label: 'vllm-mistral-small',
      badge: '64K · 68 tok/s',
      shortLabel: 'MS',
    },
  ],
};

export const INITIAL_PROJECTS: ProjectConfig[] = [
  {
    id: 'kernel-ops',
    name: 'Kernel Ops',
    shortTag: 'SP',
    icon: 'terminal',
    gradientLabel: 'Sapphire → Amethyst',
    threadCount: 14,
    systemPrompt: `You are Aether running inside the Kernel Ops container.
Prefer concise shell/Python diagnostics over prose.
Never modify /system partitions. Always verify wake-lock UIDs via dumpsys before suggesting AppOps overrides.`,
    defaultMcpIds: ['fs-bridge', 'home-lab-mesh'],
    pythonEnabled: true,
    androidToolIds: ['shizuku-adb', 'accessibility-auto', 'intents-links', 'local-fs', 'clipboard'],
  },
  {
    id: 'home-lab',
    name: 'Home Lab',
    shortTag: 'SP',
    icon: 'dns',
    gradientLabel: 'Cosmic Indigo → Violet',
    threadCount: 8,
    systemPrompt: `You are Aether managing the Home Lab Tailnet cluster.
Favor idempotent WireGuard, systemd, and Docker Compose diffs.
Flag any change that could drop active SSH or exit-node routing.`,
    defaultMcpIds: ['fs-bridge'],
    pythonEnabled: true,
    androidToolIds: ['notif-listener', 'local-fs'],
  },
];

export const INITIAL_THREADS: ChatThread[] = [
  {
    id: 't1',
    projectId: 'kernel-ops',
    title: 'Battery wakelock drain audit',
    group: 'Today',
    lastResponseAt: '01:06',
    subtitle: 'Today · 01:04 AM · 3 tool calls',
    messages: [
      {
        id: 'm1',
        role: 'user',
        timestamp: '01:04',
        content:
          'Pull the last 40 lines of `dumpsys batterystats`, find the top wakelock offender, and plot its drain rate in Python.',
      },
      {
        id: 'm2',
        role: 'assistant',
        timestamp: '01:04',
        tools: [
          {
            id: 'tool-android',
            label: 'Android Intent run',
            icon: 'android',
            accent: 'success',
            detail: 'adb shell dumpsys batterystats --charged | tail -n 40 → 2.4 KB captured',
          },
          {
            id: 'tool-mcp',
            label: 'MCP queried',
            icon: 'hub',
            accent: 'secondary',
            detail: 'mcp://fs-bridge/read_log → /sdcard/Work/logs/wake_history.csv',
          },
          {
            id: 'tool-python',
            label: 'Python executed',
            icon: 'terminal',
            accent: 'primary',
            detail: 'CPython 3.12.4 isolated worker · matplotlib + sqlite3 · 42 ms',
            defaultOpen: true,
          },
        ],
        terminal: {
          filename: 'analyze_wakelocks.py',
          statusText: 'exit 0 · 42ms',
          code: `import matplotlib.pyplot as plt
import sqlite3
rows = [("com.net.mesh.sync", 184.6, 312), ("AudioMix", 11.2, 18)]
top = sorted(rows, key=lambda r: r[1], reverse=True)[0]
print(f"*alarm*:{top[0]}: {top[1]:.1f} mAh ({top[2]}x)")`,
          stdout: '*alarm*:com.net.mesh.sync: 184.6 mAh (312x)',
        },
        content: `The top offender is **com.net.mesh.sync**, holding \`312\` partial wakelocks and consuming \`184.6 mAh\` over the last 6 hours.

- Peak wake spike occurred between \`22:15–23:40\` during background relay polling.
- Secondary drain from \`AudioMix\` was negligible (\`11.2 mAh\`).`,
      },
      {
        id: 'm3',
        role: 'user',
        timestamp: '01:05',
        content:
          'Throttle its background wakeups via Shizuku without killing the foreground VPN tile.',
      },
      {
        id: 'm4',
        role: 'assistant',
        timestamp: '01:06',
        content:
          'Ready to apply `appops set com.net.mesh.sync WAKE_LOCK ignore` while keeping `ACTIVATE_VPN` allowed. Confirm elevated Shizuku execution below.',
        confirmation: {
          id: 'conf-shizuku-1',
          toolId: 'shizuku-adb',
          command: 'adb shell cmd appops set com.net.mesh.sync WAKE_LOCK ignore',
          summary: 'Elevated Shizuku / ADB Shell permission requested',
          status: 'pending',
        },
      },
    ],
  },
  {
    id: 't2',
    projectId: 'kernel-ops',
    title: 'ADB wireless bridge script',
    group: 'Today',
    lastResponseAt: '00:18',
    subtitle: 'Yesterday · 11:20 PM · 5 tool calls',
    messages: [
      {
        id: 't2-m1',
        role: 'user',
        timestamp: '00:16',
        content:
          'Write a tiny shell snippet that reconnects wireless ADB over Tailscale and checks `getprop service.adb.tcp.port`.',
      },
      {
        id: 't2-m2',
        role: 'assistant',
        timestamp: '00:18',
        content: `Here is a safe reconnect script that checks your active Tailnet address before switching the bridge:

\`\`\`bash
PORT=$(adb shell getprop service.adb.tcp.port | tr -d '\\r')
if [ "$PORT" != "5555" ]; then
  adb tcpip 5555
fi
adb connect 100.64.0.12:5555
adb devices -l
\`\`\`

Run \`adb disconnect\` when you leave the local mesh if you want the port closed.`,
      },
    ],
  },
  {
    id: 't3',
    projectId: 'home-lab',
    title: 'Tailscale exit node latency',
    group: 'Yesterday',
    lastResponseAt: '22:45',
    subtitle: 'Yesterday · 22:45 · 2 tool calls',
    messages: [
      {
        id: 't3-m1',
        role: 'user',
        timestamp: '22:44',
        content:
          'Compare direct vs DERP relay latency for `node-frankfurt-02` and summarize what to tweak.',
      },
      {
        id: 't3-m2',
        role: 'assistant',
        timestamp: '22:45',
        content: `Direct UDP path is averaging \`14 ms\` with \`0.2%\` packet loss. The occasional spike to \`92 ms\` happens when NAT traversal falls back to the \`fra\` DERP relay.

- Pin UDP port \`41641\` on the router firewall to preserve direct hole-punching.
- Keep MTU at \`1280\` on \`wg0.conf\` to prevent IPv6 fragmentation.`,
      },
    ],
  },
  {
    id: 't4',
    projectId: 'home-lab',
    title: 'Parse Termux SQLite backups',
    group: 'Yesterday',
    lastResponseAt: '14:12',
    subtitle: 'Yesterday · 14:12 · 4 tool calls',
    messages: [
      {
        id: 't4-m1',
        role: 'user',
        timestamp: '14:10',
        content:
          'Show a quick Python check to inspect integrity and row counts across backed-up SQLite files.',
      },
      {
        id: 't4-m2',
        role: 'assistant',
        timestamp: '14:12',
        content: `Run this read-only audit against your Termux backup folder:

\`\`\`python
import sqlite3, pathlib
for db in pathlib.Path("./backups").glob("*.db"):
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    status = con.execute("PRAGMA quick_check").fetchone()[0]
    print(db.name, "→", status)
\`\`\`

Using \`mode=ro\` guarantees backups are never touched during verification.`,
      },
    ],
  },
  {
    id: 't5',
    projectId: 'kernel-ops',
    title: 'Shizuku intent deep-link map',
    group: 'Dec 23',
    lastResponseAt: '19:30',
    subtitle: 'Dec 23 · 09:42 PM · 2 tool calls',
    messages: [
      {
        id: 't5-m1',
        role: 'user',
        timestamp: '19:28',
        content: 'List the safest Android settings intents I can invoke directly without root.',
      },
      {
        id: 't5-m2',
        role: 'assistant',
        timestamp: '19:30',
        content: `These standard \`android.settings.*\` actions work reliably via Shizuku or direct intents:

- \`android.settings.BATTERY_SAVER_SETTINGS\`
- \`android.settings.VPN_SETTINGS\`
- \`android.settings.APPLICATION_DEVELOPMENT_SETTINGS\`
- \`android.settings.NOTIFICATION_LISTENER_SETTINGS\``,
      },
    ],
  },
];

export const INITIAL_MCP_SERVERS: McpServerConfig[] = [
  {
    id: 'fs-bridge',
    name: 'Local Filesystem',
    url: 'stdio://fs-bridge:9420',
    transport: 'stdio',
    enabled: true,
    lastStatus: 'connected',
    toolCount: 8,
  },
  {
    id: 'home-lab-mesh',
    name: 'Home Lab Mesh',
    url: 'wss://tailnet-node:8443/sse',
    transport: 'sse',
    enabled: true,
    lastStatus: 'reconnecting',
    toolCount: 12,
  },
  {
    id: 'github-repo',
    name: 'GitHub Repo Bridge',
    url: 'https://mcp.gh-local/v1',
    transport: 'http',
    enabled: false,
    lastStatus: 'disconnected',
    toolCount: 6,
  },
];

export const ANDROID_TOOL_CATALOG: AndroidToolMeta[] = [
  { id: 'shizuku-adb', name: 'Shizuku / ADB Shell', icon: 'adb', accent: 'primary' },
  { id: 'accessibility-auto', name: 'Accessibility Automation', icon: 'touch_app', accent: 'secondary' },
  { id: 'intents-links', name: 'Intents & Deep Links', icon: 'open_in_new', accent: 'primary' },
  { id: 'notif-listener', name: 'Notification Listener', icon: 'notifications_active', accent: 'outline' },
  { id: 'local-fs', name: 'Local File System', icon: 'folder', accent: 'success' },
  { id: 'clipboard', name: 'Clipboard', icon: 'content_paste', accent: 'secondary' },
];

export const INITIAL_ANDROID_PERMISSIONS: Record<string, AndroidPermissionState> = {
  'shizuku-adb': { enabled: true, confirmBeforeRun: true },
  'accessibility-auto': { enabled: true, confirmBeforeRun: true },
  'intents-links': { enabled: true, confirmBeforeRun: false },
  'notif-listener': { enabled: false, confirmBeforeRun: true },
  'local-fs': { enabled: true, confirmBeforeRun: false },
  clipboard: { enabled: true, confirmBeforeRun: false },
};

export const INITIAL_ARTIFACTS: ArtifactItem[] = [
  {
    id: 'art-1',
    type: 'image',
    filename: 'wakelock_chart.png',
    threadId: 't1',
    project: 'Kernel Ops',
    createdAt: '01:05',
    uri: 'aether://artifacts/wakelock_chart.png',
    subtitle: 'PNG · 1280 × 720',
    previewContent: `Wakelock Drain Breakdown (6h Window)
-----------------------------------
*alarm*:com.net.mesh.sync : 184.6 mAh (312x)
wlan_rx_wake              :  42.3 mAh  (94x)
AudioMix                  :  11.2 mAh  (18x)
PowerManagerService.Wake  :   6.8 mAh  (12x)
Other                     :   4.1 mAh   (9x)`,
    mimeType: 'text/plain',
  },
  {
    id: 'art-2',
    type: 'doc',
    filename: 'invoice_draft.pdf',
    threadId: 't2',
    project: 'Client Ops',
    createdAt: 'Yesterday',
    uri: 'aether://artifacts/invoice_draft.pdf',
    subtitle: 'PDF · 2 pages · fpdf2',
    previewContent: `Draft Invoice #2026-12-08
Project: Tailscale Infrastructure Audit
---------------------------------------
1. Relay latency profiling     $640.00
2. WireGuard MTU tuning        $320.00
3. Monitoring runbook          $240.00
---------------------------------------
Total Due:                   $1,200.00`,
    mimeType: 'text/plain',
  },
  {
    id: 'art-3',
    type: 'gif',
    filename: 'animated_banner.gif',
    threadId: 't3',
    project: 'Home Lab',
    createdAt: 'Dec 23',
    uri: 'aether://artifacts/animated_banner.gif',
    subtitle: 'GIF · 24 frames · Pillow',
    previewContent: `Animated Cosmic Banner Asset
Dimensions : 960 × 320 px
Palette    : #070812, #1E3A8A, #4C1D95, #A855F7
Loop Mode  : Infinite smooth pulse`,
    mimeType: 'text/plain',
  },
  {
    id: 'art-4',
    type: 'data',
    filename: 'export_summary.xlsx',
    threadId: 't1',
    project: 'Kernel Ops',
    createdAt: 'Dec 22',
    uri: 'aether://artifacts/export_summary.xlsx',
    subtitle: 'XLSX · 4 sheets · openpyxl',
    previewContent: `Sheet 1: battery_summary (42 rows)
Sheet 2: wakelock_counts (118 rows)
Sheet 3: thermal_zones (24 rows)
Sheet 4: cpu_freq_states (16 rows)`,
    mimeType: 'text/plain',
  },
  {
    id: 'art-5',
    type: 'script',
    filename: 'parse_logs.py',
    threadId: 't4',
    project: 'Kernel Ops',
    createdAt: 'Dec 20',
    uri: 'aether://artifacts/parse_logs.py',
    subtitle: 'Python 3.12 · sqlite3 + zipfile',
    previewContent: `import sqlite3, zipfile

def parse(raw):
  return [x for x in raw if x]

def summarize_wakes(rows):
  totals = {}
  for tag, mah in rows:
    totals[tag] = totals.get(tag, 0.0) + float(mah)
  return sorted(totals.items(), key=lambda kv: kv[1], reverse=True)`,
    mimeType: 'text/x-python',
  },
];

export const INITIAL_PROVIDERS: ProviderConfig[] = [
  {
    id: 'google',
    name: 'Google Gemini',
    defaultModel: 'gemini-helium',
    models: ['gemini-helium', 'gemini-4-neon'],
    status: 'ready',
    latencyMs: 118,
    serverEnvVar: 'GEMINI_API_KEY',
  },
  {
    id: 'openai',
    name: 'OpenAI Responses',
    defaultModel: 'o3-mini',
    models: ['o3-mini', 'gpt-4.1'],
    status: 'unconfigured',
    serverEnvVar: 'OPENAI_API_KEY',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    defaultModel: 'claude-3-7-sonnet-20250219',
    models: ['claude-3-7-sonnet-20250219', 'claude-3-5-haiku-20241022'],
    status: 'unconfigured',
    serverEnvVar: 'ANTHROPIC_API_KEY',
  },
  {
    id: 'groq',
    name: 'Groq',
    defaultModel: 'llama-3.3-70b-versatile',
    models: ['llama-3.3-70b-versatile', 'deepseek-r1-distill-70b'],
    status: 'unconfigured',
    serverEnvVar: 'GROQ_API_KEY',
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    defaultModel: 'local-qwen-2.5-coder',
    models: ['local-qwen-2.5-coder', 'vllm-mistral-small'],
    status: 'warning',
    endpoint: 'https://api.example.com/v1',
    serverEnvVar: 'CUSTOM_LLM_API_KEY',
  },
];

export const DEFAULT_UI_THEME: UiThemeSettings = {
  backdropId: 'obsidian-nebula',
  customBackdropUri: null,
  starfieldOpacity: 70,
  dimLevel: 65,
  textScale: 15,
  codeScale: 100,
  highContrast: false,
  reduceMotion: false,
};

export const DEFAULT_INFERENCE: InferenceSelection = {
  provider: 'google',
  model: 'gemini-helium',
  reasoningEffort: 'Auto',
};
