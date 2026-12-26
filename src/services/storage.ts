export const STORAGE_KEYS = {
  INFERENCE_ACTIVE: 'aether.inference.active',
  INFERENCE_DEFAULT: 'aether.inference.default',
  INFERENCE_REMEMBER: 'aether.inference.rememberLastUsed',
  UI_THEME: 'aether.ui.theme',
  MCP_SERVERS: 'aether.mcp.servers',
  ANDROID_PERMISSIONS: 'aether.android.permissions',
  CAPABILITIES: 'aether.capabilities',
  MCP_RELAY_CONFIG: 'aether.mcp.relay',
  TELEMETRY_SETTINGS: 'aether.telemetry.settings',
  GLOBAL_PROMPT: 'aether.assistant.globalPrompt',
  PROJECTS: 'aether.projects',
  THREADS: 'aether.threads',
  ARTIFACTS: 'aether.artifacts',
  SAVED: 'aether.saved',
  MEMORY: 'aether.memory.entries',
  MEMORY_PREFS: 'aether.memory.prefs',
  NOTIFICATIONS_DISMISSED: 'aether.notifications.dismissed',
} as const;

export function readAetherKey<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeAetherKey<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Credential Vault Bridge — abstracts Android Keystore / EncryptedSharedPreferences
 * on native builds and server-side env secrets on web builds. Never stores plaintext
 * secrets in localStorage.
 */
export interface KeystoreStatus {
  backend: 'android-keystore' | 'web-server-vault';
  locked: boolean;
  hardwareBacked: boolean;
}

export function getKeystoreStatus(): KeystoreStatus {
  const hasNativeAndroidBridge =
    typeof window !== 'undefined' &&
    Boolean((window as unknown as { AetherKeystore?: unknown }).AetherKeystore);

  return {
    backend: hasNativeAndroidBridge ? 'android-keystore' : 'web-server-vault',
    locked: false,
    hardwareBacked: hasNativeAndroidBridge,
  };
}
