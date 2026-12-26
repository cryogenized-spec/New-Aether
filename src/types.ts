import type { ProviderId, ReasoningEffort, StreamErrorCode } from './services/providers/types';

export type ActiveSurface =
  | 'none'
  | 'left_history'
  | 'right_settings'
  | 'quick_inference'
  | 'quick_invoke_overlay';

export type MainView = 'home' | 'chat' | 'projects' | 'workspace';

export type FieldToolId = 'bubble_level' | 'ocr_reader' | 'qr_scanner';

export type SettingsTab =
  | 'lockbox'
  | 'connectors'
  | 'tools'
  | 'memory'
  | 'android'
  | 'python'
  | 'appearance'
  | 'library';

export type VendorId = ProviderId;
export type EffortLevel = ReasoningEffort;

export type BackdropPreset =
  | 'obsidian-nebula'
  | 'midnight-void'
  | 'ova-corridor'
  | 'deep-indigo'
  | 'custom';

export type ArtifactCategory = 'all' | 'image' | 'gif' | 'doc' | 'data' | 'script' | 'audio' | 'file';

export interface ToolChip {
  id: string;
  label: string;
  icon: 'android' | 'hub' | 'terminal' | 'gauge' | 'scan_text' | 'qr_code';
  accent: 'success' | 'secondary' | 'primary';
  detail: string;
  defaultOpen?: boolean;
  fieldToolId?: FieldToolId;
}

export interface TerminalBlock {
  filename: string;
  statusText: string;
  code: string;
  stdout: string;
}

export interface ConfirmationAction {
  id: string;
  toolId: string;
  command: string;
  summary: string;
  status: 'pending' | 'approved_once' | 'always_allowed' | 'denied';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  timestamp: string;
  tools?: ToolChip[];
  terminal?: TerminalBlock;
  confirmation?: ConfirmationAction;
  errorCode?: StreamErrorCode;
  isError?: boolean;
  latencyMs?: number;
}

export interface ChatThread {
  id: string;
  projectId: string;
  title: string;
  group: 'Today' | 'Yesterday' | 'Dec 23';
  lastResponseAt: string;
  subtitle: string;
  messages: ChatMessage[];
}

export interface ProjectConfig {
  id: string;
  name: string;
  shortTag: string;
  icon: string;
  gradientLabel: string;
  threadCount: number;
  systemPrompt: string;
  defaultMcpIds: string[];
  pythonEnabled: boolean;
  androidToolIds: string[];
  description?: string;
  inferenceOverride?: InferenceSelection;
  useMemory?: boolean;
}

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  transport: 'stdio' | 'sse' | 'http';
  enabled: boolean;
  lastStatus: 'connected' | 'reconnecting' | 'disconnected';
  toolCount: number;
}

export interface AndroidPermissionState {
  enabled: boolean;
  confirmBeforeRun: boolean;
}

export interface AndroidToolMeta {
  id: string;
  name: string;
  icon: string;
  accent: 'primary' | 'secondary' | 'outline' | 'success';
}

export interface ArtifactItem {
  id: string;
  type: Exclude<ArtifactCategory, 'all'>;
  filename: string;
  threadId: string;
  project: string;
  createdAt: string;
  uri: string;
  subtitle: string;
  previewContent: string;
  mimeType: string;
  blobStored?: boolean;
  size?: number;
}

export interface ProviderConfig {
  id: VendorId;
  name: string;
  defaultModel: string;
  models: string[];
  status: 'ready' | 'unconfigured' | 'warning';
  latencyMs?: number;
  endpoint?: string;
  serverEnvVar: string;
}

export interface UiThemeSettings {
  backdropId: BackdropPreset;
  customBackdropUri: string | null;
  starfieldOpacity: number;
  dimLevel: number;
  textScale: number;
  codeScale: number;
  highContrast: boolean;
  reduceMotion: boolean;
}

export interface InferenceSelection {
  provider: VendorId;
  model: string;
  reasoningEffort: EffortLevel;
}

export interface InlineBannerState {
  code: StreamErrorCode;
  message: string;
  provider?: VendorId;
}

export type WorkspacePage = 'project' | 'artifacts' | 'saved' | 'memory';
export interface SavedMessage { id: string; threadId: string; projectId: string; messageId: string; content: string; role: ChatMessage['role']; collection: string; createdAt: string }
export interface MemoryEntry { id: string; projectId: string | null; text: string; enabled: boolean }
export interface MemoryPreferences { enabled: boolean; includeGlobal: boolean }
