import { copyDiagnostic, diagnosticJson } from '../services/diagnostics';
import { SchedulerPanel } from './SchedulerPanel';
import { downloadArtifact } from '../services/workspace';
import { apiFetch, getBackendOrigin, setBackendOrigin, setAccessToken, saveVerifiedAccessToken, forgetAccessToken } from '../services/apiFetch';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ANDROID_TOOL_CATALOG, OVA_CORRIDOR_IMAGE } from '../data/seedData';
import {
  getAdvertisedCapabilities,
  subscribeBubbleLevel,
  type BubbleLevelSample,
  type CapabilitiesConfigMap,
  type CapabilityCategory,
  type CapabilityStatus,
  type DeviceCapabilityTool,
  type ToolResult,
} from '../services/device/capabilities';
import type {
  RelayConfig,
  RelayConnectionState,
  RelayLogEntry,
} from '../services/mcp/remoteRelay';
import {
  NATIVE_TELEMETRY_HOOKS,
  type RetentionDays,
  type TelemetryDigest,
  type TelemetrySettings,
  type TelemetrySourceId,
} from '../services/memory/telemetryStore';
import { runPython } from '../services/pythonBridge';
import type {
  AndroidPermissionState,
  ArtifactCategory,
  ArtifactItem,
  BackdropPreset,
  FieldToolId,
  McpServerConfig,
  ProviderConfig,
  SettingsTab,
  UiThemeSettings,
  VendorId,
} from '../types';
import { Icon } from './Icon';
import { ToggleSwitch } from './ToggleSwitch';

interface RightSettingsDrawerProps {
  globalPrompt: string;
  onUpdateGlobalPrompt: (value: string) => void;
  open: boolean;
  activeTab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
  onClose: () => void;
  providers: ProviderConfig[];
  onUpdateProvider: (id: VendorId, patch: Partial<ProviderConfig>) => void;
  mcpRelayTokenReady: boolean;
  mcpServers: McpServerConfig[];
  onToggleMcp: (id: string, enabled: boolean) => void;
  onAddMcp: (server: Omit<McpServerConfig, 'id'>) => void;
  relayConfig: RelayConfig;
  relayState: RelayConnectionState;
  relayDetail: string;
  relayLogs: RelayLogEntry[];
  onUpdateRelayUrl: (url: string) => void;
  onConnectRelay: () => void;
  onDisconnectRelay: () => void;
  onToggleKillSwitch: (engaged: boolean) => void;
  onTestRelayList: () => void;
  onTestRelayCall: () => void;
  capabilities: DeviceCapabilityTool[];
  capabilitiesConfig: CapabilitiesConfigMap;
  rescanningCapabilities: boolean;
  onRescanCapabilities: () => void;
  onUpdateCapabilityToggle: (
    id: string,
    patch: { enabled?: boolean; confirmBeforeRun?: boolean }
  ) => void;
  androidPermissions: Record<string, AndroidPermissionState>;
  onUpdateAndroidPerm: (toolId: string, patch: Partial<AndroidPermissionState>) => void;
  uiTheme: UiThemeSettings;
  onUpdateTheme: (patch: Partial<UiThemeSettings>) => void;
  artifacts: ArtifactItem[];
  onDeleteArtifact: (id: string) => void;
  onAddArtifact: (item: ArtifactItem) => void;
  onOpenFieldTool: (toolId: FieldToolId) => void;
  telemetrySettings: TelemetrySettings;
  telemetryDigest: TelemetryDigest;
  onUpdateTelemetrySettings: (patch: Partial<Omit<TelemetrySettings, 'sources'>>) => void;
  onUpdateTelemetrySource: (source: TelemetrySourceId, enabled: boolean) => void;
  onCaptureLocationSnapshot: () => void;
  onRefreshTelemetryDigest: () => void;
  onExportTelemetryJson: () => void;
  onWipeTelemetry: () => void;
  onReplayBoot: () => void;
  onToast: (msg: string) => void;
}

const TABS: Array<{ id: SettingsTab; label: string; icon: string }> = [
  { id: 'lockbox', label: 'Lockbox', icon: 'key' },
  { id: 'assistant', label: 'Assistant', icon: 'chat' },
  { id: 'accessibility', label: 'Accessibility', icon: 'accessibility_new' },
  { id: 'connectors', label: 'MCP', icon: 'hub' },
  { id: 'tools', label: 'Tools', icon: 'wrench' },
  { id: 'memory', label: 'Memory', icon: 'database' },
  { id: 'android', label: 'Sensors', icon: 'gauge' },
  { id: 'python', label: 'Python', icon: 'terminal' },
  { id: 'appearance', label: 'Theme', icon: 'wallpaper' },
  { id: 'library', label: 'Library', icon: 'perm_media' },
  { id: 'scheduler', label: 'Schedule', icon: 'calendar_month' },
];

const BACKDROP_PRESETS: Array<{ id: BackdropPreset; label: string }> = [
  { id: 'obsidian-nebula', label: 'Nebula' },
  { id: 'midnight-void', label: 'Void' },
  { id: 'ova-corridor', label: 'OVA' },
  { id: 'deep-indigo', label: 'Indigo' },
];

const CAPABILITY_CATEGORIES: Array<{ id: 'all' | CapabilityCategory; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'motion', label: 'Motion' },
  { id: 'location', label: 'Location' },
  { id: 'media', label: 'Media' },
  { id: 'system', label: 'System' },
  { id: 'native', label: 'Native' },
];

function getStatusMeta(status: CapabilityStatus): {
  dotClass: string;
  textClass: string;
  label: string;
} {
  switch (status) {
    case 'available':
      return { dotClass: 'bg-success', textClass: 'text-success', label: 'Available' };
    case 'needs_permission':
      return { dotClass: 'bg-warning', textClass: 'text-warning', label: 'Permission' };
    case 'native_only':
      return { dotClass: 'bg-secondary', textClass: 'text-secondary', label: 'Native Only' };
    default:
      return { dotClass: 'bg-outline', textClass: 'text-outline', label: 'Unavailable' };
  }
}

function getRelayStatusPill(state: RelayConnectionState): {
  dotClass: string;
  pillClass: string;
  label: string;
} {
  switch (state) {
    case 'connected':
      return {
        dotClass: 'bg-success',
        pillClass: 'bg-success/15 border-success/45 text-success',
        label: 'Connected',
      };
    case 'connecting':
      return {
        dotClass: 'bg-warning',
        pillClass: 'bg-warning/15 border-warning/45 text-warning',
        label: 'Connecting',
      };
    case 'killed':
      return {
        dotClass: 'bg-error',
        pillClass: 'bg-error-container/40 border-error/55 text-error',
        label: 'Killed',
      };
    case 'error':
      return {
        dotClass: 'bg-error',
        pillClass: 'bg-error-container/30 border-error/45 text-error',
        label: 'Error',
      };
    default:
      return {
        dotClass: 'bg-outline',
        pillClass: 'bg-surface-container-low border-outline-variant/60 text-on-surface-variant',
        label: 'Disconnected',
      };
  }
}

