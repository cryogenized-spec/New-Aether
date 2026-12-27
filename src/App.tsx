import { diagnosticJson } from './services/diagnostics';
import {Icon} from "./components/Icon";
import MotherBaseCockpit, {request as motherRequest} from './screens/MotherBaseCockpit';
import {AgentRegistryPanel} from './components/AgentRegistryPanel';
import { apiFetch } from './services/apiFetch';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavigationDrawer } from './components/NavigationDrawer';
import { QuickInferenceSheet } from './components/QuickInferenceSheet';
import { QuickInvokeOverlay } from './components/QuickInvokeOverlay';
import { RightSettingsDrawer } from './components/RightSettingsDrawer';
import { SplashBoot } from './components/SplashBoot';
import { InboxThreadSheet } from './components/InboxThreadSheet';
import type { UniversalInboxProps } from './components/NotificationPanel';
import { FieldToolSheet } from './components/tools/FieldToolSheet';
import {
  DEFAULT_INFERENCE,
  DEFAULT_UI_THEME,
  INITIAL_ANDROID_PERMISSIONS,
  INITIAL_ARTIFACTS,
  INITIAL_MCP_SERVERS,
  INITIAL_PROJECTS,
  INITIAL_PROVIDERS,
  INITIAL_THREADS,
  OVA_CORRIDOR_IMAGE,
  VENDOR_MODELS,
  normalizeInference,
} from './data/seedData';
import { HomePlayground } from './screens/HomePlayground';
import { MainChat } from './screens/MainChat';
import { WorkspaceScreen } from './screens/WorkspaceScreen';
import { storeArtifactFile, removeArtifactFile } from './services/workspace';
import {
  bumpAccessedMemories,
  consolidateVaultMemories,
  loadVaultMemories,
  normalizeMemoryNote,
  normalizeMemoryPrefs,
  revertMemoryWriteReceipt,
  saveVaultMemories,
  upsertAgentMemoryNote,
} from './services/memory/memoryVault';
import { extractSearchKeywords, searchMemoryVault } from './services/memory/librarian';
import {
  analyzeInstructionAndDomains,
  buildExecutionPolicyDirective,
  createInitialExecutionSteps,
  extractMemoryWriteDirectives,
  runToolPreflight,
  stripMemoryWriteTags,
} from './services/agent/executionPipeline';
import { ProjectsScreen } from './screens/ProjectsScreen';
import {
  buildDefaultCapabilitiesMap,
  buildModelCapabilitiesContext,
  getAdvertisedCapabilities,
  probeDeviceCapabilities,
  type CapabilitiesConfigMap,
  type DeviceCapabilityTool,
} from './services/device/capabilities';
import {
  RemoteMcpRelayClient,
  type ConfirmationDecision,
  type RelayConfig,
  type RelayConnectionState,
  type RelayLogEntry,
} from './services/mcp/remoteRelay';
import {
  DEFAULT_TELEMETRY_SETTINGS,
  buildTelemetryChatContext,
  captureExplicitLocationSnapshot,
  exportTelemetryJson,
  generateTelemetryDigest,
  getAllTelemetryEvents,
  getNetworkSnapshot,
  recordTelemetryEvent,
  sampleBatterySnapshot,
  wipeTelemetryStore,
  type TelemetryDigest,
  type TelemetrySettings,
  type TelemetrySourceId,
} from './services/memory/telemetryStore';
import {
  consumeAndroidShareTarget,
  normalizeNativeNotification,
  sendNativeDirectReply,
  subscribeNativeAndroidNotifications,
} from './services/inbox/androidInboxBridge';
import {
  GmailAuthExpiredError,
  fetchFullGmailThread,
  listRecentGmailThreads,
  sendGmailReply,
} from './services/inbox/gmailClient';
import {
  clearGmailAccessToken,
  getGmailAccessToken,
  initGoogleInboxAuth,
  signInWithGoogleForGmail,
  signOutGoogleInbox,
} from './services/inbox/googleAuth';
import {
  appendMessageToCachedThread,
  buildInboxThreadChatContext,
  getInboxCacheStats,
  listCachedInboxThreads,
  removeCachedInboxThread,
  saveSelectedInboxThread,
  wipeInboxCache,
  type InboxSource,
  type InboxThreadRecord,
} from './services/inbox/inboxCache';
import { streamChatCompletion } from './services/providers/clientStream';
import { runPython } from './services/pythonBridge';
import { STORAGE_KEYS, readAetherKey, writeAetherKey } from './services/storage';
import type {
  ActiveSurface,
  AgentExecutionStep,
  DiagnosticActionId,
  LastRetrievalTrace,
  MemoryWriteReceipt,
  SavedMessage, MemoryEntry, MemoryPreferences, WorkspacePage,
  AndroidPermissionState,
  ArtifactItem,
  ChatMessage,
  ChatThread,
  FieldToolId,
  InferenceSelection,
  InlineBannerState,
  MainView,
  McpServerConfig,
  ProjectConfig,
  ProviderConfig,
  SettingsTab,
  UiThemeSettings,
  VendorId,
} from './types';

