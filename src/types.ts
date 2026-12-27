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
  | 'assistant'
  | 'connectors'
  | 'tools'
  | 'memory'
  | 'android'
  | 'python'
  | 'appearance'
  | 'accessibility'
  | 'library'
  | 'scheduler';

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

export type ExecutionStepPhase =
  | 'system_check'
  | 'librarian_search'
  | 'tool_preflight'
  | 'tool_execute'
  | 'generate_response'
  | 'memory_write';

export type ExecutionStepStatus =
  | 'pending'
  | 'running'
  | 'done'
  | 'skipped'
  | 'blocked'
  | 'error';

export type DiagnosticActionId =
  | 'open_inbox_gmail'
  | 'open_sensors'
  | 'open_lockbox'
  | 'open_connectors';

export interface AgentExecutionStep {
  id: string;
  order: number;
  phase: ExecutionStepPhase;
  title: string;
  status: ExecutionStepStatus;
  summary: string;
  detail?: string;
  durationMs?: number;
  diagnosticAction?: {
    id: DiagnosticActionId;
    label: string;
  };
}

export type MemoryCategory = 'preference' | 'fact' | 'project' | 'workflow' | 'contact';

export interface VaultMemoryNote {
  id: string;
  projectId: string | null;
  title: string;
  text: string;
  category: MemoryCategory;
  tags: string[];
  author: 'user' | 'agent';
  pinned: boolean;
  enabled: boolean;
  confidence: number;
  accessCount: number;
  createdAt: number;
  updatedAt: number;
  lastAccessedAt: number;
  embedding?: number[];
  embeddingModel?: string;
}

export interface MemoryWriteReceipt {
  id: string;
  action: 'created' | 'merged';
  noteId: string;
  title: string;
  bodyPreview: string;
  category: MemoryCategory;
  previousSnapshot?: VaultMemoryNote | null;
  undone?: boolean;
}

export interface LastRetrievalTrace {
  projectId: string;
  text: string;
  ids: string[];
  keywords: string[];
  searchMode: 'hybrid' | 'local_bm25';
  matchedNotes: Array<{
    id: string;
    title: string;
    score: number;
    bm25Score: number;
    semanticScore?: number;
    matchedKeywords: string[];
  }>;
  preflightNotes: string[];
  timestamp: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  requestSnapshot?: string;
  timestamp: string;
  tools?: ToolChip[];
  terminal?: TerminalBlock;
  confirmation?: ConfirmationAction;
  executionSteps?: AgentExecutionStep[];
  memoryWrites?: MemoryWriteReceipt[];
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
  motherAgentId?: string;
  motherRevision?: number;
  motherBaseline?: string;
  motherExecution?: "standalone" | "mother_base" | "auto";
  motherTier?: "auto" | "local" | "cloud" | "reasoning" | "byok";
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
  managedByMother?: boolean;
  registryStatus?: string;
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
export type MemoryEntry = VaultMemoryNote;
export interface MemoryPreferences {
  enabled: boolean;
  includeGlobal: boolean;
  autoWrite: boolean;
  semanticEmbeddings: boolean;
  maxNotes: number;
}