export function RightSettingsDrawer({
  open,
  activeTab,
  onSelectTab,
  onClose,
  providers,
  onUpdateProvider,
  mcpRelayTokenReady,
  mcpServers,
  onToggleMcp,
  onAddMcp,
  relayConfig,
  relayState,
  relayDetail,
  relayLogs,
  onUpdateRelayUrl,
  onConnectRelay,
  onDisconnectRelay,
  onToggleKillSwitch,
  onTestRelayList,
  onTestRelayCall,
  capabilities,
  capabilitiesConfig,
  rescanningCapabilities,
  onRescanCapabilities,
  onUpdateCapabilityToggle,
  androidPermissions,
  onUpdateAndroidPerm,
  uiTheme,
  onUpdateTheme,
  artifacts,
  onDeleteArtifact,
  onAddArtifact,
  onOpenFieldTool,
  telemetrySettings,
  telemetryDigest,
  onUpdateTelemetrySettings,
  onUpdateTelemetrySource,
  onCaptureLocationSnapshot,
  onRefreshTelemetryDigest,
  onExportTelemetryJson,
  onWipeTelemetry,
  onReplayBoot,
  onToast,
  globalPrompt,
  onUpdateGlobalPrompt,
}: RightSettingsDrawerProps) {
  const [expandedProvider, setExpandedProvider] = useState<VendorId>('nvidia');
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [backendInput, setBackendInput] = useState(() => getBackendOrigin());
  const [codeInput, setCodeInput] = useState('');
  const [backendStatus, setBackendStatus] = useState('Not checked');
  const [checkingBackend, setCheckingBackend] = useState(false);
  const [backendReady, setBackendReady] = useState(false);
  const [deviceProviderKey,setDeviceProviderKey] = useState('');
  const [deviceProvider,setDeviceProvider] = useState<'nvidia'|'groq'>('nvidia');
  const [deviceProviderStatus,setDeviceProviderStatus] = useState('');
  const [deviceProviderRevision,setDeviceProviderRevision] = useState(0);
  const [nativePingDetails,setNativePingDetails] = useState<Record<string,string>>({});
  const [voiceKey, setVoiceKey] = useState('');
  const [voiceConfigured, setVoiceConfigured] = useState(() => window.AetherNative?.hasGroqVoiceKey?.() ?? false);
  const [voiceStatus, setVoiceStatus] = useState('');
  const saveVoiceKey = () => {
    const saved = window.AetherNative?.saveGroqVoiceKey?.(voiceKey.trim()) ?? false;
    setVoiceKey('');
    setVoiceConfigured(window.AetherNative?.hasGroqVoiceKey?.() ?? false);
    setVoiceStatus(saved ? 'Saved securely. Record a voice message to verify.' : 'Could not save the key.');
  };

  const [localWakeBusy, setLocalWakeBusy] = useState(false);
  const [localWakeStatus, setLocalWakeStatus] = useState('');
  const checkBackend = async () => {
    setCheckingBackend(true); setBackendReady(false);
    try {
      if (backendInput.trim()) setBackendOrigin(backendInput);
      if (codeInput) { setAccessToken(codeInput); setCodeInput(''); }
      const res = await apiFetch('/api/health', { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(res.status === 401 ? 'Access code required or incorrect' : `Backend HTTP ${res.status}`);
      const data = await res.json();
      if (data.ok !== true || !data.providers) throw new Error('Not an Aether backend');
      setBackendReady(true); setBackendStatus(saveVerifiedAccessToken() ? 'Connected — access saved securely on this device' : 'Connected — configuration verified');
    } catch (error) {
      setBackendStatus(error instanceof Error ? error.message : 'Connection failed');
    } finally { setCheckingBackend(false); }
  };
  const [addMcpOpen, setAddMcpOpen] = useState(false);
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('wss://');
  const [mcpTransport, setMcpTransport] = useState<'stdio' | 'sse' | 'http'>('sse');
  const [mcpTools, setMcpTools] = useState(6);
  const [confirmWipeLog, setConfirmWipeLog] = useState(false);

  const [capCategory, setCapCategory] = useState<'all' | CapabilityCategory>('all');
  const [testingCapId, setTestingCapId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ToolResult>>({});
  const [liveBubbleActive, setLiveBubbleActive] = useState(false);
  const [bubbleSample, setBubbleSample] = useState<BubbleLevelSample>({
    pitch: 0,
    roll: 0,
    live: false,
  });

  const [pyCode, setPyCode] = useState(
    'import matplotlib.pyplot as plt\nprint("Wakelock median: 14.2 mAh")'
  );
  const [pyOutput, setPyOutput] = useState('Execute a test to verify desktop sandbox availability.');

  const [artFilter, setArtFilter] = useState<ArtifactCategory>('all');
  const [previewArtifact, setPreviewArtifact] = useState<ArtifactItem | null>(null);
  const [dragX, setDragX] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const backdropFileRef = useRef<HTMLInputElement | null>(null);


  // Live Bubble Level subscription while preview is open
  useEffect(() => {
    if (!open || activeTab !== 'android' || !liveBubbleActive) return;
    return subscribeBubbleLevel((sample) => {
      setBubbleSample(sample);
    });
  }, [open, activeTab, liveBubbleActive]);

  const advertisedCount = useMemo(
    () => getAdvertisedCapabilities(capabilities, capabilitiesConfig).length,
    [capabilities, capabilitiesConfig]
  );

  const filteredCapabilities = useMemo(() => {
    if (capCategory === 'all') return capabilities;
    return capabilities.filter((c) => c.category === capCategory);
  }, [capabilities, capCategory]);

  const filteredArtifacts = useMemo(() => {
    if (artFilter === 'all') return artifacts;
    if (artFilter === 'image') {
      return artifacts.filter((a) => a.type === 'image' || a.type === 'gif');
    }
    return artifacts.filter((a) => a.type === artFilter);
  }, [artifacts, artFilter]);

  if (!open) return null;

  const relayPill = getRelayStatusPill(relayState);

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
    setDragX(0);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    const t = e.touches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      setDragX(dx);
    }
  };

  const handleTouchEnd = () => {
    if (dragX > 64) {
      setDragX(0);
      onClose();
    } else {
      setDragX(0);
    }
    touchStartRef.current = null;
  };

  const handleTestCapability = async (tool: DeviceCapabilityTool) => {
    if (tool.id === 'bubble_level') {
      setLiveBubbleActive((prev) => !prev);
    }
    setTestingCapId(tool.id);
    try {
      const result = await tool.read();
      setTestResults((prev) => ({ ...prev, [tool.id]: result }));
      onToast(`${tool.name}: ${result.summary}`);
    } finally {
      setTestingCapId(null);
    }
  };

  const wakeLocal = async () => {
    setLocalWakeBusy(true); setLocalWakeStatus('Requesting desktop model startup…');
    try {
      const response = await apiFetch('/api/local/wake', {method:'POST', signal:AbortSignal.timeout(12000)});
      let data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Wake failed');
      for (let i=0; i<25; i++) {
        if (data.ready) { setLocalWakeStatus('Heretic ready'); onUpdateProvider('custom',{status:'ready'}); return; }
        if (data.state === 'failed') throw new Error('Desktop model service failed to start');
        setLocalWakeStatus('Loading Heretic on HP OMEN…');
        await new Promise(resolve => setTimeout(resolve,2000));
        const poll = await apiFetch('/api/local/status',{signal:AbortSignal.timeout(8000)});
        if (!poll.ok) throw new Error('Unable to check model status');
        data = await poll.json();
      }
      setLocalWakeStatus('Still loading; check configuration again shortly.');
    } catch(e) { setLocalWakeStatus(e instanceof Error ? e.message : 'Wake failed'); }
    finally { setLocalWakeBusy(false); }
  };

  const handlePing = async (provider: ProviderConfig) => {
    setPingingId(provider.id);
    try {
      const native = window.AetherNative;
      if ((provider.id === 'groq' || provider.id === 'nvidia') && native?.startDeviceProviderCheck && native.pollDeviceProviderCheck) {
        const id = native.startDeviceProviderCheck(provider.id, provider.defaultModel);
        if (!id) throw new Error('Selected device model is not supported.');
        const started = Date.now();
        while (Date.now() - started < 45000) {
          const result = JSON.parse(native.pollDeviceProviderCheck(id)) as {pending?: boolean; ok?:boolean; message?:string; latencyMs?:number};
          if (!result.pending) {
            const message = result.message || 'Device provider check failed';
            setNativePingDetails(prev => ({...prev,[provider.id]:message}));
            onUpdateProvider(provider.id, {status:result.ok?'ready':'warning',latencyMs:result.latencyMs});
            onToast(provider.name + ': ' + message);
            return;
          }
          await new Promise(resolve => setTimeout(resolve,200));
        }
        throw new Error('Device provider check timed out');
      }
      const res = await apiFetch('/api/ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: provider.id,
          model: provider.defaultModel,
          customBaseUrl: provider.endpoint,
        }),
      });
      const data = await res.json();
      onUpdateProvider(provider.id, {
        latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : provider.latencyMs,
        status: res.ok ? 'ready' : 'warning',
      });
      onToast(res.ok ? `${provider.name} configured (not inference-tested)` : data.error || 'Ping failed');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Network error during provider ping';
      setNativePingDetails(prev => ({...prev,[provider.id]:message}));
      onUpdateProvider(provider.id,{status:'warning'});
      onToast(message);
    } finally {
      setPingingId(null);
    }
  };

  const handleRunPythonTest = async () => {
    const res = await runPython(pyCode);
    setPyOutput(`${res.stdout}\n${res.stderr}\n[exit ${res.exitCode} · ${res.durationMs}ms · ${res.backend}]`);
    if (res.generatedArtifact) {
      onAddArtifact({
        id: `art-${Date.now()}`,
        type: res.generatedArtifact.type,
        filename: res.generatedArtifact.filename,
        threadId: 'sandbox',
        project: 'Python Sandbox',
        createdAt: 'Just now',
        uri: `aether://artifacts/${res.generatedArtifact.filename}`,
        subtitle: res.generatedArtifact.summary,
        previewContent: `${pyCode}\n\n# stdout\n${res.stdout}`,
        mimeType: 'text/plain',
      });
      onToast(`Saved ${res.generatedArtifact.filename} to Artifacts Library`);
    }
  };

  const handleBackdropUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string' && reader.result.startsWith('data:image/')) {
        onUpdateTheme({ backdropId: 'custom', customBackdropUri: reader.result });
        onToast(`Applied backdrop ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDownloadArtifact = (item: ArtifactItem) => {
    void downloadArtifact(item).catch(()=>onToast('File unavailable'));
  };

  // Clamp bubble indicator offset to [-42, +42] percent for the live spirit level bar
  const bubbleOffsetPct = Math.max(-42, Math.min(42, bubbleSample.roll * 1.4));
  const isLevel = Math.abs(bubbleSample.pitch) <= 1.5 && Math.abs(bubbleSample.roll) <= 1.5;

  return (
    <div
      className="absolute inset-0 z-40 flex justify-end fade-enter"
      role="dialog"
      aria-modal="true"
      aria-label="Aether Deck Right Settings Drawer"
    >
      <button
        type="button"
        aria-label="Close settings drawer"
        onClick={onClose}
        className="flex-1 min-w-0 bg-obsidian/70 backdrop-blur-sm cursor-pointer"
      />

      <aside
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={dragX > 0 ? { transform: `translateX(${dragX}px)` } : undefined}
        className="relative z-20 w-full max-w-[400px] min-w-0 h-full bg-surface/96 backdrop-blur-2xl border-l border-outline-variant/70 flex flex-col shadow-2xl shadow-obsidian/90 transition-transform duration-150 aether-glass"
      >
        {/* Drawer Header + 6 Section Tabs */}
        <header className="px-gutter-md pt-safe pb-gutter-sm border-b border-outline-variant/50 bg-obsidian/75 flex flex-col gap-gutter-sm shrink-0">
          <div className="flex items-center justify-between gap-gutter-sm">
            <div className="flex items-center gap-gutter-sm min-w-0">
              <Icon name="settings" className="text-title-md text-primary shrink-0" />
              <h2 className="font-headline text-headline-md text-on-surface break-words">
                Deck Settings
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close right settings drawer"
              className="min-w-[44px] min-h-[44px] shrink-0 rounded-full bg-surface-container-low/80 border border-outline-variant/60 flex items-center justify-center text-on-surface-variant active:scale-95 transition-transform cursor-pointer"
            >
              <Icon name="close" className="text-title-md" />
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Settings modules"
            className="flex flex-wrap justify-center items-center gap-1 pb-1"
          >
            {TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => onSelectTab(tab.id)}
                  className={`shrink-0 min-h-[44px] inline-flex items-center gap-1.5 px-2 rounded-full font-label text-label-sm transition-colors cursor-pointer whitespace-nowrap ${
                    selected
                      ? 'font-semibold bg-gradient-to-r from-sapphire to-amethyst text-obsidian'
                      : 'bg-surface-container-low/90 border border-outline-variant/60 text-on-surface-variant'
                  }`}
                >
                  <Icon name={tab.icon} className="text-body-md" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </header>

        {/* Scrollable Panel Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-gutter-md py-gutter-md pb-safe flex flex-col gap-gutter-md">
          {activeTab === 'assistant' && <section className="flex flex-col gap-3 min-w-0">
            <h3 className="font-title text-title-md">Universal system prompt</h3>
            <p className="text-body-sm text-on-surface-variant">Applies to every conversation and the Android Assistant overlay, alongside any project instructions. Changes are saved on this device.</p>
            <textarea aria-label="Universal system prompt" value={globalPrompt} onChange={e => onUpdateGlobalPrompt(e.target.value)} className="min-h-[240px] w-full rounded-md bg-surface-container-lowest border border-outline-variant p-3 text-base resize-y" placeholder="Tell Aether how to behave across all projects…" />
            <p className="text-body-sm text-outline">{globalPrompt.length} characters</p>
          </section>}
          {/* 1. API LOCKBOX */}
          {activeTab === 'lockbox' && (
            <>
              <section className="flex flex-col gap-3 rounded-md border border-outline-variant/60 p-3 min-w-0">
                <h3 className="text-center font-title text-title-md">Backend &amp; credentials</h3>
                <p className="text-center text-body-sm text-on-surface-variant">Optional legacy backend for desktop-only features. Use the device keyring below for independent cloud inference.</p>
                <label className="flex flex-col gap-1 min-w-0">
                  <span className="font-label text-label-md text-center">HTTPS backend address</span>
                  <input type="url" value={backendInput} onChange={e => { setBackendInput(e.target.value); setBackendReady(false); setBackendStatus('Not checked'); }}
                    placeholder="https://your-server.example" autoCapitalize="none" spellCheck={false}
                    className="w-full min-w-0 rounded-DEFAULT border border-outline-variant bg-surface-container-lowest p-3 text-base" />
                </label>
                <label className="flex flex-col gap-1 min-w-0">
                  <span className="font-label text-label-md text-center">Server access code (not API key)</span>
                  <input type="password" value={codeInput} onChange={e => setCodeInput(e.target.value)} autoComplete="off"
                    placeholder="Enter your desktop access code" className="w-full min-w-0 rounded-DEFAULT border border-outline-variant bg-surface-container-lowest p-3 text-base" />
                </label>
                <button type="button" disabled={checkingBackend} onClick={() => void checkBackend()} className="min-h-[44px] rounded-full border border-sapphire/50 text-primary font-label text-center disabled:opacity-50">{checkingBackend ? 'Checking…' : 'Save & check connection'}</button>
                <button type="button" onClick={() => { forgetAccessToken(); setBackendReady(false); setBackendStatus('Access forgotten'); }} className="min-h-[44px] text-center text-body-sm text-on-surface-variant">Forget saved access</button>
                <p role="status" className={`text-center text-body-sm break-words ${backendReady ? 'text-success' : 'text-on-surface-variant'}`}>{backendStatus}</p>
              </section>
              {window.AetherNative?.saveDeviceProviderKey && <section className="flex flex-col gap-3 rounded-md border border-outline-variant/60 p-3 min-w-0">
                <h3 className="font-title text-title-md">Device keyring · independent inference</h3>
                <p className="text-body-sm text-on-surface-variant">Use your own NVIDIA or Groq key directly from the phone, even when the laptop is off. Keys stay encrypted by Android Keystore. No automatic provider switching.</p>
                <label className="flex flex-col gap-1">Provider
                  <select value={deviceProvider} onChange={e=>{setDeviceProvider(e.target.value as 'nvidia'|'groq');setDeviceProviderKey('');setDeviceProviderStatus('');}} className="rounded-md bg-surface-container-lowest p-3">
                    <option value="nvidia">NVIDIA NIM</option><option value="groq">Groq</option>
                  </select>
                </label>
                <p key={deviceProviderRevision} role="status" className="text-body-sm">{window.AetherNative.hasDeviceProviderKey?.(deviceProvider)?'Device key stored (not yet network-verified)':'No device key stored'}</p>
                <input type="password" autoComplete="off" spellCheck={false} value={deviceProviderKey} onChange={e=>setDeviceProviderKey(e.target.value)} placeholder="Enter provider API key" className="w-full rounded-md border border-outline-variant bg-surface-container-lowest p-3"/>
                <button type="button" disabled={!deviceProviderKey.trim()} className="min-h-[44px] rounded-full border border-sapphire/50 text-primary disabled:opacity-40" onClick={()=>{const ok=window.AetherNative?.saveDeviceProviderKey?.(deviceProvider,deviceProviderKey);setDeviceProviderKey('');setDeviceProviderStatus(ok?'Saved securely. Send a chat message to verify.':'Could not save key.');setDeviceProviderRevision(x=>x+1);window.dispatchEvent(new Event('aether-auth-changed'));}}>Save device key</button>
                <button type="button" className="min-h-[44px] text-error" onClick={()=>{window.AetherNative?.clearDeviceProviderKey?.(deviceProvider);setDeviceProviderKey('');setDeviceProviderRevision(x=>x+1);setDeviceProviderStatus('Device key removed.');window.dispatchEvent(new Event('aether-auth-changed'));}}>Forget selected device key</button>
                <p role="status" className="text-body-sm">{deviceProviderStatus}</p>
              </section>}
              <section className="flex flex-col gap-gutter-sm min-w-0">
                <h3 className="font-title text-title-md text-on-surface">
                  Provider Adapters
                </h3>
                {providers.map((provider) => {
                  const isOpen = expandedProvider === provider.id;
                  const dotColor =
                    provider.status === 'ready'
                      ? 'bg-success'
                      : provider.status === 'warning'
                      ? 'bg-warning'
                      : 'bg-outline';
                  return (
                    <article
                      key={provider.id}
                      className={`rounded-md bg-surface/75 border transition-colors ${
                        isOpen ? 'border-sapphire/60' : 'border-outline-variant/60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setExpandedProvider(isOpen ? ('' as VendorId) : provider.id)}
                        className="w-full min-h-[56px] px-gutter-md py-2.5 flex items-center justify-between gap-gutter-sm text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-gutter-sm min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
                          <div className="min-w-0">
                            <div className="font-title text-label-lg text-on-surface truncate">
                              {provider.name}
                            </div>
                            <div className="font-mono text-mono-sm text-on-surface-variant break-all">
                              {provider.defaultModel}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {provider.latencyMs !== undefined && (
                            <span className="font-mono text-mono-sm text-electric-blue tabular-nums">
                              {provider.latencyMs}ms
                            </span>
                          )}
                          <Icon
                            name={isOpen ? 'expand_less' : 'expand_more'}
                            className="text-title-md text-outline"
                          />
                        </div>
                      </button>

                      {isOpen && (
                        <div className="px-gutter-md pb-gutter-md pt-gutter-sm border-t border-outline-variant/40 flex flex-col gap-gutter-sm">
                          <div className="p-gutter-sm rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/50 flex items-center gap-gutter-sm min-w-0">
                            <Icon name="verified_user" className="text-body-lg text-primary shrink-0" />
                            <span className="font-mono text-mono-sm text-on-surface-variant break-all">
                              Backend environment: <span className="text-primary">{provider.serverEnvVar}</span>
                            </span>
                          </div>

                          {provider.id === 'custom' && (
                            <label className="flex flex-col gap-gutter-xs">
                              <span className="font-label text-label-md text-on-surface-variant">
                                Server-configured HTTPS Base URL
                              </span>
                              <input
                                type="url"
                                value={provider.endpoint ?? ''}
                                readOnly
                                onChange={(e) =>
                                  onUpdateProvider('custom', { endpoint: e.target.value })
                                }
                                placeholder="https://api.example.com/v1"
                                className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 px-3 py-2 font-mono text-base text-on-surface focus:border-sapphire focus:ring-1 focus:ring-sapphire focus:outline-none"
                              />
                            </label>
                          )}

                          <label className="flex flex-col gap-gutter-xs">
                            <span className="font-label text-label-md text-on-surface-variant">
                              Default Model
                            </span>
                            <select
                              value={provider.defaultModel}
                              onChange={(e) =>
                                onUpdateProvider(provider.id, { defaultModel: e.target.value })
                              }
                              className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 px-3 py-2 font-mono text-base text-on-surface focus:border-sapphire focus:ring-1 focus:ring-sapphire focus:outline-none"
                            >
                              {provider.models.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          </label>

                          {provider.id === 'custom' && <>
                            <button type="button" disabled={localWakeBusy} onClick={() => void wakeLocal()} className="min-h-[44px] rounded-full border border-sapphire/50 text-primary font-label">{localWakeBusy ? 'Starting…' : 'Wake Heretic'}</button>
                            <p role="status" className="text-center text-body-sm break-words">{localWakeStatus || 'Starts only the dedicated model service on your laptop.'}</p>
                          </>}
                          <div className="flex items-center justify-between gap-gutter-sm pt-1">
                            <button
                              type="button"
                              disabled={pingingId === provider.id}
                              onClick={() => void handlePing(provider)}
                              className="min-h-[44px] inline-flex items-center gap-gutter-xs px-gutter-md rounded-full bg-surface-container-low border border-sapphire/50 text-primary active:scale-95 transition-transform disabled:opacity-50 cursor-pointer"
                            >
                              <Icon name="network_check" className="text-body-md" />
                              <span className="font-label text-label-md">
                                {pingingId === provider.id ? 'Testing...' : 'Check configuration'}
                              </span>
                            </button>
                            <span className="font-mono text-mono-sm text-outline truncate">
                              {provider.id === 'google'
                                ? 'Interactions'
                                : provider.id === 'openai'
                                ? 'Responses'
                                : provider.id === 'anthropic'
                                ? 'Messages'
                                : 'OpenAI API'}
                            </span>
                          </div>
                          {nativePingDetails[provider.id] && <p role="status" className="text-body-sm text-on-surface-variant break-words">{nativePingDetails[provider.id]}</p>}
                          {provider.id === 'groq' && window.AetherNative?.hasGroqVoiceKey?.() &&
                            !window.AetherNative?.hasDeviceProviderKey?.('groq') && window.AetherNative?.reuseGroqVoiceKeyForInference && (
                              <button type="button" className="min-h-[44px] rounded-full border border-sapphire/50 text-primary font-label"
                                onClick={() => {
                                  if (window.AetherNative?.reuseGroqVoiceKeyForInference?.()) {
                                    setDeviceProviderRevision(prev => prev + 1);
                                    onToast('Saved Groq voice credential for chat in Android Keystore');
                                    void handlePing(provider);
                                  } else onToast('Could not reuse Groq voice credential');
                                }}>Use saved Groq voice key for chat</button>
                            )}


                        </div>
                      )}
                    </article>
                  );
                })}
              </section>

              <section className="flex flex-col gap-gutter-sm">
                <h3 className="font-title text-title-md text-on-surface">
                  Remote MCP Relay Bearer
                </h3>
                <div className="p-gutter-md rounded-md bg-surface/75 border border-outline-variant/60 flex flex-col gap-gutter-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          mcpRelayTokenReady ? 'bg-success' : 'bg-warning'
                        }`}
                      />
                      <span className="font-title text-label-lg text-on-surface truncate">
                        Relay Auth Token
                      </span>
                    </div>
                    <span
                      className={`font-mono text-mono-sm shrink-0 ${
                        mcpRelayTokenReady ? 'text-success' : 'text-warning'
                      }`}
                    >
                      {mcpRelayTokenReady ? 'Configured' : 'Not verified'}
                    </span>
                  </div>
                  <p className="font-mono text-mono-sm text-outline break-all">
                    Env: <span className="text-primary">MCP_RELAY_BEARER_TOKEN</span> · short-lived signed handshake via /api/mcp/relay-session
                  </p>
                </div>
              </section>

              <section className="flex flex-col gap-3 rounded-md border border-outline-variant/60 p-3 min-w-0">
                <h3 className="font-title text-title-md">Voice transcription</h3>
                {window.AetherNative?.saveGroqVoiceKey ? <>
                  <p className="text-body-sm text-on-surface-variant">Groq Whisper Large v3 Turbo connects directly from your phone. Audio is sent to Groq, not HP OMEN. Use a key from your free Groq account.</p>
                  <p role="status" className={voiceConfigured ? 'text-success' : 'text-outline'}>{voiceConfigured ? 'Device Groq key stored' : 'Device Groq key not configured'}</p>
                  <label className="flex flex-col gap-1">
                    Groq voice API key
                    <input type="password" value={voiceKey} onChange={e => setVoiceKey(e.target.value)} autoComplete="off" spellCheck={false} placeholder="Enter Groq API key" className="w-full rounded-md border border-outline-variant bg-surface-container-lowest p-3 text-base" />
                  </label>
                  <button type="button" disabled={!voiceKey.trim()} onClick={saveVoiceKey} className="min-h-[44px] rounded-full border border-sapphire/50 text-primary disabled:opacity-40">Save device voice key</button>
                  {voiceConfigured && <button type="button" onClick={() => {window.AetherNative?.clearGroqVoiceKey?.();setVoiceConfigured(false);setVoiceStatus('Device voice key removed');}} className="min-h-[44px] text-error">Forget device voice key</button>}
                  <p role="status" className="text-body-sm">{voiceStatus}</p>
                  <p className="text-body-sm text-outline">Without a device key, voice uses the existing desktop transcription path. A direct Groq failure is reported rather than silently forwarded.</p>
                </> : <p className="text-body-sm text-outline">Direct Groq key storage is available in the Android APK. Browser voice uses the existing desktop transcription path.</p>}
              </section>
            </>
          )}

          {/* 2. MCP CONNECTORS + REMOTE MCP RELAY */}
          {activeTab === 'connectors' && (
            <div className="flex flex-col gap-gutter-lg">
              {/* Remote MCP Relay Adapter Card */}
              <section className="p-gutter-md rounded-md bg-surface/80 border border-sapphire/50 flex flex-col gap-gutter-sm max-w-full">
                <header className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon name="radio" className="text-title-md text-primary shrink-0" />
                    <h3 className="font-title text-title-md text-on-surface truncate">
                      Remote MCP Relay
                    </h3>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-mono text-mono-sm shrink-0 ${relayPill.pillClass}`}
                  >
                    <span className={`w-2 h-2 rounded-full ${relayPill.dotClass}`} />
                    <span>{relayPill.label}</span>
                  </span>
                </header>

                <p className="font-mono text-mono-sm text-on-surface-variant break-words">
                  {relayDetail || `Outbound WSS bridge · ${advertisedCount} tools advertised`}
                </p>

                {/* Prominent One-Tap Disconnect / Kill Switch */}
                <button
                  type="button"
                  onClick={() => onToggleKillSwitch(!relayConfig.killSwitchEngaged)}
                  aria-pressed={relayConfig.killSwitchEngaged}
                  className={`w-full min-h-[48px] px-gutter-md rounded-DEFAULT border flex items-center justify-between gap-2 transition-colors active:scale-[0.99] cursor-pointer ${
                    relayConfig.killSwitchEngaged
                      ? 'bg-error-container/60 border-error text-on-error-container'
                      : 'bg-error-container/20 border-error/45 text-error'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon name="power_off" className="text-title-md shrink-0" />
                    <span className="font-label text-label-lg font-semibold truncate">
                      {relayConfig.killSwitchEngaged
                        ? 'Kill Switch Engaged · Tap to Disarm'
                        : 'Disconnect / Kill Switch'}
                    </span>
                  </div>
                  <span className="font-mono text-mono-sm shrink-0">
                    {relayConfig.killSwitchEngaged ? 'ON' : 'ARMED'}
                  </span>
                </button>

                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Remote HTTPS / WSS Worker Endpoint
                  </span>
                  <input
                    type="url"
                    value={relayConfig.endpointUrl}
                    onChange={(e) => onUpdateRelayUrl(e.target.value)}
                    placeholder="https://aether-relay.workers.dev/mcp"
                    className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 px-3 py-2 font-mono text-base text-on-surface focus:border-sapphire focus:outline-none"
                  />
                </label>

                <div className="flex items-center justify-between gap-2 text-mono-sm font-mono">
                  <span className="text-outline truncate">
                    Bearer: {mcpRelayTokenReady ? 'Lockbox Ready' : 'Set MCP_RELAY_BEARER_TOKEN'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectTab('lockbox')}
                    className="min-h-[44px] px-2 text-primary shrink-0 cursor-pointer"
                  >
                    Lockbox →
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {relayState === 'connected' || relayState === 'connecting' ? (
                    <button
                      type="button"
                      onClick={onDisconnectRelay}
                      className="min-h-[44px] rounded-DEFAULT bg-surface-container-low border border-outline-variant/70 text-on-surface font-label text-label-md active:scale-95 transition-transform cursor-pointer"
                    >
                      Disconnect
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={relayConfig.killSwitchEngaged}
                      onClick={onConnectRelay}
                      className="min-h-[44px] rounded-DEFAULT bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold disabled:opacity-40 active:scale-95 transition-transform cursor-pointer"
                    >
                      Connect WSS
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={relayConfig.killSwitchEngaged}
                    onClick={onTestRelayList}
                    className="min-h-[44px] rounded-DEFAULT bg-surface-container-low border border-sapphire/45 text-primary font-mono text-mono-sm disabled:opacity-40 active:scale-95 transition-transform cursor-pointer"
                  >
                    Test tools/list
                  </button>
                </div>

                <button
                  type="button"
                  disabled={relayConfig.killSwitchEngaged}
                  onClick={onTestRelayCall}
                  className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 text-on-surface-variant font-mono text-mono-sm disabled:opacity-40 active:scale-[0.99] transition-transform cursor-pointer"
                >
                  Simulate Incoming tools/call ({advertisedCount} ready)
                </button>

                {relayLogs.length > 0 && (
                  <div className="max-w-full overflow-x-auto p-2.5 rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/40 flex flex-col gap-1">
                    {relayLogs.slice(0, 4).map((entry) => (
                      <div
                        key={entry.id}
                        className="font-mono text-mono-sm text-on-surface-variant break-words"
                      >
                        <span className="text-electric-blue">{entry.time}</span>{' '}
                        <span className="text-secondary">[{entry.method}]</span>{' '}
                        <span>{entry.summary}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Standard Local / Mesh MCP Endpoints */}
              <section className="flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between gap-gutter-sm">
                  <h3 className="font-title text-title-md text-on-surface">MCP Endpoints</h3>
                  <button
                    type="button"
                    onClick={() => setAddMcpOpen((prev) => !prev)}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-gutter-md rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold active:scale-95 transition-transform cursor-pointer"
                  >
                    <Icon name={addMcpOpen ? 'close' : 'add'} className="text-body-md" />
                    <span>{addMcpOpen ? 'Cancel' : 'Add'}</span>
                  </button>
                </div>

                {addMcpOpen && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!mcpName.trim() || !mcpUrl.trim()) return;
                      onAddMcp({
                        name: mcpName.trim(),
                        url: mcpUrl.trim(),
                        transport: mcpTransport,
                        enabled: true,
                        lastStatus: 'disconnected',
                        toolCount: 0,
                      });
                      setMcpName('');
                      setMcpUrl('wss://');
                      setAddMcpOpen(false);
                    }}
                    className="p-gutter-md rounded-md bg-surface-container-low/90 border border-sapphire/60 flex flex-col gap-gutter-sm"
                  >
                    <input
                      type="text"
                      required
                      value={mcpName}
                      onChange={(e) => setMcpName(e.target.value)}
                      placeholder="Server name (e.g. Termux Bridge)"
                      className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 px-3 py-2 font-body text-base text-on-surface focus:border-sapphire focus:outline-none"
                    />
                    <input
                      type="text"
                      required
                      value={mcpUrl}
                      onChange={(e) => setMcpUrl(e.target.value)}
                      placeholder="wss://tailnet-node:8443/sse"
                      className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 px-3 py-2 font-mono text-base text-on-surface focus:border-sapphire focus:outline-none"
                    />
                    <div className="grid grid-cols-2 gap-gutter-sm">
                      <select
                        value={mcpTransport}
                        onChange={(e) => setMcpTransport(e.target.value as 'stdio' | 'sse' | 'http')}
                        className="min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 px-3 py-2 font-mono text-base text-on-surface"
                      >
                        <option value="stdio">stdio</option>
                        <option value="sse">sse</option>
                        <option value="http">http</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={64}
                        value={mcpTools}
                        onChange={(e) => setMcpTools(Number(e.target.value))}
                        className="min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 px-3 py-2 font-mono text-base text-on-surface"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] self-end px-gutter-md rounded-full bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold cursor-pointer"
                    >
                      Save Endpoint
                    </button>
                  </form>
                )}

                {mcpServers.map((ep) => {
                  const dotColor = !ep.enabled
                    ? 'bg-error'
                    : ep.lastStatus === 'connected'
                    ? 'bg-success'
                    : 'bg-warning';
                  return (
                    <article
                      key={ep.id}
                      className="p-gutter-md rounded-md bg-surface/75 border border-outline-variant/60 flex items-center justify-between gap-gutter-sm max-w-full"
                    >
                      <div className="min-w-0 flex flex-col gap-1">
                        <div className="flex items-center gap-gutter-xs min-w-0">
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${dotColor}`} />
                          <span className="font-title text-label-lg text-on-surface truncate">
                            {ep.name}
                          </span>
                        </div>
                        <span className="font-mono text-mono-sm text-primary tabular-nums">
                          {ep.managedByMother ? (ep.registryStatus ?? 'Unknown') : `Saved configuration · ${ep.transport}`}
                        </span>
                        <span className="font-mono text-mono-sm text-outline break-all">
                          {ep.url}
                        </span>
                      </div>
                      {ep.managedByMother ? <span className="text-xs text-outline">{ep.enabled ? 'Enabled' : 'Disabled'}</span> : <ToggleSwitch
                        checked={ep.enabled}
                        onChange={(next) => onToggleMcp(ep.id, next)}
                        ariaLabel={`Toggle ${ep.name}`}
                      />}
                    </article>
                  );
                })}
              </section>
            </div>
          )}

          {/* 2B. FIELD TOOLS (Everyday Utilities) */}
          {activeTab === 'scheduler' && <SchedulerPanel />}
          {activeTab === 'tools' && (
            <section className="flex flex-col gap-gutter-md">
              <header className="flex flex-col gap-0.5">
                <h3 className="font-title text-title-md text-on-surface">Field Tools</h3>
                <p className="font-body text-body-sm text-on-surface-variant">
                  Local-first everyday utilities callable from chat tool chips or right here.
                </p>
              </header>

              <div className="flex flex-col gap-gutter-sm">
                {(
                  [
                    {
                      id: 'bubble_level' as FieldToolId,
                      title: '2D Surface Bubble Level',
                      icon: 'gauge',
                      accent: 'text-primary',
                      meta: 'SVG bullseye · Zero/Calibrate · Hold · ±0.5° haptic',
                    },
                    {
                      id: 'ocr_reader' as FieldToolId,
                      title: 'OCR Reader',
                      icon: 'scan_text',
                      accent: 'text-secondary',
                      meta: 'Rear camera or upload · lazy Tesseract.js · Artifact export',
                    },
                    {
                      id: 'qr_scanner' as FieldToolId,
                      title: 'QR & Barcode Scanner',
                      icon: 'qr_code',
                      accent: 'text-electric-blue',
                      meta: 'Native BarcodeDetector · jsQR fallback · Safe link guard',
                    },
                  ] as const
                ).map((item) => (
                  <article
                    key={item.id}
                    className="p-gutter-md rounded-md bg-surface/80 border border-outline-variant/60 flex flex-col gap-gutter-sm max-w-full"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded-DEFAULT bg-surface-container-lowest/90 border border-sapphire/40 flex items-center justify-center shrink-0">
                          <Icon name={item.icon} className={`text-title-md ${item.accent}`} />
                        </div>
                        <div className="min-w-0">
                          <div className="font-title text-label-lg text-on-surface truncate">
                            {item.title}
                          </div>
                          <div className="font-mono text-mono-sm text-on-surface-variant break-words">
                            {item.meta}
                          </div>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenFieldTool(item.id)}
                      className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
                    >
                      <Icon name="open_in_new" className="text-body-md" />
                      <span>Open {item.title}</span>
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}

          {/* 2C. TELEMETRY & PATTERN MEMORY (Opt-In IndexedDB) */}
          {activeTab === 'memory' && (
            <section className="flex flex-col gap-gutter-md max-w-full">
              <article className="p-gutter-md rounded-md bg-surface/80 border border-sapphire/50 flex flex-col gap-gutter-md max-w-full">
                <header className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Icon name="database" className="text-title-md text-primary shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-title text-title-md text-on-surface truncate">
                        Telemetry &amp; Memory
                      </h3>
                      <p className="font-mono text-mono-sm text-outline truncate">
                        IndexedDB only · never auto-sent
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full font-mono text-mono-sm shrink-0 border ${
                      telemetrySettings.paused
                        ? 'bg-warning/15 border-warning/45 text-warning'
                        : 'bg-surface-container-low border-outline-variant/60 text-electric-blue'
                    }`}
                  >
                    {telemetrySettings.paused ? 'PAUSED' : `${telemetryDigest.totalEvents} ev`}
                  </span>
                </header>

                {/* Pause All Master Switch */}
                <div className="p-gutter-sm rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-label text-label-lg text-on-surface">Pause All</div>
                    <div className="font-body text-body-sm text-on-surface-variant">
                      Halts all local event recording immediately.
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={telemetrySettings.paused}
                    onChange={(paused) => onUpdateTelemetrySettings({ paused })}
                    ariaLabel="Pause all local telemetry"
                  />
                </div>

                {/* Attach Digest to Chat Toggle */}
                <div className="p-gutter-sm rounded-DEFAULT bg-surface-container-lowest/90 border border-sapphire/35 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-label text-label-lg text-on-surface">
                      Attach Digest to Chat
                    </div>
                    <div className="font-body text-body-sm text-on-surface-variant">
                      Sends compact &lt;300-token summary only (never raw log).
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={telemetrySettings.attachDigestToChat}
                    onChange={(attachDigestToChat) =>
                      onUpdateTelemetrySettings({ attachDigestToChat })
                    }
                    ariaLabel="Attach pattern digest to chat"
                  />
                </div>

                {/* Rolling Retention Selector */}
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Rolling Local Retention
                  </span>
                  <select
                    value={telemetrySettings.retentionDays}
                    onChange={(e) =>
                      onUpdateTelemetrySettings({
                        retentionDays: Number(e.target.value) as RetentionDays,
                      })
                    }
                    className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/95 border border-outline-variant/60 px-3 py-2 font-mono text-base text-on-surface focus:border-sapphire focus:outline-none"
                  >
                    <option value={7}>7 days (auto-prune)</option>
                    <option value={14}>14 days (auto-prune)</option>
                    <option value={30}>30 days (auto-prune)</option>
                  </select>
                </label>

                {/* Per-Source Opt-In Toggles (ALL OFF by default) */}
                <div className="flex flex-col gap-2">
                  <span className="font-label text-label-sm text-outline">
                    Opt-In Local Sources (OFF by default)
                  </span>

                  {(
                    [
                      {
                        id: 'batteryCurves' as TelemetrySourceId,
                        label: 'Battery Curves',
                        desc: 'Level %, charging state, timestamps',
                        icon: 'battery',
                      },
                      {
                        id: 'networkTransitions' as TelemetrySourceId,
                        label: 'Network Transitions',
                        desc: 'Online/offline & connection type',
                        icon: 'wifi',
                      },
                      {
                        id: 'appActivity' as TelemetrySourceId,
                        label: 'App Activity',
                        desc: 'Thread opens, tools, time-of-day buckets',
                        icon: 'network_check',
                      },
                      {
                        id: 'locationSnapshots' as TelemetrySourceId,
                        label: 'Location Snapshots',
                        desc: 'Explicit on-demand only (never background)',
                        icon: 'location',
                      },
                    ] as const
                  ).map((src) => {
                    const enabled = telemetrySettings.sources[src.id];
                    return (
                      <div
                        key={src.id}
                        className="p-gutter-sm rounded-DEFAULT bg-surface-container-low/75 border border-outline-variant/50 flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Icon name={src.icon} className="text-body-lg text-primary shrink-0" />
                            <div className="min-w-0">
                              <div className="font-label text-label-md text-on-surface truncate">
                                {src.label}
                              </div>
                              <div className="font-body text-body-sm text-on-surface-variant">
                                {src.desc}
                              </div>
                            </div>
                          </div>
                          <ToggleSwitch
                            checked={enabled}
                            onChange={(next) => onUpdateTelemetrySource(src.id, next)}
                            ariaLabel={`Toggle ${src.label}`}
                            size="sm"
                          />
                        </div>

                        {src.id === 'locationSnapshots' && enabled && (
                          <button
                            type="button"
                            disabled={telemetrySettings.paused}
                            onClick={onCaptureLocationSnapshot}
                            className="w-full min-w-0 min-h-[44px] rounded-DEFAULT bg-surface-container-lowest/90 border border-sapphire/45 text-primary font-mono text-mono-sm disabled:opacity-45 active:scale-95 transition-transform cursor-pointer"
                          >
                            Capture On-Demand Location Snapshot
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Live Pattern & Diff Summary Preview */}
                <div className="flex flex-col gap-1.5 max-w-full">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-label text-label-sm text-on-surface">
                      Live Pattern &amp; Diff Summary
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-mono-sm text-electric-blue tabular-nums">
                        ~{telemetryDigest.estimatedTokens}/300 tok
                      </span>
                      <button
                        type="button"
                        onClick={onRefreshTelemetryDigest}
                        aria-label="Refresh pattern summary"
                        className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-primary cursor-pointer"
                      >
                        <Icon name="refresh" className="text-body-md" />
                      </button>
                    </div>
                  </div>
                  <pre className="max-w-full overflow-x-auto p-3 rounded-DEFAULT bg-surface-container-lowest/95 border border-outline-variant/50 font-mono text-mono-sm text-on-surface-variant whitespace-pre-wrap break-words leading-relaxed">
                    {telemetryDigest.compactText}
                  </pre>
                </div>

                {/* Export JSON & Wipe Local Log */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={onExportTelemetryJson}
                    className="min-h-[44px] px-3 rounded-DEFAULT bg-surface-container-low border border-sapphire/45 text-primary font-label text-label-md inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
                  >
                    <Icon name="download" className="text-body-md" />
                    <span>Export JSON</span>
                  </button>

                  {confirmWipeLog ? (
                    <button
                      type="button"
                      onClick={() => {
                        onWipeTelemetry();
                        setConfirmWipeLog(false);
                      }}
                      className="min-h-[44px] px-3 rounded-DEFAULT bg-error-container/70 border border-error text-on-error-container font-label text-label-md font-semibold active:scale-95 transition-transform cursor-pointer"
                    >
                      Confirm Wipe
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmWipeLog(true)}
                      className="min-h-[44px] px-3 rounded-DEFAULT bg-error-container/25 border border-error/45 text-error font-label text-label-md inline-flex items-center justify-center gap-1.5 active:scale-95 transition-transform cursor-pointer"
                    >
                      <Icon name="delete" className="text-body-md" />
                      <span>Wipe Local Log</span>
                    </button>
                  )}
                </div>
              </article>

              {/* Native APK Telemetry Hooks (native_only) */}
              <article className="p-gutter-md rounded-md bg-surface/75 border border-outline-variant/60 flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-title text-label-lg text-on-surface">
                    Future Native APK Hooks
                  </h4>
                  <span className="px-2 py-0.5 rounded-full bg-secondary/15 border border-secondary/40 font-mono text-mono-sm text-secondary">
                    native_only
                  </span>
                </div>
                {NATIVE_TELEMETRY_HOOKS.map((hook) => (
                  <div
                    key={hook.id}
                    className="p-2.5 rounded-DEFAULT bg-surface-container-lowest/85 border border-outline-variant/45 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon name={hook.icon} className="text-body-lg text-secondary shrink-0" />
                      <div className="min-w-0">
                        <div className="font-mono text-mono-sm text-on-surface truncate">
                          {hook.name}
                        </div>
                        <div className="font-body text-body-sm text-on-surface-variant">
                          {hook.detail}
                        </div>
                      </div>
                    </div>
                    <span className="font-mono text-mono-sm text-secondary shrink-0">
                      native_only
                    </span>
                  </div>
                ))}
              </article>
            </section>
          )}

          {/* 3. DEVICE SENSORS & APIS + ANDROID DEVICE TOOLS */}
          {activeTab === 'android' && (
            <div className="flex flex-col gap-gutter-lg">
              <section className="rounded-xl border border-outline-variant/50 p-3 flex flex-col gap-2">
                <h3 className="font-title">Android permission diagnostics</h3>
                <p className="text-sm text-on-surface-variant">Request ordinary Android permissions, then copy the actual OS status. Special access and Shizuku remain separate and optional.</p>
                <button className="min-h-[44px] rounded-lg bg-surface border border-outline-variant/50" onClick={() => window.AetherNative?.requestRuntimePermissions?.()}>Request device permissions</button>
                <button className="min-h-[44px] rounded-lg bg-surface border border-outline-variant/50" onClick={() => {
                  const native = window.AetherNative?.nativePermissionReport?.();
                  void copyDiagnostic(diagnosticJson({ native: native ? JSON.parse(native) : 'Native bridge unavailable', checkedAt: new Date().toISOString() })).then(()=>alert('Permission report copied')).catch(()=>alert('Clipboard unavailable'));
                }}>Copy permission report</button>
              </section>
              {/* Quick Field Tools Launcher Strip */}
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="font-title text-label-lg text-on-surface">Field Tools</span>
                  <button
                    type="button"
                    onClick={() => onSelectTab('tools')}
                    className="min-h-[44px] px-2 font-mono text-mono-sm text-primary cursor-pointer"
                  >
                    All Tools →
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'bubble_level' as FieldToolId, label: 'Level', icon: 'gauge' },
                      { id: 'ocr_reader' as FieldToolId, label: 'OCR', icon: 'scan_text' },
                      { id: 'qr_scanner' as FieldToolId, label: 'QR', icon: 'qr_code' },
                    ] as const
                  ).map((tool) => (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => onOpenFieldTool(tool.id)}
                      className="min-h-[44px] px-2 rounded-DEFAULT bg-surface/80 border border-sapphire/40 text-on-surface font-mono text-mono-sm inline-flex items-center justify-center gap-1 active:scale-95 transition-transform cursor-pointer"
                    >
                      <Icon name={tool.icon} className="text-body-md text-primary shrink-0" />
                      <span>{tool.label}</span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Auto-Detectable Device Sensors & APIs Registry */}
              <section className="flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-title text-title-md text-on-surface truncate">
                      Device Sensors &amp; APIs
                    </h3>
                    <p className="font-mono text-mono-sm text-electric-blue tabular-nums">
                      {advertisedCount} advertised to model &amp; MCP
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onRescanCapabilities}
                    disabled={rescanningCapabilities}
                    className="min-h-[44px] shrink-0 inline-flex items-center gap-1.5 px-3.5 rounded-full bg-surface-container-low border border-sapphire/50 text-primary font-label text-label-md active:scale-95 transition-transform disabled:opacity-60 cursor-pointer"
                  >
                    <Icon
                      name="refresh"
                      className={`text-body-md ${rescanningCapabilities ? 'animate-spin' : ''}`}
                    />
                    <span>{rescanningCapabilities ? 'Scanning' : 'Rescan'}</span>
                  </button>
                </div>

                {/* Live Bubble Level Interactive Preview Card */}
                {liveBubbleActive && (
                  <div className="p-gutter-md rounded-md bg-surface-container-lowest/95 border border-sapphire/60 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Icon name="gauge" className="text-body-lg text-primary" />
                        <span className="font-title text-label-lg text-on-surface">
                          Live Bubble Level
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setLiveBubbleActive(false)}
                        aria-label="Close live bubble level"
                        className="min-w-[44px] min-h-[44px] -mr-2 -my-2 flex items-center justify-center text-on-surface-variant cursor-pointer"
                      >
                        <Icon name="close" className="text-body-lg" />
                      </button>
                    </div>
                    <div className="relative h-8 rounded-full bg-obsidian border border-outline-variant/70 overflow-hidden flex items-center justify-center">
                      <div className="w-0.5 h-full bg-outline-variant/60" />
                      <div
                        className={`absolute w-5 h-5 rounded-full transition-transform duration-100 ${
                          isLevel
                            ? 'bg-success shadow-[0_0_12px_rgba(74,222,128,0.7)]'
                            : 'bg-gradient-to-r from-sapphire to-amethyst'
                        }`}
                        style={{ transform: `translateX(${bubbleOffsetPct * 2}px)` }}
                      />
                    </div>
                    <div className="flex items-center justify-between font-mono text-mono-sm tabular-nums">
                      <span className="text-on-surface">
                        Pitch: <span className="text-electric-blue">{bubbleSample.pitch.toFixed(1)}°</span>
                      </span>
                      <span className="text-on-surface">
                        Roll: <span className="text-secondary">{bubbleSample.roll.toFixed(1)}°</span>
                      </span>
                      <span className={isLevel ? 'text-success' : 'text-warning'}>
                        {isLevel ? 'LEVEL' : 'TILT'}
                      </span>
                    </div>
                  </div>
                )}

                {/* Category Filter Tabs */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {CAPABILITY_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCapCategory(cat.id)}
                      className={`shrink-0 min-h-[44px] px-3 rounded-full font-label text-label-md cursor-pointer ${
                        capCategory === cat.id
                          ? 'bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-semibold'
                          : 'bg-surface-container-low border border-outline-variant/60 text-on-surface-variant'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                {/* Compact Capabilities List */}
                <div className="flex flex-col gap-2">
                  {filteredCapabilities.map((tool) => {
                    const meta = getStatusMeta(tool.status);
                    const toggle = capabilitiesConfig[tool.id] ?? {
                      enabled: false,
                      confirmBeforeRun: tool.defaultConfirmBeforeRun,
                    };
                    const lastTest = testResults[tool.id];
                    const isNative = tool.status === 'native_only';

                    return (
                      <article
                        key={tool.id}
                        className="p-gutter-sm rounded-md bg-surface/75 border border-outline-variant/60 flex flex-col gap-1.5 max-w-full"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${meta.dotClass}`} />
                            <Icon name={tool.icon} className="text-body-lg text-primary shrink-0" />
                            <div className="min-w-0">
                              <div className="font-label text-label-lg text-on-surface truncate">
                                {tool.name}
                              </div>
                              <div className={`font-mono text-mono-sm ${meta.textClass}`}>
                                {meta.label}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {!isNative && (
                              <button
                                type="button"
                                disabled={testingCapId === tool.id}
                                onClick={() => void handleTestCapability(tool)}
                                className="min-h-[44px] px-3 rounded-full bg-surface-container-low border border-outline-variant/60 font-mono text-mono-sm text-primary active:scale-95 transition-transform cursor-pointer"
                              >
                                {testingCapId === tool.id
                                  ? '...'
                                  : tool.id === 'bubble_level' && liveBubbleActive
                                  ? 'Live'
                                  : 'Test'}
                              </button>
                            )}
                            <ToggleSwitch
                              checked={!isNative && toggle.enabled}
                              onChange={(enabled) => {
                                if (isNative) {
                                  onToast(`${tool.name} requires native Android APK build`);
                                  return;
                                }
                                onUpdateCapabilityToggle(tool.id, { enabled });
                              }}
                              ariaLabel={`Enable ${tool.name}`}
                              size="sm"
                            />
                          </div>
                        </div>

                        {!isNative && toggle.enabled && (
                          <div className="flex items-center justify-between pl-6">
                            <span className="font-body text-body-sm text-on-surface-variant">
                              Confirm on remote call
                            </span>
                            <ToggleSwitch
                              checked={toggle.confirmBeforeRun}
                              onChange={(confirmBeforeRun) =>
                                onUpdateCapabilityToggle(tool.id, { confirmBeforeRun })
                              }
                              ariaLabel={`Confirm before running ${tool.name}`}
                              size="sm"
                            />
                          </div>
                        )}

                        {lastTest && (
                          <div className="max-w-full overflow-x-auto px-2.5 py-1.5 rounded-sm bg-surface-container-lowest/90 border border-outline-variant/40 font-mono text-mono-sm text-on-surface-variant break-words">
                            <span className={lastTest.ok ? 'text-success' : 'text-error'}>
                              {lastTest.ok ? 'OK · ' : 'ERR · '}
                            </span>
                            {lastTest.summary}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>

              {/* Legacy Android Privileged Policy Overrides */}
              <section className="flex flex-col gap-gutter-sm">
                <div className="flex items-center justify-between">
                  <h3 className="font-title text-title-md text-on-surface">
                    Privileged Android Policy
                  </h3>
                  <Icon name="android" className="text-title-md text-success" />
                </div>

                <div className="p-gutter-md rounded-md bg-surface/75 border border-outline-variant/60 flex flex-col gap-gutter-md">
                  {ANDROID_TOOL_CATALOG.map((tool, idx) => {
                    const perm = androidPermissions[tool.id] ?? {
                      enabled: false,
                      confirmBeforeRun: true,
                    };
                    const iconColor =
                      tool.accent === 'primary'
                        ? 'text-primary'
                        : tool.accent === 'secondary'
                        ? 'text-secondary'
                        : tool.accent === 'success'
                        ? 'text-success'
                        : 'text-outline';
                    return (
                      <div key={tool.id}>
                        {idx > 0 && <div className="h-px bg-outline-variant/40 mb-gutter-md" />}
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-gutter-sm">
                            <div className="flex items-center gap-gutter-sm min-w-0">
                              <Icon name={tool.icon} className={`text-title-md shrink-0 ${iconColor}`} />
                              <span className="font-label text-label-lg text-on-surface truncate">
                                {tool.name}
                              </span>
                            </div>
                            <ToggleSwitch
                              checked={perm.enabled}
                              onChange={(enabled) => onUpdateAndroidPerm(tool.id, { enabled })}
                              ariaLabel={`Enable ${tool.name}`}
                            />
                          </div>
                          <div className="flex items-center justify-between pl-7">
                            <span className="font-body text-body-sm text-on-surface-variant">
                              Confirm before running
                            </span>
                            <ToggleSwitch
                              checked={perm.confirmBeforeRun}
                              onChange={(confirmBeforeRun) =>
                                onUpdateAndroidPerm(tool.id, { confirmBeforeRun })
                              }
                              ariaLabel={`Confirm before running ${tool.name}`}
                              size="sm"
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* 4. PYTHON SANDBOX */}
          {activeTab === 'python' && (
            <section className="flex flex-col gap-gutter-md">
              <article className="p-gutter-md rounded-md bg-surface/75 border border-outline-variant/60 flex flex-col gap-gutter-md max-w-full">
                <header className="flex items-center justify-between gap-gutter-sm">
                  <div className="flex items-center gap-gutter-sm min-w-0">
                    <Icon name="terminal" className="text-title-md text-secondary shrink-0" />
                    <div className="min-w-0">
                      <h3 className="font-title text-title-md text-on-surface truncate">
                        Python runtime
                      </h3>
                      <p className="font-mono text-mono-sm text-outline truncate">
                        HP OMEN · isolated process
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-mono-sm text-on-surface-variant shrink-0">Remote</span>
                </header>

                <p className="text-body-sm text-on-surface-variant">Runs only on the authenticated desktop sandbox, with no network or device data access. Temporary files and execution resources are bounded. No native Python execution fallback.</p>
                <label className="flex flex-col gap-gutter-xs">
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Quick runPython(code) test
                  </span>
                  <textarea
                    rows={3}
                    value={pyCode}
                    onChange={(e) => setPyCode(e.target.value)}
                    className="w-full rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 p-gutter-sm font-mono text-base text-on-surface focus:border-sapphire focus:outline-none"
                  />
                </label>

                <pre className="max-w-full overflow-x-auto p-gutter-sm rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/40 font-mono text-mono-sm text-success whitespace-pre-wrap break-words">
                  {pyOutput}
                </pre>

                <div className="flex items-center gap-gutter-sm">
                  <button
                    type="button"
                    onClick={() => void handleRunPythonTest()}
                    className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-gutter-md rounded-DEFAULT bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-label text-label-md font-semibold active:scale-95 transition-transform cursor-pointer"
                  >
                    <Icon name="play_circle" className="text-title-md" />
                    <span>Run</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPyOutput('Output cleared · runtime not installed');
                      onToast('Python output cleared');
                    }}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-gutter-md rounded-DEFAULT bg-error-container/30 border border-error/40 text-error font-label text-label-md active:scale-95 transition-transform cursor-pointer"
                  >
                    <Icon name="restart_alt" className="text-body-lg" />
                    <span>Reset</span>
                  </button>
                </div>
              </article>
            </section>
          )}

          {/* 5. APPEARANCE & ACCESSIBILITY */}
          {activeTab === 'appearance' && (
            <div className="flex flex-col gap-gutter-md">
              <section className="p-gutter-md rounded-md bg-surface/75 border border-outline-variant/60 flex flex-col gap-gutter-md">
                <header className="flex items-center justify-between">
                  <h3 className="font-title text-title-md text-on-surface">Backdrop</h3>
                  <span className="font-mono text-mono-sm text-primary">Dark Only</span>
                </header>

                <div className="grid grid-cols-4 gap-2">
                  {BACKDROP_PRESETS.map((preset) => {
                    const selected = uiTheme.backdropId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onUpdateTheme({ backdropId: preset.id })}
                        className="min-h-[60px] flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <div
                          className={`w-full h-11 rounded-DEFAULT overflow-hidden ${
                            selected
                              ? 'border-2 border-sapphire'
                              : 'border border-outline-variant/70'
                          }`}
                        >
                          {preset.id === 'obsidian-nebula' && (
                            <div className="w-full h-full bg-gradient-to-br from-cosmic-blue via-cosmic-indigo to-obsidian" />
                          )}
                          {preset.id === 'midnight-void' && (
                            <div className="w-full h-full bg-obsidian" />
                          )}
                          {preset.id === 'ova-corridor' && (
                            <img
                              src={OVA_CORRIDOR_IMAGE}
                              alt="OVA Corridor preset"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          )}
                          {preset.id === 'deep-indigo' && (
                            <div className="w-full h-full bg-gradient-to-br from-surface-container-low via-cosmic-indigo/70 to-obsidian" />
                          )}
                        </div>
                        <span className="font-label text-label-sm text-on-surface-variant text-center leading-tight">
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <input
                  ref={backdropFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleBackdropUpload}
                />
                <button
                  type="button"
                  onClick={() => backdropFileRef.current?.click()}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-gutter-sm px-gutter-md rounded-DEFAULT bg-surface-container-lowest/95 border border-outline-variant/60 text-on-surface active:scale-[0.99] transition-transform cursor-pointer"
                >
                  <Icon name="upload_file" className="text-title-md text-primary" />
                  <span className="font-label text-label-md">Upload Backdrop</span>
                </button>

                <label className="flex flex-col gap-gutter-xs">
                  <div className="flex justify-between">
                    <span className="font-label text-label-md text-on-surface">
                      Starfield opacity
                    </span>
                    <span className="font-mono text-mono-sm text-electric-blue tabular-nums">
                      {uiTheme.starfieldOpacity}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={uiTheme.starfieldOpacity}
                    onChange={(e) => onUpdateTheme({ starfieldOpacity: Number(e.target.value) })}
                    className="w-full h-11 accent-sapphire cursor-pointer"
                  />
                </label>

                <label className="flex flex-col gap-gutter-xs">
                  <div className="flex justify-between">
                    <span className="font-label text-label-md text-on-surface">
                      Backdrop dim &amp; blur
                    </span>
                    <span className="font-mono text-mono-sm text-electric-blue tabular-nums">
                      {uiTheme.dimLevel}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={uiTheme.dimLevel}
                    onChange={(e) => onUpdateTheme({ dimLevel: Number(e.target.value) })}
                    className="w-full h-11 accent-amethyst cursor-pointer"
                  />
                </label>
              </section>

              <section className="p-gutter-md flex flex-col gap-2">
                <button
                  type="button"
                  onClick={onReplayBoot}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-gutter-xs px-gutter-md rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/60 font-label text-label-md text-on-surface active:scale-[0.99] transition-transform cursor-pointer"
                >
                  <Icon name="play_circle" className="text-body-lg text-secondary" />
                  <span>Replay Cold-Boot Splash</span>
                </button>
              </section>
            </div>
          )}

          {activeTab === 'accessibility' && (
              <section className="p-gutter-md rounded-md bg-surface/75 border border-outline-variant/60 flex flex-col gap-gutter-md">
                <h3 className="font-title text-title-md text-on-surface">
                  Text size &amp; readability
                </h3>

                <label className="flex flex-col gap-gutter-xs">
                  <div className="flex justify-between">
                    <span className="font-label text-label-md text-on-surface">
                      Chat &amp; composer text size
                    </span>
                    <span className="font-mono text-mono-sm text-electric-blue tabular-nums">
                      {uiTheme.textScale} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={11}
                    max={24}
                    value={uiTheme.textScale}
                    onChange={(e) => onUpdateTheme({ textScale: Number(e.target.value) })}
                    className="w-full h-11 accent-sapphire cursor-pointer"
                  />
                </label>

                <label className="flex flex-col gap-gutter-xs">
                  <div className="flex justify-between">
                    <span className="font-label text-label-md text-on-surface">
                      Code text size
                    </span>
                    <span className="font-mono text-mono-sm text-electric-blue tabular-nums">
                      {uiTheme.codeScale}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={85}
                    max={125}
                    value={uiTheme.codeScale}
                    onChange={(e) => onUpdateTheme({ codeScale: Number(e.target.value) })}
                    className="w-full h-11 accent-amethyst cursor-pointer"
                  />
                </label>

                <div className="rounded-md p-3 bg-surface-container-lowest border border-outline-variant/60 aether-chat-text">
                  <strong>Text preview</strong><p>Adjust this size until it feels comfortable.</p>
                  <code className="aether-code-text">Example code · 123</code>
                </div>
                <button type="button" className="min-h-[44px] rounded-md border border-outline-variant text-primary" onClick={() => onUpdateTheme({textScale:15, codeScale:100})}>Reset text sizes</button>
                <div className="flex items-center justify-between gap-gutter-sm">
                  <div className="min-w-0">
                    <div className="font-label text-label-lg text-on-surface">
                      High-Contrast Mode
                    </div>
                    <div className="font-body text-body-sm text-on-surface-variant">
                      Crisper borders and higher luminance.
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={uiTheme.highContrast}
                    onChange={(highContrast) => onUpdateTheme({ highContrast })}
                    ariaLabel="Toggle High-Contrast Mode"
                  />
                </div>

                <div className="flex items-center justify-between gap-gutter-sm">
                  <div className="min-w-0">
                    <div className="font-label text-label-lg text-on-surface">Reduce Motion</div>
                    <div className="font-body text-body-sm text-on-surface-variant">
                      Pauses starfield and wave loops.
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={uiTheme.reduceMotion}
                    onChange={(reduceMotion) => onUpdateTheme({ reduceMotion })}
                    ariaLabel="Toggle Reduce Motion"
                  />
                </div>


              </section>
          )}

          {/* 6. ARTIFACTS LIBRARY (strictly 2 compact columns: grid-cols-2 gap-3) */}
          {activeTab === 'library' && (
            <section className="flex flex-col gap-gutter-md">
              <div className="flex flex-wrap justify-center items-center gap-1 pb-1">
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'image', label: 'Media' },
                    { id: 'doc', label: 'Docs' },
                    { id: 'data', label: 'Data' },
                    { id: 'script', label: 'Scripts' },
                  ] as Array<{ id: ArtifactCategory; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setArtFilter(tab.id)}
                    className={`shrink-0 min-h-[44px] px-3.5 rounded-full font-label text-label-md cursor-pointer ${
                      artFilter === tab.id
                        ? 'bg-gradient-to-r from-sapphire to-amethyst text-obsidian font-semibold'
                        : 'bg-surface-container-low border border-outline-variant/60 text-on-surface-variant'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                {filteredArtifacts.map((item) => (
                  <article
                    key={item.id}
                    className="p-2.5 rounded-md bg-surface/75 border border-outline-variant/60 flex flex-col justify-between gap-2 min-w-0"
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewArtifact(item)}
                      className="flex flex-col gap-2 text-left cursor-pointer min-w-0"
                    >
                      <div className="w-full h-18 rounded-DEFAULT bg-surface-container-lowest/90 border border-outline-variant/40 flex flex-col items-center justify-center gap-1 p-1.5">
                        <Icon
                          name={
                            item.type === 'doc'
                              ? 'picture_as_pdf'
                              : item.type === 'data'
                              ? 'table_chart'
                              : item.type === 'gif'
                              ? 'gif_box'
                              : item.type === 'script'
                              ? 'terminal'
                              : 'image'
                          }
                          className="text-headline-md text-primary"
                        />
                        <span className="font-mono text-mono-sm text-outline truncate max-w-full">
                          {item.type.toUpperCase()}
                        </span>
                      </div>
                      <div className="min-w-0 w-full">
                        <div className="font-mono text-mono-sm text-on-surface truncate">
                          {item.filename}
                        </div>
                        <div className="flex items-center justify-between gap-1 text-body-sm">
                          <span className="text-on-surface-variant truncate">{item.project}</span>
                          <span className="font-mono text-mono-sm text-electric-blue shrink-0">
                            {item.createdAt}
                          </span>
                        </div>
                      </div>
                    </button>
                    <footer className="pt-1 border-t border-outline-variant/40 grid grid-cols-3 gap-0.5 text-on-surface-variant">
                      <button
                        type="button"
                        onClick={() => setPreviewArtifact(item)}
                        aria-label={`Open ${item.filename}`}
                        className="min-h-[44px] flex items-center justify-center rounded-sm active:bg-surface-container-low cursor-pointer"
                      >
                        <Icon name="open_in_new" className="text-body-md" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadArtifact(item)}
                        aria-label={`Download ${item.filename}`}
                        className="min-h-[44px] flex items-center justify-center rounded-sm text-primary active:bg-surface-container-low cursor-pointer"
                      >
                        <Icon name="download" className="text-body-md" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteArtifact(item.id)}
                        aria-label={`Delete ${item.filename}`}
                        className="min-h-[44px] flex items-center justify-center rounded-sm text-error active:bg-error-container/30 cursor-pointer"
                      >
                        <Icon name="delete" className="text-body-md" />
                      </button>
                    </footer>
                  </article>
                ))}
              </div>

              {previewArtifact && (
                <div className="max-w-full p-gutter-md rounded-md bg-surface-container-lowest/95 border border-sapphire/50 flex flex-col gap-gutter-sm">
                  <div className="flex items-center justify-between gap-gutter-sm">
                    <span className="font-mono text-mono-sm text-on-surface truncate">
                      {previewArtifact.filename}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewArtifact(null)}
                      aria-label="Close artifact preview"
                      className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-on-surface-variant cursor-pointer"
                    >
                      <Icon name="close" className="text-title-md" />
                    </button>
                  </div>
                  <pre className="max-w-full font-mono aether-code-text text-primary whitespace-pre-wrap break-words overflow-x-auto">
                    {previewArtifact.previewContent}
                  </pre>
                </div>
              )}
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
