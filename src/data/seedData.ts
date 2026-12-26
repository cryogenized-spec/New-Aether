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
  google: [],
  openai: [],
  anthropic: [],
  groq: [{ id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', badge: 'Benchmarked · Groq', shortLabel: 'OSS120' }],
  nvidia: [{ id: 'nvidia/nemotron-3.5-super-vl-120b-a12b', label: 'Nemotron 3.5 Super VL', badge: 'Benchmarked · NVIDIA NIM', shortLabel: 'Super VL' }],
  custom: [{ id: 'heretic', label: 'Heretic 4B (local)', badge: 'HP OMEN · on demand', shortLabel: '4B' }],
};

export const INITIAL_PROJECTS: ProjectConfig[] = [
  {
    id: 'kernel-ops',
    name: 'Kernel Ops',
    shortTag: 'SP',
    icon: 'terminal',
    gradientLabel: 'Sapphire → Amethyst',
    threadCount: 0,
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
    threadCount: 0,
    systemPrompt: `You are Aether managing the Home Lab Tailnet cluster.
Favor idempotent WireGuard, systemd, and Docker Compose diffs.
Flag any change that could drop active SSH or exit-node routing.`,
    defaultMcpIds: ['fs-bridge'],
    pythonEnabled: true,
    androidToolIds: ['notif-listener', 'local-fs'],
  },
];

export const INITIAL_THREADS: ChatThread[] = [
  { id: 't1', projectId: 'kernel-ops', title: 'New chat', group: 'Today', lastResponseAt: '', subtitle: '', messages: [] },
];

export const INITIAL_MCP_SERVERS: McpServerConfig[] = [
  {
    id: 'fs-bridge',
    name: 'Local Filesystem',
    url: 'stdio://fs-bridge:9420',
    transport: 'stdio',
    enabled: false,
    lastStatus: 'disconnected',
    toolCount: 0,
  },
  {
    id: 'home-lab-mesh',
    name: 'Home Lab Mesh',
    url: 'wss://tailnet-node:8443/sse',
    transport: 'sse',
    enabled: false,
    lastStatus: 'disconnected',
    toolCount: 0,
  },
  {
    id: 'github-repo',
    name: 'GitHub Repo Bridge',
    url: 'https://mcp.gh-local/v1',
    transport: 'http',
    enabled: false,
    lastStatus: 'disconnected',
    toolCount: 0,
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
  'shizuku-adb': { enabled: false, confirmBeforeRun: true },
  'accessibility-auto': { enabled: false, confirmBeforeRun: true },
  'intents-links': { enabled: false, confirmBeforeRun: false },
  'notif-listener': { enabled: false, confirmBeforeRun: true },
  'local-fs': { enabled: false, confirmBeforeRun: false },
  clipboard: { enabled: false, confirmBeforeRun: false },
};

export const INITIAL_ARTIFACTS: ArtifactItem[] = [];

export const INITIAL_PROVIDERS: ProviderConfig[] = [
  {
    id: 'groq',
    name: 'Groq',
    defaultModel: VENDOR_MODELS.groq[0].id,
    models: VENDOR_MODELS.groq.map(m => m.id),
    status: 'unconfigured',
    serverEnvVar: 'GROQ_API_KEY',
  },
  {
    id: 'nvidia', name:'NVIDIA NIM', defaultModel:VENDOR_MODELS.nvidia[0].id, models:VENDOR_MODELS.nvidia.map(m => m.id), status:'unconfigured', serverEnvVar:'NVIDIA_API_KEY',
  },
  {
    id: 'custom',
    name: 'Heretic · HP OMEN',
    defaultModel: 'heretic',
    models: ['heretic'],
    status: 'warning',
    endpoint: 'http://127.0.0.1:8080/v1',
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
  provider: 'nvidia',
  model: VENDOR_MODELS.nvidia[0].id,
  reasoningEffort: 'Auto',
};

export function normalizeInference(value: InferenceSelection): InferenceSelection {
  return VENDOR_MODELS[value?.provider]?.some(model => model.id === value.model) ? value : {...DEFAULT_INFERENCE};
}