function formatTimeNow(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function readColdBootFlag(): boolean {
  try {
    return window.sessionStorage.getItem('aether.booted') !== '1';
  } catch {
    return true;
  }
}

const DEFAULT_RELAY_CONFIG: RelayConfig = {
  endpointUrl: 'https://aether-relay.workers.dev/mcp',
  killSwitchEngaged: false,
};

export default function App() {
  const mother = window.AetherNative as unknown as {motherPaired?:()=>boolean;motherLive?:()=>boolean;motherStreamStart?:()=>void;motherStreamStop?:()=>void};
  const nativeMother = typeof mother?.motherPaired === 'function';
  const [motherPanel,setMotherPanel]=useState<'closed'|'cockpit'|'agents'>(()=>new URLSearchParams(location.search).has('tab')?'cockpit':'closed');
  const [motherOnline,setMotherOnline]=useState(false);
  useEffect(()=>{
    if(!nativeMother)return;
    const resume=()=>{if(document.visibilityState==='visible' && mother.motherPaired?.())mother.motherStreamStart?.();else mother.motherStreamStop?.();};
    const tick=()=>setMotherOnline(!!mother.motherLive?.());
    resume(); const timer=setInterval(tick,1500);
    document.addEventListener('visibilitychange',resume);
    window.addEventListener('mother-resume',resume);
    return()=>{clearInterval(timer);mother.motherStreamStop?.();document.removeEventListener('visibilitychange',resume);window.removeEventListener('mother-resume',resume);};
  },[nativeMother]);

  // Cold-boot only splash (< 800 ms) — skip splash when invoked as Android Assist baby screen or direct shortcut
  const [nativeAssistMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('mode') === 'assist';
  });
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('mode') === 'assist' || sp.get('tool')) return false;
    }
    return readColdBootFlag();
  });

  // Main view + mutually exclusive three-edge gesture surface state machine
  const [mainView, setMainView] = useState<MainView>('chat');
  const [activeSurface, setActiveSurface] = useState<ActiveSurface>(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'assist') {
      return 'quick_invoke_overlay';
    }
    return 'none';
  });
  const [activeFieldTool, setActiveFieldTool] = useState<FieldToolId | null>(() => {
    if (typeof window !== 'undefined') {
      const tool = new URLSearchParams(window.location.search).get('tool');
      if (tool === 'bubble_level' || tool === 'ocr_reader' || tool === 'qr_scanner') {
        return tool;
      }
    }
    return null;
  });
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('lockbox');

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingMessageId, setStreamingMessageId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );
  const [bannerError, setBannerError] = useState<InlineBannerState | null>(null);

  // Persisted non-secret aether.* state
  const [rememberLastUsed, setRememberLastUsed] = useState<boolean>(() =>
    readAetherKey<boolean>(STORAGE_KEYS.INFERENCE_REMEMBER, true)
  );
  const [defaultInference, setDefaultInference] = useState<InferenceSelection>(() =>
    normalizeInference(readAetherKey<InferenceSelection>(STORAGE_KEYS.INFERENCE_DEFAULT, DEFAULT_INFERENCE))
  );
  const [activeInference, setActiveInference] = useState<InferenceSelection>(() => {
    const remember = readAetherKey<boolean>(STORAGE_KEYS.INFERENCE_REMEMBER, true);
    const savedDefault = readAetherKey<InferenceSelection>(
      STORAGE_KEYS.INFERENCE_DEFAULT,
      DEFAULT_INFERENCE
    );
    if (!remember) return normalizeInference(savedDefault);
    return normalizeInference(readAetherKey<InferenceSelection>(STORAGE_KEYS.INFERENCE_ACTIVE, savedDefault));
  });

  const [uiTheme, setUiTheme] = useState<UiThemeSettings>(() =>
    readAetherKey<UiThemeSettings>(STORAGE_KEYS.UI_THEME, DEFAULT_UI_THEME)
  );
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>(() =>
    readAetherKey<McpServerConfig[]>(STORAGE_KEYS.MCP_SERVERS, INITIAL_MCP_SERVERS).filter(s => !s.managedByMother && !['fs-bridge','home-lab-mesh','github-repo'].includes(s.id))
  );
  useEffect(() => {
    if (!nativeMother || !motherOnline) return;
    let cancelled = false;
    void motherRequest<{servers: {id:string;name:string;transport:string;enabled:number;last_status:string}[]}>('/api/mobile/mcp')
      .then(({servers}) => {
        if (cancelled) return;
        setMcpServers(prev => [...prev.filter(s => !s.managedByMother), ...servers.map((s): McpServerConfig => ({
          id: s.id, name: s.name, url: 'Managed on Mother Base', transport: 'http',
          enabled: !!s.enabled, lastStatus: s.enabled && s.last_status.startsWith('online:') ? 'connected' : 'disconnected',
          toolCount: Number(s.last_status.match(/^online:(\d+)_tools$/)?.[1] ?? 0), managedByMother: true, registryStatus: s.last_status,
        }))]);
      }).catch(() => { if (!cancelled) setMcpServers(prev => prev.filter(s => !s.managedByMother)); });
    return () => { cancelled = true; };
  }, [nativeMother, motherOnline, activeSurface, settingsTab]);
  const [androidPermissions, setAndroidPermissions] = useState<
    Record<string, AndroidPermissionState>
  >(() =>
    readAetherKey<Record<string, AndroidPermissionState>>(
      STORAGE_KEYS.ANDROID_PERMISSIONS,
      INITIAL_ANDROID_PERMISSIONS
    )
  );
  const [globalPrompt, setGlobalPrompt] = useState<string>(() =>
    readAetherKey(STORAGE_KEYS.GLOBAL_PROMPT, 'You are Aether, a helpful, practical personal assistant. Be accurate, professional, concise when appropriate, and transparent about uncertainty.')
  );
  useEffect(() => { writeAetherKey(STORAGE_KEYS.GLOBAL_PROMPT, globalPrompt); }, [globalPrompt]);
  const [projects, setProjects] = useState<ProjectConfig[]>(() =>
    readAetherKey<ProjectConfig[]>(STORAGE_KEYS.PROJECTS, INITIAL_PROJECTS).map(p => p.inferenceOverride ? {...p, inferenceOverride: normalizeInference(p.inferenceOverride)} : p)
  );
  const [threads, setThreads] = useState<ChatThread[]>(() =>
    readAetherKey<ChatThread[]>(STORAGE_KEYS.THREADS, INITIAL_THREADS)
  );
  const [artifacts, setArtifacts] = useState<ArtifactItem[]>(() =>
    readAetherKey<ArtifactItem[]>(STORAGE_KEYS.ARTIFACTS, INITIAL_ARTIFACTS)
  );

  const [saved,setSaved]=useState<SavedMessage[]>(()=>readAetherKey(STORAGE_KEYS.SAVED,[]));
  const [memories,setMemories]=useState<MemoryEntry[]>(()=>{
    const legacy = readAetherKey<Array<Partial<MemoryEntry>>>(STORAGE_KEYS.MEMORY, []);
    return legacy.filter((m) => Boolean(m?.text?.trim())).map((m) => normalizeMemoryNote(m));
  });
  const [memoryPrefs,setMemoryPrefs]=useState<MemoryPreferences>(()=>
    normalizeMemoryPrefs(readAetherKey<Partial<MemoryPreferences>>(STORAGE_KEYS.MEMORY_PREFS, {}))
  );
  const [workspacePage,setWorkspacePage]=useState<WorkspacePage>('project');
  const [workspaceReturn,setWorkspaceReturn]=useState<MainView>('chat');
  const [lastContext,setLastContext]=useState<LastRetrievalTrace|null>(null);
  const [draftInsert,setDraftInsert]=useState<string|null>(null);
  const memoriesRef = useRef<MemoryEntry[]>(memories);
  const memoryHydratedRef = useRef(false);

  useEffect(() => {
    memoriesRef.current = memories;
  }, [memories]);

  // Hydrate indexed local Memory Vault from IndexedDB (migrating legacy localStorage notes once)
  useEffect(() => {
    let active = true;
    const legacy = readAetherKey<Array<Partial<MemoryEntry>>>(STORAGE_KEYS.MEMORY, []);
    void loadVaultMemories(legacy).then((loaded) => {
      if (!active) return;
      memoryHydratedRef.current = true;
      setMemories(loaded);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(()=>writeAetherKey(STORAGE_KEYS.SAVED,saved),[saved]);
  useEffect(()=>{
    // Keep lightweight vector-free mirror in localStorage so cold boots stay instant
    const compactMirror = memories.map(({ embedding: _e, ...rest }) => rest);
    writeAetherKey(STORAGE_KEYS.MEMORY, compactMirror);
    if (memoryHydratedRef.current) {
      void saveVaultMemories(memories);
    }
  },[memories]);
  useEffect(()=>writeAetherKey(STORAGE_KEYS.MEMORY_PREFS,memoryPrefs),[memoryPrefs]);

  // Module 1: Auto-Detectable Device Capabilities Registry (`aether.capabilities`)
  const [capabilities, setCapabilities] = useState<DeviceCapabilityTool[]>([]);
  const [capabilitiesConfig, setCapabilitiesConfig] = useState<CapabilitiesConfigMap>(() =>
    readAetherKey<CapabilitiesConfigMap>(STORAGE_KEYS.CAPABILITIES, {})
  );
  const [rescanningCapabilities, setRescanningCapabilities] = useState(false);

  // Module 2: Remote MCP Relay Adapter (`aether.mcp.relay`, zero tokens persisted)
  const [relayConfig, setRelayConfig] = useState<RelayConfig>(() =>
    readAetherKey<RelayConfig>(STORAGE_KEYS.MCP_RELAY_CONFIG, DEFAULT_RELAY_CONFIG)
  );
  const [relayState, setRelayState] = useState<RelayConnectionState>(() =>
    readAetherKey<RelayConfig>(STORAGE_KEYS.MCP_RELAY_CONFIG, DEFAULT_RELAY_CONFIG)
      .killSwitchEngaged
      ? 'killed'
      : 'disconnected'
  );
  const [relayDetail, setRelayDetail] = useState<string>('');
  const [relayLogs, setRelayLogs] = useState<RelayLogEntry[]>([]);
  const [mcpRelayTokenReady, setMcpRelayTokenReady] = useState(false);

  // Module 3: Opt-In Local Telemetry & Pattern Memory (`aether.telemetry.settings`, ALL OFF by default)
  const [telemetrySettings, setTelemetrySettings] = useState<TelemetrySettings>(() => {
    const saved = readAetherKey<Partial<TelemetrySettings>>(
      STORAGE_KEYS.TELEMETRY_SETTINGS,
      DEFAULT_TELEMETRY_SETTINGS
    );
    return {
      paused: Boolean(saved.paused),
      retentionDays:
        saved.retentionDays === 7 || saved.retentionDays === 14 || saved.retentionDays === 30
          ? saved.retentionDays
          : 14,
      attachDigestToChat: Boolean(saved.attachDigestToChat),
      sources: {
        batteryCurves: Boolean(saved.sources?.batteryCurves),
        networkTransitions: Boolean(saved.sources?.networkTransitions),
        appActivity: Boolean(saved.sources?.appActivity),
        locationSnapshots: Boolean(saved.sources?.locationSnapshots),
      },
    };
  });
  const [telemetryDigest, setTelemetryDigest] = useState<TelemetryDigest>(() =>
    generateTelemetryDigest([], DEFAULT_TELEMETRY_SETTINGS)
  );

  // Module 4: Universal Inbox (Selective IndexedDB Cache + Real Gmail OAuth + Android WhatsApp Bridge)
  const [cachedInboxThreads, setCachedInboxThreads] = useState<InboxThreadRecord[]>([]);
  const [gmailThreads, setGmailThreads] = useState<InboxThreadRecord[]>([]);
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailUserEmail, setGmailUserEmail] = useState<string | null>(null);
  const [gmailLoading, setGmailLoading] = useState(false);
  const [gmailSigningIn, setGmailSigningIn] = useState(false);
  const [gmailError, setGmailError] = useState<string | null>(null);
  const [selectedInboxThread, setSelectedInboxThread] = useState<InboxThreadRecord | null>(null);
  const [attachedInboxThread, setAttachedInboxThread] = useState<InboxThreadRecord | null>(null);
  const [isPullingInboxContext, setIsPullingInboxContext] = useState(false);
  const [isSendingInboxReply, setIsSendingInboxReply] = useState(false);

  // Runtime session state (provider readiness synced from /api/health — zero secrets stored)
  const [providers, setProviders] = useState<ProviderConfig[]>(INITIAL_PROVIDERS);
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => threads[0]?.projectId ?? projects[0]?.id ?? INITIAL_PROJECTS[0].id
  );
  const [activeThreadId, setActiveThreadId] = useState<string>(
    () => threads[0]?.id ?? INITIAL_THREADS[0].id
  );

  // Consume an explicit Android Assistant expansion once, preserving the short conversation and draft.
  useEffect(() => {
    if (nativeAssistMode || new URLSearchParams(window.location.search).get('handoff') !== '1') return;
    const url = new URL(window.location.href);
    let draft = url.searchParams.get('prompt') ?? '';
    let handoff: {projectId?: string; turns?: Array<{role:'user'|'assistant';content:string}>; draft?: string; createdAt?: number} = {};
    try {
      const raw = window.localStorage.getItem('aether.assistHandoff');
      window.localStorage.removeItem('aether.assistHandoff');
      if (raw) { const value = JSON.parse(raw); if (Date.now() - value.createdAt < 120000 && value.createdAt <= Date.now()) handoff = value; }
    } catch { /* use draft passed by Android */ }
    if (typeof handoff.draft === 'string') draft = handoff.draft;
    const turns = Array.isArray(handoff.turns) ? handoff.turns.filter(t => (t.role === 'user' || t.role === 'assistant') && typeof t.content === 'string').slice(-12) : [];
    const projectId = projects.some(p => p.id === handoff.projectId) ? handoff.projectId! : projects[0].id;
    if (turns.length || draft) {
      const id = crypto.randomUUID(), now = formatTimeNow();
      const messages: ChatMessage[] = turns.map(t => ({id:crypto.randomUUID(),role:t.role,content:t.content,timestamp:now}));
      setThreads(prev => [{id, projectId, title:(turns[0]?.content || draft).slice(0,44), group:'Today', lastResponseAt:now, subtitle:'Android Assistant', messages}, ...prev]);
      setActiveProjectId(projectId); setActiveThreadId(id); setMainView('chat');
      if (draft) setDraftInsert(draft);
    }
    url.searchParams.delete('handoff'); url.searchParams.delete('prompt');
    window.history.replaceState({}, '', url);
  }, []);


  const shellRef = useRef<HTMLDivElement | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const swipeStartRef = useRef<{ relX: number; width: number; x: number; y: number } | null>(null);

  const capabilitiesRef = useRef<DeviceCapabilityTool[]>(capabilities);
  const capabilitiesConfigRef = useRef<CapabilitiesConfigMap>(capabilitiesConfig);
  const activeThreadIdRef = useRef<string>(activeThreadId);
  const pendingConfirmResolversRef = useRef<
    Map<string, (decision: ConfirmationDecision) => void>
  >(new Map());
  const relayClientRef = useRef<RemoteMcpRelayClient | null>(null);

  useEffect(() => {
    capabilitiesRef.current = capabilities;
  }, [capabilities]);

  useEffect(() => {
    capabilitiesConfigRef.current = capabilitiesConfig;
  }, [capabilitiesConfig]);

  useEffect(() => {
    activeThreadIdRef.current = activeThreadId;
  }, [activeThreadId]);

  // Mutually exclusive surface opener — opening one immediately closes any other
  const openSurface = useCallback((surface: ActiveSurface, tab?: SettingsTab) => {
    if (tab) {
      setSettingsTab(tab);
    }
    setActiveFieldTool(null);
    setSelectedInboxThread(null);
    setActiveSurface(surface);
  }, []);

  const closeSurface = useCallback(() => {
    setActiveSurface('none');
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const telemetrySettingsRef = useRef<TelemetrySettings>(telemetrySettings);
  useEffect(() => {
    telemetrySettingsRef.current = telemetrySettings;
  }, [telemetrySettings]);

  const refreshTelemetryDigest = useCallback(async (settingsOverride?: TelemetrySettings) => {
    const cfg = settingsOverride ?? telemetrySettingsRef.current;
    const events = await getAllTelemetryEvents(cfg.retentionDays);
    setTelemetryDigest(generateTelemetryDigest(events, cfg));
  }, []);

  const logAppActivity = useCallback(
    async (kind: string, payload: Record<string, string | number | boolean | null> = {}) => {
      const cfg = telemetrySettingsRef.current;
      const recorded = await recordTelemetryEvent(cfg, 'appActivity', kind, payload);
      if (recorded) {
        await refreshTelemetryDigest(cfg);
      }
    },
    [refreshTelemetryDigest]
  );

  const openFieldTool = useCallback(
    (toolId: FieldToolId) => {
      setActiveSurface('none');
      setSelectedInboxThread(null);
      setActiveFieldTool(toolId);
      void logAppActivity('tool_invoke', { tool: toolId });
    },
    [logAppActivity]
  );

  const closeFieldTool = useCallback(() => {
    setActiveFieldTool(null);
    if (nativeAssistMode) setActiveSurface('quick_invoke_overlay');
  }, [nativeAssistMode]);

  // Probe device sensors & APIs on mount and on manual Rescan
  const rescanCapabilities = useCallback(
    async (silent = false) => {
      setRescanningCapabilities(true);
      try {
        const probed = await probeDeviceCapabilities();
        setCapabilities(probed);
        setCapabilitiesConfig((prev) => buildDefaultCapabilitiesMap(probed, prev));
        if (!silent) {
          const avail = probed.filter((t) => t.status === 'available').length;
          showToast(`Rescanned · ${avail} available device capabilities`);
        }
      } finally {
        setRescanningCapabilities(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void rescanCapabilities(true);
  }, [rescanCapabilities]);

  // Initialize Remote MCP Relay client once
  useEffect(() => {
    if (nativeMother) return;
    const client = new RemoteMcpRelayClient({
      getTools: () => capabilitiesRef.current,
      getCapabilitiesConfig: () => capabilitiesConfigRef.current,
      onStateChange: (next, detail) => {
        setRelayState(next);
        if (detail !== undefined) setRelayDetail(detail);
      },
      onLog: (entry) => {
        setRelayLogs((prev) => [entry, ...prev].slice(0, 12));
      },
      onRequestConfirmation: (tool, args) => {
        return new Promise<ConfirmationDecision>((resolve) => {
          const msgId = `relay-conf-${Date.now()}`;
          const argStr = Object.keys(args).length > 0 ? ` ${JSON.stringify(args)}` : '';
          pendingConfirmResolversRef.current.set(msgId, resolve);

          const confMsg: ChatMessage = {
            id: msgId,
            role: 'assistant',
            timestamp: formatTimeNow(),
            content: `Remote MCP relay requested **${tool.name}**. Confirm device capability execution below.`,
            confirmation: {
              id: `conf-${msgId}`,
              toolId: tool.id,
              command: `mcp://remote-relay tools/call ${tool.id}${argStr}`,
              summary: `Remote MCP call: ${tool.name}`,
              status: 'pending',
            },
          };

          const targetId = activeThreadIdRef.current;
          setThreads((prev) =>
            prev.map((t) =>
              t.id === targetId
                ? {
                    ...t,
                    lastResponseAt: confMsg.timestamp,
                    messages: [...t.messages, confMsg],
                  }
                : t
            )
          );
          setMainView('chat');
          setActiveSurface('none');
          showToast(`Approve or deny remote call: ${tool.name}`);
        });
      },
    });

    if (relayConfig.killSwitchEngaged) {
      client.setKillSwitch(true);
    }

    relayClientRef.current = client;
    return () => {
      client.disconnect();
      pendingConfirmResolversRef.current.forEach((resolve) => resolve('denied'));
      pendingConfirmResolversRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist all non-secret aether.* keys
  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.INFERENCE_ACTIVE, activeInference);
  }, [activeInference]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.INFERENCE_DEFAULT, defaultInference);
  }, [defaultInference]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.INFERENCE_REMEMBER, rememberLastUsed);
  }, [rememberLastUsed]);

  useEffect(() => {
    const safeTheme: UiThemeSettings = {
      ...uiTheme,
      customBackdropUri:
        uiTheme.customBackdropUri && uiTheme.customBackdropUri.length < 1_500_000
          ? uiTheme.customBackdropUri
          : null,
    };
    writeAetherKey(STORAGE_KEYS.UI_THEME, safeTheme);
  }, [uiTheme]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.MCP_SERVERS, mcpServers.filter(s => !s.managedByMother));
  }, [mcpServers]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.ANDROID_PERMISSIONS, androidPermissions);
  }, [androidPermissions]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.CAPABILITIES, capabilitiesConfig);
  }, [capabilitiesConfig]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.MCP_RELAY_CONFIG, relayConfig);
  }, [relayConfig]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.TELEMETRY_SETTINGS, telemetrySettings);
    void refreshTelemetryDigest(telemetrySettings);
  }, [telemetrySettings, refreshTelemetryDigest]);

  // Opt-in Battery Curves collector (strictly inactive when paused or OFF)
  useEffect(() => {
    if (telemetrySettings.paused || !telemetrySettings.sources.batteryCurves) return;
    let active = true;
    const recordSample = async () => {
      const snap = await sampleBatterySnapshot();
      if (!active || !snap) return;
      const recorded = await recordTelemetryEvent(
        telemetrySettingsRef.current,
        'batteryCurves',
        'sample',
        { levelPct: snap.levelPct, charging: snap.charging }
      );
      if (recorded && active) {
        await refreshTelemetryDigest();
      }
    };
    void recordSample();
    const timer = window.setInterval(() => void recordSample(), 10 * 60 * 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [telemetrySettings.paused, telemetrySettings.sources.batteryCurves, refreshTelemetryDigest]);

  // Opt-in Network Transitions collector (strictly inactive when paused or OFF)
  useEffect(() => {
    if (telemetrySettings.paused || !telemetrySettings.sources.networkTransitions) return;
    const recordNet = async (kind: string) => {
      const snap = getNetworkSnapshot();
      const recorded = await recordTelemetryEvent(
        telemetrySettingsRef.current,
        'networkTransitions',
        kind,
        { online: snap.online, connectionType: snap.connectionType }
      );
      if (recorded) {
        await refreshTelemetryDigest();
      }
    };
    void recordNet('snapshot');
    const onOnline = () => void recordNet('online');
    const onOffline = () => void recordNet('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const conn = (navigator as Navigator & {
      connection?: EventTarget;
    }).connection;
    const onConnChange = () => void recordNet('connection_change');
    conn?.addEventListener?.('change', onConnChange);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      conn?.removeEventListener?.('change', onConnChange);
    };
  }, [telemetrySettings.paused, telemetrySettings.sources.networkTransitions, refreshTelemetryDigest]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.PROJECTS, projects);
  }, [projects]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.THREADS, threads);
  }, [threads]);

  useEffect(() => {
    writeAetherKey(STORAGE_KEYS.ARTIFACTS, artifacts);
  }, [artifacts]);

  // Apply live typography & accessibility variables
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--aether-chat-size', `${uiTheme.textScale}px`);
    root.style.setProperty('--aether-mono-scale', `${uiTheme.codeScale / 100}`);
    root.style.setProperty('--aether-starfield-opacity', `${uiTheme.starfieldOpacity / 100}`);
    root.style.setProperty('--aether-backdrop-dim', `${uiTheme.dimLevel / 100}`);
    root.style.setProperty(
      '--aether-backdrop-blur',
      `${Math.round((uiTheme.dimLevel / 100) * 18)}px`
    );
    root.classList.toggle('high-contrast-mode', uiTheme.highContrast);
    root.classList.toggle('reduce-motion-mode', uiTheme.reduceMotion);
  }, [uiTheme]);

  // Sync server-side provider & MCP Relay token readiness from /api/health
  useEffect(() => {
    let active = true;
    let refreshId = 0;
    const refresh = () => {
      const id = ++refreshId;
      if (window.AetherNative?.isNativeApk?.()) {
        setProviders(prev => prev.map(p => ['nvidia','groq'].includes(p.id) ? ({ ...p, status: window.AetherNative?.hasDeviceProviderKey?.(p.id) ? 'ready' : 'unconfigured' }) : p));
        return Promise.resolve();
      }
      return apiFetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: { providers?: Record<VendorId, boolean>; mcpRelay?: boolean } | null
        ) => {
          if (!active || id !== refreshId) return;
          if (!data) {
            setProviders(prev => prev.map(p => ({ ...p, status: window.AetherNative?.hasDeviceProviderKey?.(p.id) ? 'ready' : 'unconfigured', latencyMs: undefined })));
            setMcpRelayTokenReady(false);
            return;
          }
          if (data.providers) {
            const map = data.providers;
            setProviders((prev) =>
              prev.map((p) => ({
                ...p,
                status: (map[p.id] || window.AetherNative?.hasDeviceProviderKey?.(p.id)) ? 'ready' : p.id === 'custom' ? 'warning' : 'unconfigured',
              }))
            );
          }
          if (typeof data.mcpRelay === 'boolean') {
            setMcpRelayTokenReady(data.mcpRelay);
          }
        }
      )
      .catch(() => {
        if (active && id === refreshId) { setProviders(prev => prev.map(p => ({ ...p, status: window.AetherNative?.hasDeviceProviderKey?.(p.id) ? 'ready' : 'unconfigured', latencyMs: undefined }))); setMcpRelayTokenReady(false); }
      });
    };
    void refresh();
    window.addEventListener("aether-auth-changed", refresh);
    return () => {
      window.removeEventListener("aether-auth-changed", refresh);
      active = false;
    };
  }, []);

  // Online/offline browser listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      setBannerError((prev) => (prev?.code === 'offline' ? null : prev));
    };
    const handleOffline = () => {
      setIsOffline(true);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Escape closes any active surface, field tool, or inbox thread sheet
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveSurface('none');
        setActiveFieldTool(null);
        setSelectedInboxThread(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Load selective IndexedDB Universal Inbox cache + Android Share Target + Native NotificationListener
  const loadGmailList = useCallback(async (token: string, email: string | null) => {
    setGmailLoading(true);
    setGmailError(null);
    try {
      const rows = await listRecentGmailThreads(token, email, 10);
      setGmailThreads(rows);
    } catch (err) {
      if (err instanceof GmailAuthExpiredError) {
        clearGmailAccessToken();
        setGmailConnected(false);
        setGmailError(err.message);
      } else {
        setGmailError(err instanceof Error ? err.message : 'Failed to load Gmail threads.');
      }
    } finally {
      setGmailLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void listCachedInboxThreads().then((rows) => {
      if (active) setCachedInboxThreads(rows);
    });

    // Consume Android PWA Share Target (?shared_title=...&shared_text=...&shared_url=...)
    const shared = consumeAndroidShareTarget();
    if (shared) {
      const combinedBody = [shared.text, shared.url].filter(Boolean).join('\n');
      const now = Date.now();
      const threadId = `shared:${now}`;
      const sharedThread: InboxThreadRecord = {
        id: threadId,
        source: 'shared',
        externalId: String(now),
        title: shared.title || 'Shared from Android',
        sender: shared.title || 'Android Share',
        snippet: combinedBody.slice(0, 140),
        unread: true,
        cached: true,
        fullContextLoaded: true,
        updatedAt: now,
        messages: [
          {
            id: `share-${now}`,
            threadId,
            sender: shared.title || 'Android Share',
            direction: 'incoming',
            body: combinedBody || shared.title,
            ts: now,
          },
        ],
      };
      void saveSelectedInboxThread(sharedThread).then((next) => {
        if (!active) return;
        setCachedInboxThreads(next);
        setSelectedInboxThread(sharedThread);
        showToast('Captured Android share into Universal Inbox');
      });
    }

    // Subscribe to native Android APK NotificationListenerService pushes
    const unsubNative = subscribeNativeAndroidNotifications((ev) => {
      const { thread, message } = normalizeNativeNotification(ev);
      setCachedInboxThreads((prev) => {
        const existing = prev.find((t) => t.id === thread.id);
        const target = existing
          ? {
              ...existing,
              notificationKey: thread.notificationKey ?? existing.notificationKey,
              canDirectReply: thread.canDirectReply || existing.canDirectReply,
            }
          : thread;
        void appendMessageToCachedThread(target, message).then((updated) => {
          if (active) setCachedInboxThreads(updated);
        });
        return prev;
      });
      showToast(`Captured ${thread.source === 'whatsapp' ? 'WhatsApp' : 'Android'} notification from ${thread.sender}`);
    });

    // Initialize Firebase Google Auth for Gmail (in-memory token only)
    const unsubAuth = initGoogleInboxAuth(
      (signedInUser, accessToken) => {
        if (!active) return;
        setGmailConnected(true);
        setGmailUserEmail(signedInUser.email);
        void loadGmailList(accessToken, signedInUser.email);
      },
      () => {
        if (!active) return;
        setGmailConnected(false);
        setGmailUserEmail(null);
        setGmailThreads([]);
      }
    );

    return () => {
      active = false;
      unsubNative();
      unsubAuth();
    };
  }, [loadGmailList, showToast]);

  // Auto-dismiss toast
  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 2600);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  // Abort active stream on unmount
  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
    };
  }, []);

  const handleFinishSplash = useCallback(() => {
    try {
      window.sessionStorage.setItem('aether.booted', '1');
    } catch {
      // ignore
    }
    setShowSplash(false);
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId]
  );

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? threads[0],
    [threads, activeThreadId]
  );

  const conversationInference=activeProject.inferenceOverride??activeInference;
  const modelShortLabel = useMemo(() => {
    const list = VENDOR_MODELS[conversationInference.provider];
    return list.find((m) => m.id === conversationInference.model)?.shortLabel ?? conversationInference.model.split('/').pop() ?? 'Model';
  }, [conversationInference]);

  const mcpLiveCount = useMemo(
    () => (relayState === 'connected' ? 1 : 0) + (motherOnline ? mcpServers.filter(s=>s.managedByMother && s.enabled && s.lastStatus==='connected').length : 0),
    [mcpServers, relayState, motherOnline]
  );

  const shizukuArmed = useMemo(
    () => Boolean(androidPermissions['shizuku-adb']?.enabled),
    [androidPermissions]
  );

  const handleStopStreaming = useCallback(() => {
    if (streamAbortRef.current) {
      streamAbortRef.current.abort();
      streamAbortRef.current = null;
      setIsStreaming(false);
      setStreamingMessageId(null);
      showToast('Stream stopped');
    }
  }, [showToast]);

  const sendMessageToThread = useCallback(
    async (
      threadId: string,
      text: string,
      attachments: string[] = [],
      inboxContextOverride?: InboxThreadRecord | null
    ) => {
      const trimmed = text.trim();
      if (!trimmed && attachments.length === 0) return;

      const attachmentNote =
        attachments.length > 0 ? `\n\n[Local attachments (filenames only, original bytes not sent): ${attachments.join(', ')}]` : '';
      const fullUserContent = `${trimmed}${attachmentNote}`.trim();
      const nowTime = formatTimeNow();

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        timestamp: nowTime,
        content: fullUserContent,
      };

      const targetThread = threads.find((t) => t.id === threadId);
      const projectForRequest=projects.find(p=>p.id===targetThread?.projectId)??activeProject;
      const inferenceForRequest=projectForRequest.inferenceOverride??activeInference;
      // A failed request must not masquerade as an unanswered earlier instruction.
      const previous = targetThread?.messages ?? [];
      const historyPayload = previous.filter((m, i) => !m.isError &&
        !(m.role === 'user' && previous[i + 1]?.isError))
        .map((m) => ({ role: m.role, content: m.content }));

      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                title: t.messages.length === 0 ? fullUserContent.slice(0, 44) : t.title,
                lastResponseAt: nowTime,
                messages: [...t.messages, userMsg],
              }
            : t
        )
      );

      // Direct Field Tool slash commands (/level, /ocr, /qr) insert a callable chat tool chip & open the tool
      const lowerCmd = trimmed.toLowerCase();
      if (lowerCmd === '/level' || lowerCmd === '/ocr' || lowerCmd === '/qr') {
        const toolMeta: Record<
          '/level' | '/ocr' | '/qr',
          { id: FieldToolId; label: string; icon: 'gauge' | 'scan_text' | 'qr_code'; detail: string }
        > = {
          '/level': {
            id: 'bubble_level',
            label: '2D Surface Bubble Level',
            icon: 'gauge',
            detail: 'Tap to open the 2D circular bullseye level with Zero/Calibrate and Hold.',
          },
          '/ocr': {
            id: 'ocr_reader',
            label: 'OCR Reader',
            icon: 'scan_text',
            detail: 'Tap to capture or upload an image for on-demand local Tesseract OCR.',
          },
          '/qr': {
            id: 'qr_scanner',
            label: 'QR & Barcode Scanner',
            icon: 'qr_code',
            detail: 'Tap to scan QR codes and barcodes via BarcodeDetector or jsQR.',
          },
        };
        const chosen = toolMeta[lowerCmd];
        const replyTime = formatTimeNow();
        const toolMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          timestamp: replyTime,
          tools: [
            {
              id: `field-${chosen.id}-${Date.now()}`,
              label: chosen.label,
              icon: chosen.icon,
              accent: 'primary',
              detail: chosen.detail,
              fieldToolId: chosen.id,
            },
          ],
          content: `Opened **${chosen.label}**. Tap the chip above anytime to reopen it.`,
        };
        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? { ...t, lastResponseAt: replyTime, messages: [...t.messages, toolMsg] }
              : t
          )
        );
        openFieldTool(chosen.id);
        return;
      }

      let routeToMother = nativeMother && !!projectForRequest.motherAgentId && projectForRequest.motherExecution === 'mother_base';
      if (nativeMother && projectForRequest.motherAgentId && projectForRequest.motherExecution === 'auto' && mother.motherLive?.()) {
        try { await motherRequest('/api/mobile/sync'); routeToMother = true; }
        catch { routeToMother = false; }
      }
      if (routeToMother) {
        setIsStreaming(true);
        const id = 'a-'+Date.now();
        try {
          const out = await motherRequest<{assistant_message:{content:string}}>('/api/chat',{message:fullUserContent,session_id:threadId,agent_id:projectForRequest.motherAgentId,preferred_tier:projectForRequest.motherTier??'auto',use_tools:true});
          setThreads(prev=>prev.map(t=>t.id===threadId?{...t,messages:[...t.messages,{id,role:'assistant',content:out.assistant_message.content,timestamp:formatTimeNow()}]}:t));
        } catch(e) {
          setThreads(prev=>prev.map(t=>t.id===threadId?{...t,messages:[...t.messages,{id,role:'assistant',content:'Mother Base request failed. Check Activity before retrying: '+String(e),timestamp:formatTimeNow(),isError:true}]}:t));
        } finally {setIsStreaming(false);}
        return;
      }

      // Direct local Python sandbox execution for `/py ...` commands
      if (trimmed.startsWith('/py ')) {
        void logAppActivity('tool_invoke', { tool: 'python_sandbox' });
        const snippet = trimmed.slice(4).trim();
        const pyResult = await runPython(snippet);
        const replyTime = formatTimeNow();
        const pyMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          timestamp: replyTime,
          latencyMs: pyResult.durationMs,
          tools: [
            {
              id: 'tool-python',
              label: pyResult.exitCode === 0 ? 'Python executed' : 'Python unavailable',
              icon: 'terminal',
              accent: 'primary',
              detail: `Desktop sandbox · ${pyResult.durationMs} ms`,
              defaultOpen: true,
            },
          ],
          terminal: {
            filename: 'inline_snippet.py',
            statusText: `exit ${pyResult.exitCode} · ${pyResult.durationMs}ms`,
            code: snippet,
            stdout: [pyResult.stdout, pyResult.stderr].filter(Boolean).join('\n'),
          },
          content: pyResult.generatedArtifact
            ? `Executed in isolated Python 3.12 sandbox and saved **${pyResult.generatedArtifact.filename}** to Artifacts Library.`
            : pyResult.exitCode === 0 ? 'Python execution completed.' : 'Python execution failed. See the output for details.',
        };

        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? { ...t, lastResponseAt: replyTime, messages: [...t.messages, pyMsg] }
              : t
          )
        );

        if (pyResult.generatedArtifact) {
          setArtifacts((prev) => [
            {
              id: `art-${Date.now()}`,
              type: pyResult.generatedArtifact!.type,
              filename: pyResult.generatedArtifact!.filename,
              threadId,
              project: projectForRequest.name,
              createdAt: replyTime,
              uri: `aether://artifacts/${pyResult.generatedArtifact!.filename}`,
              subtitle: pyResult.generatedArtifact!.summary,
              previewContent: `${snippet}\n\n# stdout\n${pyResult.stdout}`,
              mimeType: 'text/plain',
            },
            ...prev,
          ]);
        }
        return;
      }

      // Abort any previous in-flight stream
      streamAbortRef.current?.abort();
      const controller = new AbortController();
      streamAbortRef.current = controller;
      setBannerError(null);
      setIsStreaming(true);

      const assistantId = `a-${Date.now()}`;
      setStreamingMessageId(assistantId);
      const startTime = formatTimeNow();
      let liveSteps: AgentExecutionStep[] = createInitialExecutionSteps(projectForRequest.name);

      const syncAssistantPatch = (patch: Partial<ChatMessage>) => {
        setThreads((prev) =>
          prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  messages: t.messages.map((m) =>
                    m.id === assistantId ? { ...m, ...patch } : m
                  ),
                }
              : t
          )
        );
      };

      const updateStep = (stepId: string, patch: Partial<AgentExecutionStep>) => {
        liveSteps = liveSteps.map((s) => (s.id === stepId ? { ...s, ...patch } : s));
        syncAssistantPatch({ executionSteps: liveSteps });
      };

      setThreads((prev) =>
        prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                messages: [
                  ...t.messages,
                  {
                    id: assistantId,
                    role: 'assistant',
                    timestamp: startTime,
                    content: '',
                    executionSteps: liveSteps,
                  },
                ],
              }
            : t
        )
      );

      // STEP 01: System Prompt & Instruction Analysis
      const step1Start = performance.now();
      const extractedKeywords = extractSearchKeywords(trimmed);
      const instructionAnalysis = analyzeInstructionAndDomains(trimmed);
      updateStep('step-1', {
        status: 'done',
        durationMs: Math.max(1, Math.round(performance.now() - step1Start)),
        summary: instructionAnalysis.requiresExternalTool
          ? `${projectForRequest.name} · domains: ${instructionAnalysis.requestedDomains.join(', ')}`
          : `${projectForRequest.name} · ${extractedKeywords.length} search keywords`,
        detail: [
          `Project: ${projectForRequest.name}`,
          `Keywords: ${extractedKeywords.length > 0 ? extractedKeywords.join(', ') : '(none)'}`,
          `Requested tool domains: ${
            instructionAnalysis.requestedDomains.length > 0
              ? instructionAnalysis.requestedDomains.join(', ')
              : 'none'
          }`,
        ].join('\n'),
      });

      // STEP 02: Deterministic Hybrid Librarian Memory Search
      updateStep('step-2', {
        status: 'running',
        summary: memoryPrefs.enabled
          ? 'Searching local vault & session context…'
          : 'Memory retrieval paused in Vault settings',
      });
      const librarianRes = await searchMemoryVault({
        entries: memoriesRef.current,
        prefs: memoryPrefs,
        projectId: projectForRequest.id,
        query: trimmed,
        projectEnabled: projectForRequest.useMemory !== false,
        threadMessages: targetThread?.messages ?? [],
        allowSemanticApi: memoryPrefs.semanticEmbeddings && !isOffline,
        signal: controller.signal,
      });

      // Merge any lazily computed embeddings + bump access counts for recalled notes
      if (librarianRes.backfilledNotes.length > 0 || librarianRes.matches.length > 0) {
        const backfilledMap = new Map(librarianRes.backfilledNotes.map((n) => [n.id, n]));
        const accessedIds = librarianRes.matches.map((m) => m.note.id);
        setMemories((prev) => {
          const withVectors = prev.map((n) => backfilledMap.get(n.id) ?? n);
          return bumpAccessedMemories(withVectors, accessedIds);
        });
      }

      const modeLabel = librarianRes.searchMode === 'hybrid' ? 'Hybrid' : 'Local BM25';
      updateStep('step-2', {
        status: !memoryPrefs.enabled || projectForRequest.useMemory === false ? 'skipped' : 'done',
        durationMs: librarianRes.durationMs,
        summary:
          !memoryPrefs.enabled || projectForRequest.useMemory === false
            ? 'Memory retrieval disabled'
            : librarianRes.matches.length > 0
            ? `${librarianRes.matches.length} ${
                librarianRes.matches.length === 1 ? 'memory' : 'memories'
              } recalled (${modeLabel})${
                librarianRes.sessionSnippets.length > 0
                  ? ` + ${librarianRes.sessionSnippets.length} earlier turn`
                  : ''
              }`
            : `No vault matches (${modeLabel})`,
        detail: [
          `Engine: ${modeLabel}`,
          `Keywords: ${librarianRes.keywords.join(' · ') || '(none)'}`,
          ...librarianRes.matches.map(
            (m) =>
              `- ${m.note.title} [score ${m.score.toFixed(2)}, bm25 ${m.bm25Score.toFixed(2)}${
                m.semanticScore !== undefined ? `, sem ${m.semanticScore.toFixed(2)}` : ''
              }]`
          ),
          ...librarianRes.sessionSnippets.map(
            (s) => `- Session (${s.timestamp}): ${s.excerpt.slice(0, 90)}…`
          ),
        ].join('\n'),
      });

      // STEP 03: Deterministic Tool Preflight & Fail-Fast Scope Gate
      updateStep('step-3', {
        status: 'running',
        summary: instructionAnalysis.requiresExternalTool
          ? `Checking ${instructionAnalysis.requestedDomains.join(', ')} readiness…`
          : 'Verifying tool scope…',
      });
      const step3Start = performance.now();
      const preflight = await runToolPreflight({
        analysis: instructionAnalysis,
        gmailConnected,
        gmailUserEmail,
        gmailThreads,
        cachedInboxThreads,
        attachedInboxThread:
          inboxContextOverride !== undefined ? inboxContextOverride : attachedInboxThread,
        capabilities,
        capabilitiesConfig,
        relayState,
        killSwitchEngaged: relayConfig.killSwitchEngaged,
      });
      updateStep('step-3', {
        status: preflight.status,
        durationMs: Math.max(1, Math.round(performance.now() - step3Start)),
        summary: preflight.summary,
        detail: preflight.detail,
        diagnosticAction: preflight.diagnosticAction,
      });

      // STEP 04: Assemble Bounded Prompt & Stream Model Response
      const step4Start = performance.now();
      updateStep('step-4', {
        status: 'running',
        summary:
          preflight.status === 'blocked'
            ? 'Generating fail-fast diagnostic response…'
            : `Streaming from ${inferenceForRequest.model}…`,
      });

      // Strictly advertise ONLY enabled + available device capabilities to the model
      const capabilityContext = buildModelCapabilitiesContext(capabilities, capabilitiesConfig);
      // Optionally attach ONLY the compact <300-token pattern digest when user opted-in
      const digestContext = buildTelemetryChatContext(telemetryDigest, telemetrySettings);
      // Attach selected Universal Inbox thread context when the user explicitly selected one for chat
      const effectiveInboxThread =
        inboxContextOverride !== undefined ? inboxContextOverride : attachedInboxThread;
      const inboxContext = buildInboxThreadChatContext(effectiveInboxThread);
      const executionPolicy = buildExecutionPolicyDirective({
        preflight,
        autoWriteMemory: memoryPrefs.enabled && projectForRequest.useMemory !== false && memoryPrefs.autoWrite && preflight.status !== 'blocked',
        projectScopeId: projectForRequest.id,
      });

      const effectiveSystemPrompt = [
        globalPrompt,
        projectForRequest.systemPrompt,
        librarianRes.contextBlock,
        ...preflight.groundedToolData,
        inboxContext,
        capabilityContext,
        digestContext,
        executionPolicy,
      ]
        .filter(Boolean)
        .join('\n\n');

      setLastContext({
        projectId: projectForRequest.id,
        text: effectiveSystemPrompt,
        ids: librarianRes.matches.map((m) => m.note.id),
        keywords: librarianRes.keywords,
        searchMode: librarianRes.searchMode,
        matchedNotes: librarianRes.matches.map((m) => ({
          id: m.note.id,
          title: m.note.title,
          score: m.score,
          bm25Score: m.bm25Score,
          semanticScore: m.semanticScore,
          matchedKeywords: m.matchedKeywords,
        })),
        preflightNotes: preflight.blockedDiagnostics.length
          ? preflight.blockedDiagnostics
          : [preflight.summary],
        timestamp: formatTimeNow(),
      });

      const customEndpoint = providers.find((p) => p.id === 'custom')?.endpoint;
      let accText = '';
      let accReasoning = '';
      let finishedLatency: number | undefined;
      let streamCompletedCleanly = false;

      const snapshot = diagnosticJson({
        provider: inferenceForRequest.provider, model: inferenceForRequest.model, message: fullUserContent,
        systemInstruction: effectiveSystemPrompt, history: historyPayload, reasoningEffort: inferenceForRequest.reasoningEffort,
        note: 'App-level request; provider transport may transform it. Credentials excluded.'
      });
      syncAssistantPatch({ requestSnapshot: snapshot.length > 64000 ? snapshot.slice(0,64000) + '\n[request snapshot truncated]' : snapshot });
      try {
        for await (const event of streamChatCompletion(
          {
            provider: inferenceForRequest.provider,
            model: inferenceForRequest.model,
            message: fullUserContent,
            systemInstruction: effectiveSystemPrompt,
            history: historyPayload,
            reasoningEffort: inferenceForRequest.reasoningEffort,
            customBaseUrl: inferenceForRequest.provider === 'custom' ? customEndpoint : undefined,
          },
          controller.signal
        )) {
          if (event.type === 'text') {
            accText += event.text;
            const visibleText = stripMemoryWriteTags(accText);
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      lastResponseAt: formatTimeNow(),
                      messages: t.messages.map((m) =>
                        m.id === assistantId ? { ...m, content: visibleText } : m
                      ),
                    }
                  : t
              )
            );
          } else if (event.type === 'reasoning') {
            accReasoning += event.text;
            syncAssistantPatch({ reasoning: accReasoning });
          } else if (event.type === 'tool_call') {
            const detailText =
              event.result ??
              (event.args ? JSON.stringify(event.args) : `${event.name} invoked`);
            const chip = {
              id: event.id || `tool-${Date.now()}`,
              label: event.name,
              icon: 'hub' as const,
              accent: 'secondary' as const,
              detail: detailText,
            };
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      messages: t.messages.map((m) =>
                        m.id === assistantId ? { ...m, tools: [...(m.tools ?? []), chip] } : m
                      ),
                    }
                  : t
              )
            );
          } else if (event.type === 'done') {
            streamCompletedCleanly = true;
            finishedLatency = event.latencyMs;
            const endTime = formatTimeNow();
            const finalVisible = stripMemoryWriteTags(accText);
            updateStep('step-4', {
              status: 'done',
              durationMs: finishedLatency ?? Math.round(performance.now() - step4Start),
              summary:
                preflight.status === 'blocked'
                  ? 'Reported diagnostic blocker'
                  : `Response ready (${inferenceForRequest.model})`,
            });
            setThreads((prev) =>
              prev.map((t) =>
                t.id === threadId
                  ? {
                      ...t,
                      lastResponseAt: endTime,
                      messages: t.messages.map((m) =>
                        m.id === assistantId
                          ? {
                              ...m,
                              content: finalVisible,
                              timestamp: endTime,
                              latencyMs: finishedLatency,
                              executionSteps: liveSteps,
                            }
                          : m
                      ),
                    }
                  : t
              )
            );
          } else if (event.type === 'error') {
            if (event.code === 'aborted') {
              updateStep('step-4', {
                status: 'skipped',
                durationMs: Math.round(performance.now() - step4Start),
                summary: 'Generation stopped by user',
              });
              syncAssistantPatch({
                content: stripMemoryWriteTags(accText) || 'Generation stopped by user.',
                executionSteps: liveSteps,
              });
              break;
            }

            if (
              event.code === 'quota_429' ||
              event.code === 'missing_key' ||
              event.code === 'offline'
            ) {
              setBannerError({
                code: event.code,
                message: event.message,
                provider: event.provider,
              });
            }

            updateStep('step-4', {
              status: 'error',
              durationMs: Math.round(performance.now() - step4Start),
              summary: event.message.slice(0, 72),
              detail: event.message,
              ...(event.code === 'missing_key'
                ? { diagnosticAction: { id: 'open_lockbox', label: 'Open API Lockbox' } }
                : {}),
            });

            syncAssistantPatch({
              content: stripMemoryWriteTags(accText) || event.message,
              errorCode: event.code,
              isError: !accText,
              executionSteps: liveSteps,
            });
            break;
          }
        }

        // STEP 05 (Conditional): Anti-Bloat Agent Memory Write with Dedup & 1-Tap Undo
        if (streamCompletedCleanly && memoryPrefs.enabled && projectForRequest.useMemory !== false && memoryPrefs.autoWrite && preflight.status !== 'blocked') {
          const candidates = extractMemoryWriteDirectives(accText, projectForRequest.id);
          if (candidates.length > 0) {
            const step5Start = performance.now();
            liveSteps = [
              ...liveSteps,
              {
                id: 'step-5',
                order: 5,
                phase: 'memory_write',
                title: 'Update Memory Vault',
                status: 'running',
                summary: 'Deduplicating & indexing note…',
              },
            ];
            syncAssistantPatch({ executionSteps: liveSteps });

            let workingVault = memoriesRef.current;
            const receipts: MemoryWriteReceipt[] = [];
            for (const candidate of candidates) {
              const res = await upsertAgentMemoryNote(candidate, workingVault, memoryPrefs);
              workingVault = res.notes;
              if (res.receipt) receipts.push(res.receipt);
            }

            if (receipts.length > 0) {
              setMemories(workingVault);
              updateStep('step-5', {
                status: 'done',
                durationMs: Math.max(1, Math.round(performance.now() - step5Start)),
                summary: receipts
                  .map((r) => `${r.action === 'merged' ? 'Merged' : 'Saved'}: ${r.title}`)
                  .join(' · '),
                detail: receipts
                  .map((r) => `[${r.category}] ${r.title}: ${r.bodyPreview}`)
                  .join('\n'),
              });
              syncAssistantPatch({
                executionSteps: liveSteps,
                memoryWrites: receipts,
              });
            } else {
              // Drop Step 05 cleanly if candidate was redundant/trivial
              liveSteps = liveSteps.filter((s) => s.id !== 'step-5');
              syncAssistantPatch({ executionSteps: liveSteps });
            }
          }
        }
      } finally {
        if (streamAbortRef.current === controller) {
          streamAbortRef.current = null;
          setStreamingMessageId(null);
          setIsStreaming(false);
        }
      }
    },
    [
      threads,
      activeProject,
      activeInference,
      globalPrompt,
      projects,
      memoryPrefs,
      providers,
      capabilities,
      capabilitiesConfig,
      telemetryDigest,
      telemetrySettings,
      attachedInboxThread,
      gmailConnected,
      gmailUserEmail,
      gmailThreads,
      cachedInboxThreads,
      relayState,
      relayConfig.killSwitchEngaged,
      isOffline,
      openFieldTool,
      logAppActivity,
    ]
  );

  const handleNewThread = useCallback(
    (initialPrompt?: string, attachments: string[] = []) => {
      const id = `t-${Date.now()}`;
      const nowTime = formatTimeNow();
      const newThread: ChatThread = {
        id,
        projectId: activeProject.id,
        title: initialPrompt ? initialPrompt.slice(0, 44) : 'New Session',
        group: 'Today',
        lastResponseAt: nowTime,
        subtitle: `Today · ${nowTime} · ${conversationInference.model}`,
        messages: [],
      };
      setThreads((prev) => [newThread, ...prev]);
      setActiveThreadId(id);
      setMainView('chat');
      void logAppActivity('thread_open', { tool: 'new_thread' });
      if (initialPrompt || attachments.length > 0) {
        void sendMessageToThread(id, initialPrompt ?? '', attachments);
      }
    },
    [activeProject.id, conversationInference.model, sendMessageToThread, logAppActivity]
  );

  const openThread=(id:string)=>{
    const thread=threads.find(t=>t.id===id);
    if(!thread){showToast('Thread no longer exists');return;}
    setActiveThreadId(id);setActiveProjectId(thread.projectId);setMainView('chat');closeSurface();
  };
  const createProject=(name:string,description:string,systemPrompt:string,icon:string,inferenceOverride:InferenceSelection|undefined)=>{
    const id=crypto.randomUUID(),threadId=crypto.randomUUID(),now=formatTimeNow();
    const project:ProjectConfig={id,name,description,systemPrompt,icon,inferenceOverride,shortTag:name.slice(0,2).toUpperCase(),gradientLabel:'Sapphire · Amethyst',threadCount:1,defaultMcpIds:[],pythonEnabled:false,androidToolIds:[],useMemory:true};
    setProjects(prev=>[project,...prev]);setThreads(prev=>[{id:threadId,projectId:id,title:'New Session',group:'Today',lastResponseAt:now,subtitle:'Today · '+now+' · '+(inferenceOverride??activeInference).model,messages:[]},...prev]);setActiveProjectId(id);setActiveThreadId(threadId);setMainView('chat');showToast('Created '+name);
  };
  const deleteProject = (projectId: string) => {
    if (isStreaming || projectId === 'general') return;
    const removed = projects.find(p => p.id === projectId);
    if (!removed) return;
    const general: ProjectConfig = projects.find(p => p.id === 'general') ?? {
      id: 'general', name: 'General', shortTag: 'GE', icon: 'chat', gradientLabel: 'Sapphire · Amethyst',
      threadCount: 0, systemPrompt: '', defaultMcpIds: [], pythonEnabled: false, androidToolIds: [], useMemory: true
    };
    const nextProjects = projects.filter(p => p.id !== projectId && p.id !== 'general');
    const nextThreads = threads.map(t => t.projectId === projectId ? {...t, projectId:'general'} : t);
    if (!nextThreads.length) nextThreads.push({id:crypto.randomUUID(), projectId:'general', title:'New chat',group:'Today',lastResponseAt:'',subtitle:'',messages:[]});
    setProjects([general, ...nextProjects]); setThreads(nextThreads);
    setSaved(prev => prev.map(item => item.projectId === projectId ? {...item, projectId:'general'} : item));
    if (activeProjectId === projectId) {
      setActiveProjectId('general');
      setActiveThreadId(nextThreads.find(t => t.projectId === 'general')?.id ?? nextThreads[0].id);
      setMainView('home');
    }
    showToast('Deleted '+removed.name+'; chats kept in General');
  };
  const uploadArtifact=async(file:File)=>{
    try{const item=await storeArtifactFile(file,activeProject.name,activeThread.id);setArtifacts(prev=>[item,...prev]);showToast('Saved '+file.name+' locally');}
    catch{showToast('Could not save file');throw Error('Local storage failed');}
  };
  const removeArtifact=async(id:string)=>{
    try{if(artifacts.find(a=>a.id===id)?.blobStored)await removeArtifactFile(id);setArtifacts(prev=>prev.filter(a=>a.id!==id));showToast('Artifact removed');}catch{showToast('Could not remove file');}
  };
  const toggleSaved=(msg:ChatMessage)=>{
    const id=activeThread.id+':'+msg.id;
    setSaved(prev=>prev.some(x=>x.id===id)?prev.filter(x=>x.id!==id):[{id,threadId:activeThread.id,projectId:activeThread.projectId,messageId:msg.id,content:msg.content,role:msg.role,collection:'Unsorted',createdAt:new Date().toLocaleString()},...prev]);
  };
  const reuseText=(text:string)=>{setActiveProjectId(activeThread.projectId);setDraftInsert(text);setMainView('chat');};

  const handleResolveConfirmation = useCallback(
    (messageId: string, decision: 'approved_once' | 'always_allowed' | 'denied') => {
      let targetToolId = 'shizuku-adb';
      setThreads((prev) =>
        prev.map((t) =>
          t.id === activeThread.id
            ? {
                ...t,
                messages: t.messages.map((m) => {
                  if (m.id === messageId && m.confirmation) {
                    targetToolId = m.confirmation.toolId;
                    return {
                      ...m,
                      confirmation: { ...m.confirmation, status: decision },
                    };
                  }
                  return m;
                }),
              }
            : t
        )
      );

      // Resolve any waiting Remote MCP Relay `tools/call` promise
      const resolver = pendingConfirmResolversRef.current.get(messageId);
      if (resolver) {
        pendingConfirmResolversRef.current.delete(messageId);
        resolver(decision);
      }

      if (decision === 'always_allowed') {
        if (capabilitiesRef.current.some((c) => c.id === targetToolId)) {
          setCapabilitiesConfig((prev) => ({
            ...prev,
            [targetToolId]: {
              enabled: true,
              confirmBeforeRun: false,
            },
          }));
          showToast(`Always Allow saved for ${targetToolId}`);
        } else {
          setAndroidPermissions((prev) => ({
            ...prev,
            [targetToolId]: {
              enabled: true,
              confirmBeforeRun: false,
            },
          }));
          showToast('Always Allow saved for Shizuku / ADB Shell');
        }
      } else if (decision === 'approved_once') {
        showToast('Tool execution approved once');
      } else {
        showToast('Tool execution denied');
      }
    },
    [activeThread.id, showToast]
  );

  // Remote MCP Relay Actions
  const handleConnectRelay = useCallback(() => {
    void relayClientRef.current?.connect(relayConfig.endpointUrl);
  }, [relayConfig.endpointUrl]);

  const handleDisconnectRelay = useCallback(() => {
    relayClientRef.current?.disconnect();
  }, []);

  const handleToggleKillSwitch = useCallback(
    (engaged: boolean) => {
      setRelayConfig((prev) => ({ ...prev, killSwitchEngaged: engaged }));
      relayClientRef.current?.setKillSwitch(engaged);
      if (engaged) {
        pendingConfirmResolversRef.current.forEach((resolve) => resolve('denied'));
        pendingConfirmResolversRef.current.clear();
      }
      showToast(engaged ? 'MCP Relay Kill Switch engaged' : 'MCP Relay Kill Switch disarmed');
    },
    [showToast]
  );

  const handleTestRelayList = useCallback(async () => {
    const resp = await relayClientRef.current?.handleIncomingMessage(
      JSON.stringify({ jsonrpc: '2.0', id: 'local-list', method: 'tools/list' })
    );
    if (!resp) {showToast('Authenticate a relay before testing'); return;}
    const tools = (resp?.result as { tools?: unknown[] } | undefined)?.tools ?? [];
    showToast(`tools/list returned ${tools.length} enabled + available tool(s)`);
  }, [showToast]);

  const handleTestRelayCall = useCallback(async () => {
    const advertised = getAdvertisedCapabilities(capabilities, capabilitiesConfig);
    if (advertised.length === 0) {
      showToast('No enabled + available device tools to call');
      return;
    }
    const target =
      advertised.find((t) => capabilitiesConfig[t.id]?.confirmBeforeRun) ?? advertised[0];
    const resp = await relayClientRef.current?.handleIncomingMessage(
      JSON.stringify({
        jsonrpc: '2.0',
        id: `call-${Date.now()}`,
        method: 'tools/call',
        params: { name: target.id, arguments: {} },
      })
    );
    if (!resp) {showToast('Authenticate a relay before testing'); return;}
    if (resp?.error) {
      showToast((resp.error as { message?: string }).message || 'Remote call blocked');
    } else {
      const text = (
        (resp?.result as { content?: Array<{ text?: string }> } | undefined)?.content?.[0]?.text
      );
      if (text) {
        showToast(`${target.name}: ${text}`);
      }
    }
  }, [capabilities, capabilitiesConfig, showToast]);

  // Field Tools -> Chat / Artifacts Actions
  const handleFieldToolSendToChat = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      setActiveFieldTool(null);
      setMainView('chat');
      void sendMessageToThread(activeThread.id, cleaned);
    },
    [activeThread.id, sendMessageToThread]
  );

  const handleSaveOcrToArtifacts = useCallback(
    (text: string, sourceName: string) => {
      const safeStem = sourceName.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28) || 'ocr';
      const filename = `${safeStem}_ocr_${Date.now().toString().slice(-4)}.txt`;
      setArtifacts((prev) => [
        {
          id: `art-${Date.now()}`,
          type: 'doc',
          filename,
          threadId: activeThread.id,
          project: activeProject.name,
          createdAt: formatTimeNow(),
          uri: `aether://artifacts/${filename}`,
          subtitle: `OCR extraction · ${text.length} chars`,
          previewContent: text,
          mimeType: 'text/plain',
        },
        ...prev,
      ]);
      void logAppActivity('tool_invoke', { tool: 'ocr_save_artifact' });
      showToast(`Saved ${filename} to Artifacts Library`);
    },
    [activeThread.id, activeProject.name, logAppActivity, showToast]
  );

  // Telemetry & Pattern Memory Actions
  const handleCaptureLocationSnapshot = useCallback(async () => {
    const res = await captureExplicitLocationSnapshot(telemetrySettingsRef.current);
    if (res.ok) {
      await refreshTelemetryDigest();
    }
    showToast(res.summary);
  }, [refreshTelemetryDigest, showToast]);

  const handleExportTelemetryJson = useCallback(async () => {
    const json = await exportTelemetryJson(telemetrySettingsRef.current);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aether-telemetry-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Exported local telemetry JSON');
  }, [showToast]);

  const handleWipeTelemetry = useCallback(async () => {
    await wipeTelemetryStore();
    await refreshTelemetryDigest();
    showToast('Wiped local IndexedDB telemetry log');
  }, [refreshTelemetryDigest, showToast]);

  // Universal Inbox Actions (Gmail OAuth + Selective Local Cache + WhatsApp/Android Bridge)
  const handleSignInGmail = useCallback(async () => {
    setGmailSigningIn(true);
    setGmailError(null);
    try {
      const { user, accessToken } = await signInWithGoogleForGmail();
      setGmailConnected(true);
      setGmailUserEmail(user.email);
      showToast(`Connected Gmail (${user.email ?? 'Google'})`);
      await loadGmailList(accessToken, user.email);
    } catch (err) {
      setGmailError(
        err instanceof Error
          ? err.message
          : 'Google sign-in was cancelled or blocked. Allow pop-ups and try again.'
      );
    } finally {
      setGmailSigningIn(false);
    }
  }, [loadGmailList, showToast]);

  const handleSignOutGmail = useCallback(async () => {
    await signOutGoogleInbox();
    setGmailConnected(false);
    setGmailUserEmail(null);
    setGmailThreads([]);
    setGmailError(null);
    showToast('Disconnected Gmail');
  }, [showToast]);

  const handleRefreshGmail = useCallback(async () => {
    const token = getGmailAccessToken();
    if (!token) {
      setGmailConnected(false);
      setGmailError('Session expired. Sign in with Google to refresh Gmail.');
      return;
    }
    await loadGmailList(token, gmailUserEmail);
  }, [gmailUserEmail, loadGmailList]);

  const handlePullFullInboxContext = useCallback(
    async (thread: InboxThreadRecord) => {
      if (thread.source !== 'gmail') return;
      const token = getGmailAccessToken();
      if (!token) {
        setGmailConnected(false);
        showToast('Sign in with Google to pull full Gmail thread');
        return;
      }
      setIsPullingInboxContext(true);
      try {
        const full = await fetchFullGmailThread(token, thread.externalId, gmailUserEmail);
        const updatedCache = await saveSelectedInboxThread(full);
        setCachedInboxThreads(updatedCache);
        setSelectedInboxThread(full);
        if (attachedInboxThread?.id === full.id) {
          setAttachedInboxThread(full);
        }
        showToast(`Cached full Gmail thread (${full.messages.length} messages)`);
      } catch (err) {
        if (err instanceof GmailAuthExpiredError) {
          clearGmailAccessToken();
          setGmailConnected(false);
          setGmailError(err.message);
        }
        showToast(err instanceof Error ? err.message : 'Failed to pull full thread');
      } finally {
        setIsPullingInboxContext(false);
      }
    },
    [attachedInboxThread?.id, gmailUserEmail, showToast]
  );

  const handleToggleCacheInboxThread = useCallback(
    async (thread: InboxThreadRecord) => {
      const alreadyCached = cachedInboxThreads.some((t) => t.id === thread.id);
      if (alreadyCached) {
        const next = await removeCachedInboxThread(thread.id);
        setCachedInboxThreads(next);
        if (selectedInboxThread?.id === thread.id) {
          setSelectedInboxThread({ ...thread, cached: false });
        }
        if (attachedInboxThread?.id === thread.id) {
          setAttachedInboxThread(null);
        }
        showToast('Removed thread from selective local cache');
        return;
      }

      if (thread.source === 'gmail' && !thread.fullContextLoaded) {
        const token = getGmailAccessToken();
        if (token) {
          await handlePullFullInboxContext(thread);
          return;
        }
      }

      const next = await saveSelectedInboxThread({ ...thread, cached: true });
      setCachedInboxThreads(next);
      if (selectedInboxThread?.id === thread.id) {
        setSelectedInboxThread({ ...thread, cached: true });
      }
      showToast('Pinned thread to selective local cache');
    },
    [
      attachedInboxThread?.id,
      cachedInboxThreads,
      handlePullFullInboxContext,
      selectedInboxThread?.id,
      showToast,
    ]
  );

  const handleSelectInboxThread = useCallback(
    (thread: InboxThreadRecord) => {
      setActiveSurface('none');
      setActiveFieldTool(null);
      const cachedMatch = cachedInboxThreads.find((t) => t.id === thread.id);
      setSelectedInboxThread(cachedMatch ?? thread);
    },
    [cachedInboxThreads]
  );

  const handleCaptureManualInboxMessage = useCallback(
    async (input: {
      source: Extract<InboxSource, 'whatsapp' | 'android_notification'>;
      sender: string;
      body: string;
      phone?: string;
    }) => {
      const slug = input.sender.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 40) || 'contact';
      const id = `${input.source}:${slug}`;
      const now = Date.now();
      const existing = cachedInboxThreads.find((t) => t.id === id);
      const msg = {
        id: `cap-${now}`,
        threadId: id,
        sender: input.sender,
        senderAddress: input.phone,
        direction: 'incoming' as const,
        body: input.body,
        ts: now,
      };
      const base: InboxThreadRecord = existing ?? {
        id,
        source: input.source,
        externalId: slug,
        title: input.sender,
        sender: input.sender,
        senderAddress: input.phone,
        snippet: input.body.slice(0, 140),
        unread: true,
        cached: true,
        fullContextLoaded: true,
        updatedAt: now,
        messages: [],
      };
      const updated = await appendMessageToCachedThread(
        { ...base, senderAddress: input.phone || base.senderAddress },
        msg
      );
      setCachedInboxThreads(updated);
      const saved = updated.find((t) => t.id === id) ?? null;
      if (saved) setSelectedInboxThread(saved);
      showToast(`Cached ${input.source === 'whatsapp' ? 'WhatsApp' : 'Android'} message from ${input.sender}`);
    },
    [cachedInboxThreads, showToast]
  );

  const handleAppendManualInboxMessage = useCallback(
    async (thread: InboxThreadRecord, body: string) => {
      const now = Date.now();
      const updated = await appendMessageToCachedThread(thread, {
        id: `cap-${now}`,
        threadId: thread.id,
        sender: thread.sender,
        senderAddress: thread.senderAddress,
        direction: 'incoming',
        body,
        ts: now,
      });
      setCachedInboxThreads(updated);
      const saved = updated.find((t) => t.id === thread.id) ?? null;
      if (saved) {
        setSelectedInboxThread(saved);
        if (attachedInboxThread?.id === saved.id) setAttachedInboxThread(saved);
      }
      showToast('Appended message to local thread cache');
    },
    [attachedInboxThread?.id, showToast]
  );

  const handleChatAboutInboxThread = useCallback(
    async (thread: InboxThreadRecord) => {
      let readyThread = thread;
      if (thread.source === 'gmail' && !thread.fullContextLoaded) {
        const token = getGmailAccessToken();
        if (token) {
          try {
            setIsPullingInboxContext(true);
            readyThread = await fetchFullGmailThread(token, thread.externalId, gmailUserEmail);
          } catch {
            // Fall back to metadata preview if pull fails
          } finally {
            setIsPullingInboxContext(false);
          }
        }
      }
      const updatedCache = await saveSelectedInboxThread({ ...readyThread, unread: false });
      setCachedInboxThreads(updatedCache);
      const saved = updatedCache.find((t) => t.id === readyThread.id) ?? readyThread;
      setAttachedInboxThread(saved);
      setSelectedInboxThread(null);
      setMainView('chat');
      const prompt =
        saved.source === 'gmail'
          ? `Review this Gmail thread "${saved.title}" from ${saved.sender} (attached in inbox context). Summarize the key points and draft 3 concise reply options.`
          : `Review this ${saved.source === 'whatsapp' ? 'WhatsApp' : 'notification'} conversation with ${saved.sender} (attached in inbox context). Summarize what they need and suggest 3 natural short replies.`;
      void sendMessageToThread(activeThread.id, prompt, [], saved);
    },
    [activeThread.id, gmailUserEmail, sendMessageToThread]
  );

  const handleAttachInboxContextOnly = useCallback(
    async (thread: InboxThreadRecord) => {
      const updatedCache = await saveSelectedInboxThread({ ...thread, unread: false });
      setCachedInboxThreads(updatedCache);
      const saved = updatedCache.find((t) => t.id === thread.id) ?? thread;
      setAttachedInboxThread(saved);
      setSelectedInboxThread(null);
      setMainView('chat');
      showToast(`Attached ${saved.sender} thread context to chat`);
    },
    [showToast]
  );

  const handleConfirmSendInboxReply = useCallback(
    async (
      thread: InboxThreadRecord,
      replyText: string,
      recipientOverride?: string
    ): Promise<boolean> => {
      setIsSendingInboxReply(true);
      try {
        if (thread.source === 'gmail') {
          const token = getGmailAccessToken();
          if (!token) {
            setGmailConnected(false);
            showToast('Sign in with Google again to send this email');
            return false;
          }
          const latestMsg = thread.messages[thread.messages.length - 1];
          const toAddress = recipientOverride || thread.senderAddress || '';
          const sent = await sendGmailReply(token, {
            gmailThreadId: thread.externalId,
            toAddress,
            subject: thread.subject || thread.title,
            bodyText: replyText,
            inReplyTo: latestMsg?.rfcMessageId,
            references: latestMsg?.references,
          });
          const updatedCache = await appendMessageToCachedThread(thread, {
            id: sent.id,
            threadId: thread.id,
            sender: gmailUserEmail || 'You',
            senderAddress: gmailUserEmail || undefined,
            direction: 'outgoing',
            body: replyText,
            ts: Date.now(),
          });
          setCachedInboxThreads(updatedCache);
          const saved = updatedCache.find((t) => t.id === thread.id) ?? null;
          if (saved) {
            setSelectedInboxThread(saved);
            if (attachedInboxThread?.id === saved.id) setAttachedInboxThread(saved);
          }
          showToast(`Sent Gmail reply to ${toAddress}`);
          return true;
        }

        // WhatsApp / Android Notification reply path
        const nativeRes = await sendNativeDirectReply(thread.notificationKey, replyText);
        if (!nativeRes.ok) {
          try {
            await navigator.clipboard.writeText(replyText);
          } catch {
            // ignore clipboard fallback
          }
        }
        const updatedCache = await appendMessageToCachedThread(
          { ...thread, senderAddress: recipientOverride || thread.senderAddress },
          {
            id: `out-${Date.now()}`,
            threadId: thread.id,
            sender: 'You',
            direction: 'outgoing',
            body: replyText,
            ts: Date.now(),
          }
        );
        setCachedInboxThreads(updatedCache);
        const saved = updatedCache.find((t) => t.id === thread.id) ?? null;
        if (saved) {
          setSelectedInboxThread(saved);
          if (attachedInboxThread?.id === saved.id) setAttachedInboxThread(saved);
        }
        showToast(nativeRes.ok ? nativeRes.message : 'Reply cached locally & ready in WhatsApp');
        return true;
      } catch (err) {
        if (err instanceof GmailAuthExpiredError) {
          clearGmailAccessToken();
          setGmailConnected(false);
          setGmailError(err.message);
        }
        showToast(err instanceof Error ? err.message : 'Failed to send reply');
        return false;
      } finally {
        setIsSendingInboxReply(false);
      }
    },
    [attachedInboxThread?.id, gmailUserEmail, showToast]
  );

  const handleWipeInboxCache = useCallback(async () => {
    await wipeInboxCache();
    setCachedInboxThreads([]);
    setAttachedInboxThread(null);
    setSelectedInboxThread(null);
    showToast('Cleared selective local inbox cache');
  }, [showToast]);

  const universalInboxProps: UniversalInboxProps = useMemo(
    () => ({
      cachedThreads: cachedInboxThreads,
      gmailThreads,
      cacheStats: getInboxCacheStats(cachedInboxThreads),
      gmailConnected,
      gmailUserEmail,
      gmailLoading,
      gmailSigningIn,
      gmailError,
      onSignInGmail: () => void handleSignInGmail(),
      onSignOutGmail: () => void handleSignOutGmail(),
      onRefreshGmail: () => void handleRefreshGmail(),
      onSelectThread: handleSelectInboxThread,
      onToggleCacheThread: (t) => void handleToggleCacheInboxThread(t),
      onCaptureManualMessage: (input) => void handleCaptureManualInboxMessage(input),
      onWipeInboxCache: () => void handleWipeInboxCache(),
    }),
    [
      cachedInboxThreads,
      gmailThreads,
      gmailConnected,
      gmailUserEmail,
      gmailLoading,
      gmailSigningIn,
      gmailError,
      handleSignInGmail,
      handleSignOutGmail,
      handleRefreshGmail,
      handleSelectInboxThread,
      handleToggleCacheInboxThread,
      handleCaptureManualInboxMessage,
      handleWipeInboxCache,
    ]
  );

  const latestAssistantReply = useMemo(() => {
    const msgs = activeThread?.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'assistant' && !msgs[i].isError && msgs[i].content.trim()) {
        return msgs[i].content.trim();
      }
    }
    return undefined;
  }, [activeThread?.messages]);

  // Android-safe thumb swipe zones (12px..80px inset avoids fighting OS back gesture)
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    const rect = shellRef.current?.getBoundingClientRect();
    if (!touch || !rect) return;
    swipeStartRef.current = {
      relX: touch.clientX - rect.left,
      width: rect.width,
      x: touch.clientX,
      y: touch.clientY,
    };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || !e.changedTouches[0]) return;

    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return;

    if (activeSurface === 'none') {
      if (start.relX >= 12 && start.relX <= 80 && dx > 48) {
        openSurface('left_history');
      } else if (start.relX >= start.width - 80 && start.relX <= start.width - 12 && dx < -48) {
        openSurface('right_settings');
      }
    }
  };

  const backdropBgClass =
    uiTheme.backdropId === 'midnight-void'
      ? 'midnight-void-bg'
      : uiTheme.backdropId === 'deep-indigo'
      ? 'deep-indigo-bg'
      : 'cosmic-nebula-bg';

  const activeImageBackdrop =
    uiTheme.backdropId === 'ova-corridor'
      ? OVA_CORRIDOR_IMAGE
      : uiTheme.backdropId === 'custom'
      ? uiTheme.customBackdropUri
      : null;

  const transparentAssistBackdrop =
    nativeAssistMode && activeSurface === 'quick_invoke_overlay' && !activeFieldTool;

  return (
    /* Outer Obsidian Backdrop — centers the Android portrait app shell on wider screens */
    <div
      className={`h-[100dvh] w-full overflow-hidden overscroll-none flex items-center justify-center ${
        transparentAssistBackdrop ? 'bg-transparent' : 'bg-[#04050c]'
      }`}
    >
      <div
        ref={shellRef}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={`relative w-full max-w-[430px] h-[100dvh] mx-auto flex flex-col overflow-hidden overscroll-none ${
          transparentAssistBackdrop
            ? 'bg-transparent'
            : `shadow-2xl shadow-black/90 md:border-x md:border-outline-variant/40 ${backdropBgClass}`
        }`}
      >
        {/* Optional Image Backdrop Layer bounded inside the portrait shell */}
        {!transparentAssistBackdrop && activeImageBackdrop && (
          <>
            <img
              src={activeImageBackdrop}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="pointer-events-none absolute inset-0 w-full h-full object-cover z-0"
            />
            <div
              className="pointer-events-none absolute inset-0 z-0"
              aria-hidden="true"
              style={{
                backgroundColor: `rgba(7, 8, 18, ${uiTheme.dimLevel / 100})`,
                backdropFilter: `blur(${Math.round((uiTheme.dimLevel / 100) * 16)}px)`,
              }}
            />
          </>
        )}

        {/* Ambient Starfield Dust Layer */}
        {!transparentAssistBackdrop && (
          <div
            className="pointer-events-none absolute inset-0 starfield-dust starfield-drift z-0"
            aria-hidden="true"
            style={{ opacity: uiTheme.starfieldOpacity / 100 }}
          />
        )}

        {nativeMother && !nativeAssistMode && <div className="relative z-20 flex items-center justify-end gap-2 px-3 py-1 bg-surface-container-low/90">
          <button type="button" aria-label="Open Mother Base" onClick={()=>setMotherPanel('cockpit')} className="inline-flex items-center gap-1 text-label-sm text-primary"><Icon name="dns" /> <span>Mother Base</span><span className={motherOnline?'text-success':'text-on-surface-variant'}>{motherOnline?'●':'○'}</span></button>
          <button type="button" onClick={()=>setMotherPanel('agents')} className="text-label-sm text-secondary">Agents</button>
        </div>}
        {nativeMother && motherPanel!=='closed' && <div className="absolute inset-0 z-[90] bg-[#080c18] flex flex-col">
          {motherPanel==='cockpit'?<><div className="flex gap-2 p-2"><button onClick={()=>setMotherPanel('agents')}>Agent sync</button><button onClick={()=>setMotherPanel('closed')}>Return to Aether</button></div><div className="flex-1 min-h-0 overflow-hidden"><MotherBaseCockpit onClose={()=>setMotherPanel('closed')}/></div></>:<AgentRegistryPanel projects={projects} onChange={setProjects} onClose={()=>setMotherPanel('closed')}/>}
        </div>}
        {/* Primary Workspace Canvas */}
        <div
          className={`relative z-10 flex-1 min-h-0 w-full flex flex-col overflow-hidden ${
            transparentAssistBackdrop ? 'invisible pointer-events-none' : ''
          }`}
        >
          {mainView === 'home' && (
            <HomePlayground
              onAttachFile={uploadArtifact}
              activeProject={activeProject}
              modelShortLabel={modelShortLabel}
              mcpLiveCount={mcpLiveCount}
              shizukuArmed={shizukuArmed}
              isOffline={isOffline}
              bannerError={bannerError}
              onDismissBanner={() => setBannerError(null)}
              onOpenLockbox={() => openSurface('right_settings', 'lockbox')}
              onOpenHistoryDrawer={() => openSurface('left_history')}
              onOpenInferenceSheet={() => openSurface('quick_inference')}
              onOpenSettingsDrawer={() => openSurface('right_settings')}
              onOpenFieldTool={openFieldTool}
              universalInbox={universalInboxProps}
              onSubmitPrompt={(text, attachments) => handleNewThread(text, attachments)}
              onBannerError={(err) => setBannerError(err)}
              onToast={showToast}
            />
          )}

          {mainView === 'chat' && (
            <MainChat
              savedMessageIds={saved.filter(x=>x.threadId===activeThread.id).map(x=>x.messageId)}
              onToggleSaved={toggleSaved}
              draftInsert={draftInsert}
              onConsumeDraft={()=>setDraftInsert(null)}
              onAttachFile={uploadArtifact}
              thread={activeThread}
              activeProject={activeProject}
              modelShortLabel={modelShortLabel}
              mcpLiveCount={mcpLiveCount}
              isStreaming={isStreaming}
              streamingMessageId={streamingMessageId}
              isOffline={isOffline}
              bannerError={bannerError}
              onDismissBanner={() => setBannerError(null)}
              onOpenLockbox={() => openSurface('right_settings', 'lockbox')}
              onOpenHistoryDrawer={() => openSurface('left_history')}
              onOpenSettingsDrawer={() => openSurface('right_settings')}
              onOpenInferenceSheet={() => openSurface('quick_inference')}
              onOpenConnectors={() => openSurface('right_settings', 'connectors')}
              onOpenFieldTool={openFieldTool}
              universalInbox={universalInboxProps}
              attachedInboxThread={attachedInboxThread}
              onOpenAttachedInboxThread={() => {
                if (attachedInboxThread) setSelectedInboxThread(attachedInboxThread);
              }}
              onDetachInboxThread={() => {
                setAttachedInboxThread(null);
                showToast('Detached inbox context from chat');
              }}
              onSendMessage={(text, attachments) =>
                void sendMessageToThread(activeThread.id, text, attachments)
              }
              onStopStreaming={handleStopStreaming}
              onResolveConfirmation={handleResolveConfirmation}
              onDiagnosticAction={(actionId: DiagnosticActionId) => {
                if (actionId === 'open_inbox_gmail') {
                  void handleSignInGmail();
                } else if (actionId === 'open_sensors') {
                  openSurface('right_settings', 'tools');
                } else if (actionId === 'open_connectors') {
                  openSurface('right_settings', 'connectors');
                } else if (actionId === 'open_lockbox') {
                  openSurface('right_settings', 'lockbox');
                }
              }}
              onUndoMemoryWrite={(messageId: string, receiptId: string) => {
                const msg = activeThread.messages.find((m) => m.id === messageId);
                const receipt = msg?.memoryWrites?.find((r) => r.id === receiptId);
                if (!receipt || receipt.undone) return;
                void revertMemoryWriteReceipt(receipt, memoriesRef.current).then((nextVault) => {
                  setMemories(nextVault);
                  setThreads((prev) =>
                    prev.map((t) =>
                      t.id === activeThread.id
                        ? {
                            ...t,
                            messages: t.messages.map((m) =>
                              m.id === messageId
                                ? {
                                    ...m,
                                    memoryWrites: (m.memoryWrites ?? []).map((r) =>
                                      r.id === receiptId ? { ...r, undone: true } : r
                                    ),
                                  }
                                : m
                            ),
                          }
                        : t
                    )
                  );
                  showToast(`Reverted memory "${receipt.title}"`);
                });
              }}
              onBannerError={(err) => setBannerError(err)}
              onToast={showToast}
            />
          )}

          {mainView === 'workspace' && (
            <WorkspaceScreen
              page={workspacePage}
              onSelectPage={setWorkspacePage}
              projects={projects}
              activeProjectId={activeProject.id}
              artifacts={artifacts}
              saved={saved}
              memories={memories}
              memoryPrefs={memoryPrefs}
              lastContext={lastContext}
              onBack={() => setMainView(workspaceReturn)}
              onCreateProject={createProject}
              onUpload={uploadArtifact}
              onRemoveArtifact={removeArtifact}
              onReuse={reuseText}
              onOpenThread={openThread}
              onSavedChange={setSaved}
              onMemoryChange={setMemories}
              onMemoryPrefs={setMemoryPrefs}
              onConsolidateMemory={async () => {
                const res = await consolidateVaultMemories(memoriesRef.current, memoryPrefs.maxNotes);
                setMemories(res.notes);
                showToast(
                  res.mergedCount + res.prunedCount > 0
                    ? `Consolidated vault: ${res.mergedCount} merged, ${res.prunedCount} pruned`
                    : 'Memory Vault is already compact (0 duplicates found)'
                );
              }}
              onToast={showToast}
            />
          )}
          {mainView === 'projects' && (
            <ProjectsScreen
              projects={projects}
              activeProjectId={activeProject.id}
              mcpServers={mcpServers}
              threads={threads}
              onBack={() => {setActiveProjectId(activeThread.projectId);setMainView('chat');}}
              onSelectProject={(id) => setActiveProjectId(id)}
              onDeleteProject={deleteProject}
              deletionDisabled={isStreaming}
              onSaveProject={(updated) => {
                setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                showToast(`Saved ${updated.name} settings`);
              }}
              onOpenThread={(id) => {
                openThread(id);
                void logAppActivity('thread_open', { tool: 'project_thread' });
              }}
            />
          )}
        </div>

        {/* Left Edge Slide-Over Drawer */}
        <NavigationDrawer
          open={activeSurface === 'left_history'}
          onClose={closeSurface}
          mainView={mainView}
          activeThreadId={activeThread.id}
          activeProjectId={activeProject.id}
          projects={projects}
          threads={threads}
          onSelectHome={() => {
            setMainView('home');
            closeSurface();
          }}
          onNewThread={() => {
            setMainView('home');
            closeSurface();
          }}
          onSelectThread={(id) => {
            openThread(id);
            void logAppActivity('thread_open', { tool: 'history_thread' });
          }}
          onSelectProject={(projectId) => {setActiveProjectId(projectId);setMainView('home');closeSurface();}}
          onOpenProjects={() => {
            setMainView('projects');
            closeSurface();
          }}
          onOpenWorkspacePage={(page) => {setWorkspaceReturn(mainView==='workspace'?'chat':mainView);setWorkspacePage(page);setMainView('workspace');closeSurface();}}
        />

        {/* Right Edge Slide-Over Drawer (Lockbox, MCP + Relay, Device Sensors, Python, Theme, Library) */}
        <RightSettingsDrawer
          globalPrompt={globalPrompt}
          onUpdateGlobalPrompt={setGlobalPrompt}
          open={activeSurface === 'right_settings'}
          activeTab={settingsTab}
          onSelectTab={setSettingsTab}
          onClose={closeSurface}
          providers={providers}
          onUpdateProvider={(id, patch) =>
            setProviders((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)))
          }
          mcpRelayTokenReady={mcpRelayTokenReady}
          mcpServers={mcpServers}
          onToggleMcp={(id, enabled) => {
            setMcpServers((prev) =>
              prev.map((s) =>
                s.id === id
                  ? { ...s, enabled, lastStatus: 'disconnected' }
                  : s
              )
            );
            showToast(enabled ? 'Endpoint enabled in settings; no connection established' : 'Endpoint paused');
          }}
          onAddMcp={(server) => {
            setMcpServers((prev) => [...prev, { ...server, id: `mcp-${Date.now()}` }]);
            showToast(`Added ${server.name}`);
          }}
          relayConfig={relayConfig}
          relayState={relayState}
          relayDetail={relayDetail}
          relayLogs={relayLogs}
          onUpdateRelayUrl={(endpointUrl) =>
            setRelayConfig((prev) => ({ ...prev, endpointUrl }))
          }
          onConnectRelay={handleConnectRelay}
          onDisconnectRelay={handleDisconnectRelay}
          onToggleKillSwitch={handleToggleKillSwitch}
          onTestRelayList={() => void handleTestRelayList()}
          onTestRelayCall={() => void handleTestRelayCall()}
          capabilities={capabilities}
          capabilitiesConfig={capabilitiesConfig}
          rescanningCapabilities={rescanningCapabilities}
          onRescanCapabilities={() => void rescanCapabilities(false)}
          onUpdateCapabilityToggle={(id, patch) =>
            setCapabilitiesConfig((prev) => ({
              ...prev,
              [id]: {
                ...(prev[id] ?? { enabled: false, confirmBeforeRun: true }),
                ...patch,
              },
            }))
          }
          androidPermissions={androidPermissions}
          onUpdateAndroidPerm={(toolId, patch) =>
            setAndroidPermissions((prev) => ({
              ...prev,
              [toolId]: {
                ...(prev[toolId] ?? { enabled: false, confirmBeforeRun: true }),
                ...patch,
              },
            }))
          }
          uiTheme={uiTheme}
          onUpdateTheme={(patch) => setUiTheme((prev) => ({ ...prev, ...patch }))}
          artifacts={artifacts}
          onDeleteArtifact={removeArtifact}
          onAddArtifact={(item) => setArtifacts((prev) => [item, ...prev])}
          onOpenFieldTool={openFieldTool}
          telemetrySettings={telemetrySettings}
          telemetryDigest={telemetryDigest}
          onUpdateTelemetrySettings={(patch) => {
            setTelemetrySettings((prev) => ({ ...prev, ...patch }));
            if (typeof patch.paused === 'boolean') {
              showToast(patch.paused ? 'Local telemetry paused' : 'Local telemetry resumed');
            } else if (typeof patch.attachDigestToChat === 'boolean') {
              showToast(
                patch.attachDigestToChat
                  ? 'Compact pattern digest (<300 tok) will attach to chat'
                  : 'Pattern digest detached from chat'
              );
            } else if (patch.retentionDays) {
              showToast(`Telemetry retention set to ${patch.retentionDays} days`);
            }
          }}
          onUpdateTelemetrySource={(source: TelemetrySourceId, enabled: boolean) => {
            setTelemetrySettings((prev) => ({
              ...prev,
              sources: { ...prev.sources, [source]: enabled },
            }));
          }}
          onCaptureLocationSnapshot={() => void handleCaptureLocationSnapshot()}
          onRefreshTelemetryDigest={() => {
            void refreshTelemetryDigest();
            showToast('Pattern & Diff summary refreshed');
          }}
          onExportTelemetryJson={() => void handleExportTelemetryJson()}
          onWipeTelemetry={() => void handleWipeTelemetry()}
          onReplayBoot={() => {
            closeSurface();
            setShowSplash(true);
          }}
          onToast={showToast}
        />

        {/* Field Utility Tool Sheet (Bubble Level, OCR Reader, QR Scanner) */}
        <FieldToolSheet
          activeTool={activeFieldTool}
          compact={nativeAssistMode}
          onSelectTool={openFieldTool}
          onClose={closeFieldTool}
          onSendToChat={handleFieldToolSendToChat}
          onSaveToArtifacts={handleSaveOcrToArtifacts}
          onToast={showToast}
        />

        {/* Universal Inbox Selected Thread Sheet (WhatsApp / Gmail / Android Share) */}
        <InboxThreadSheet
          thread={selectedInboxThread}
          isPullingContext={isPullingInboxContext}
          isSendingReply={isSendingInboxReply}
          latestAssistantReply={latestAssistantReply}
          onClose={() => setSelectedInboxThread(null)}
          onPullFullContext={handlePullFullInboxContext}
          onToggleCache={handleToggleCacheInboxThread}
          onChatAboutThread={(t) => void handleChatAboutInboxThread(t)}
          onAttachContextOnly={(t) => void handleAttachInboxContextOnly(t)}
          onAppendManualMessage={handleAppendManualInboxMessage}
          onConfirmSendReply={handleConfirmSendInboxReply}
          onToast={showToast}
        />

        {/* Bottom Touch-Draggable Sheet: Quick Inference */}
        <QuickInferenceSheet
          providers={providers}
          open={activeSurface === 'quick_inference'}
          active={conversationInference}
          defaultSelection={defaultInference}
          rememberLastUsed={rememberLastUsed}
          onChangeActive={(next)=>{if(activeProject.inferenceOverride)setProjects(prev=>prev.map(p=>p.id===activeProject.id?{...p,inferenceOverride:next}:p));else setActiveInference(next);}}
          onChangeRemember={(next) => {
            setRememberLastUsed(next);
            showToast(next ? 'Will remember last used model' : 'Will boot into default model');
          }}
          onSetDefault={(next) => {
            setDefaultInference(next);
            showToast(`Default set to ${next.model}`);
          }}
          onClose={closeSurface}
        />

        {/* Bottom Touch-Draggable Sheet: Quick-Invoke Overlay (Android Assist Baby Screen) */}
        <QuickInvokeOverlay
          open={nativeAssistMode && activeSurface === 'quick_invoke_overlay'}
          globalPrompt={globalPrompt}
          nativeAssistMode={nativeAssistMode}
          activeProject={activeProject}
          inference={conversationInference}
          onClose={closeSurface}
          onOpenFieldTool={(toolId) => {
            setActiveSurface('none');
            openFieldTool(toolId);
          }}
          onExpandToChat={(initialPrompt) => {
            closeSurface();
            if (initialPrompt) {
              handleNewThread(initialPrompt);
            } else {
              setMainView('chat');
            }
          }}
        />

        {/* Toast Notification bounded inside portrait shell */}
        {toastMessage && (
          <div
            role="status"
            className="absolute bottom-24 left-1/2 -translate-x-1/2 z-50 max-w-[90%] px-4 py-2.5 rounded-full bg-surface-container-high/95 backdrop-blur-xl border border-sapphire/50 font-mono text-mono-sm text-on-surface shadow-xl shadow-obsidian/70 truncate sheet-enter"
          >
            {toastMessage}
          </div>
        )}

        {/* Cold-Boot Only Splash (< 800 ms) */}
        {showSplash && <SplashBoot onFinish={handleFinishSplash} />}
      </div>
    </div>
  );
}
