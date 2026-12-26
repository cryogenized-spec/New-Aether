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
    { id: 'gemini-helium', label: 'gemini-helium', badge: 'Availability unverified', shortLabel: '4H' },
    { id: 'gemini-4-neon', label: 'gemini-4-neon', badge: 'Availability unverified', shortLabel: '4N' },
  ],
  openai: [
    { id: 'o3-mini', label: 'o3-mini', badge: 'Availability unverified', shortLabel: 'o3' },
    { id: 'gpt-4.1', label: 'gpt-4.1', badge: 'Availability unverified', shortLabel: '4.1' },
  ],
  anthropic: [
    {
      id: 'claude-3-7-sonnet-20250219',
      label: 'claude-3-7-sonnet',
      badge: 'Availability unverified',
      shortLabel: '3.7',
    },
    {
      id: 'claude-3-5-haiku-20241022',
      label: 'claude-3-5-haiku',
      badge: 'Availability unverified',
      shortLabel: '3.5',
    },
  ],
  groq: [
    {
      id: 'llama-3.3-70b-versatile',
      label: 'llama-3.3-70b-versatile',
      badge: 'Availability unverified',
      shortLabel: '70B',
    },
    {
      id: 'deepseek-r1-distill-70b',
      label: 'deepseek-r1-distill-70b',
      badge: 'Availability unverified',
      shortLabel: 'R1',
    },
  ],
  nvidia: [
    { id: 'nvidia/nemotron-3.5-super-vl-120b-a12b', label: 'Nemotron 3.5 Super VL', badge: 'NIM · Vision / reasoning', shortLabel: 'Super VL' },
    { id: 'nvidia/nemotron-3.5-lightning-30b-a3b', label: 'Nemotron 3.5 Lightning', badge: 'NIM · Agentic', shortLabel: 'Lightning' },
    { id: 'nvidia/nemotron-3-super-120b-a12b', label: 'Nemotron 3 Super', badge: 'NIM · Reasoning', shortLabel: 'Super' },
    { id: 'nvidia/nemotron-3-nano-30b-a3b', label: 'Nemotron 3 Nano', badge: 'NIM · Text', shortLabel: 'Nano' },
    { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', label: 'Nemotron 3 Nano Omni', badge: 'NIM · Multimodal', shortLabel: 'Omni' },
  ],
  custom: [
    {
      id: 'local-qwen-2.5-coder',
      label: 'local-qwen-2.5-coder',
      badge: 'Availability unverified',
      shortLabel: 'Q2.5',
    },
    {
      id: 'vllm-mistral-small',
      label: 'vllm-mistral-small',
      badge: 'Availability unverified',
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
    id: 'google',
    name: 'Google Gemini',
    defaultModel: 'gemini-helium',
    models: ['gemini-helium', 'gemini-4-neon'],
    status: 'unconfigured',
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
    id: 'nvidia', name:'NVIDIA NIM', defaultModel:VENDOR_MODELS.nvidia[0].id, models:VENDOR_MODELS.nvidia.map(m => m.id), status:'unconfigured', serverEnvVar:'NVIDIA_API_KEY',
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
  provider: 'nvidia',
  model: VENDOR_MODELS.nvidia[0].id,
  reasoningEffort: 'Auto',
};
