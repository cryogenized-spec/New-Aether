export type TelemetrySourceId =
  | 'batteryCurves'
  | 'networkTransitions'
  | 'appActivity'
  | 'locationSnapshots';

export type RetentionDays = 7 | 14 | 30;

export type TimeBucket = '00-05' | '06-11' | '12-17' | '18-23';

export interface TelemetrySettings {
  paused: boolean;
  retentionDays: RetentionDays;
  attachDigestToChat: boolean;
  sources: {
    batteryCurves: boolean;
    networkTransitions: boolean;
    appActivity: boolean;
    locationSnapshots: boolean;
  };
}

export interface TelemetryEvent {
  id?: number;
  ts: number;
  source: TelemetrySourceId;
  kind: string;
  bucket: TimeBucket;
  payload: Record<string, string | number | boolean | null>;
}

export interface TelemetryDigest {
  generatedAt: string;
  retentionDays: RetentionDays;
  totalEvents: number;
  last24hEvents: number;
  baselineEvents: number;
  batteryDrainDelta: string;
  peakActiveHours: string;
  offlineSpikes: string;
  topToolsUsed: Array<{ tool: string; count: number }>;
  lastLocationSnapshot: string | null;
  estimatedTokens: number;
  compactText: string;
}

export interface NativeTelemetryHook {
  id: string;
  name: string;
  detail: string;
  icon: string;
  status: 'native_only';
}

export const NATIVE_TELEMETRY_HOOKS: NativeTelemetryHook[] = [
  {
    id: 'usage_stats_manager',
    name: 'UsageStatsManager',
    detail: 'Foreground app time & session switches (Android APK)',
    icon: 'android',
    status: 'native_only',
  },
  {
    id: 'notification_counts',
    name: 'Notification Counts',
    detail: 'Per-package notification volume without message text',
    icon: 'notifications_active',
    status: 'native_only',
  },
  {
    id: 'dumpsys_telemetry',
    name: 'dumpsys Battery & Thermal',
    detail: 'Kernel wakelocks & thermal throttling via Shizuku/ADB',
    icon: 'terminal',
    status: 'native_only',
  },
];

export const DEFAULT_TELEMETRY_SETTINGS: TelemetrySettings = {
  paused: false,
  retentionDays: 14,
  attachDigestToChat: false,
  sources: {
    batteryCurves: false,
    networkTransitions: false,
    appActivity: false,
    locationSnapshots: false,
  },
};

const DB_NAME = 'aether_telemetry_db';
const DB_VERSION = 1;
const STORE_NAME = 'events';
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

// Fallback store when IndexedDB is blocked (e.g., strict private context)
let memoryFallbackEvents: TelemetryEvent[] = [];
let nextFallbackId = 1;

export function getTimeBucket(ts: number): TimeBucket {
  const hour = new Date(ts).getHours();
  if (hour < 6) return '00-05';
  if (hour < 12) return '06-11';
  if (hour < 18) return '12-17';
  return '18-23';
}

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openTelemetryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, {
          keyPath: 'id',
          autoIncrement: true,
        });
        store.createIndex('ts', 'ts', { unique: false });
        store.createIndex('source', 'source', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function pruneTelemetryEvents(retentionDays: RetentionDays): Promise<number> {
  const cutoff = Date.now() - retentionDays * MS_PER_DAY;
  if (!hasIndexedDb()) {
    const before = memoryFallbackEvents.length;
    memoryFallbackEvents = memoryFallbackEvents.filter((e) => e.ts >= cutoff);
    return before - memoryFallbackEvents.length;
  }

  try {
    const db = await openTelemetryDb();
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('ts');
      const range = IDBKeyRange.upperBound(cutoff, true);
      let removed = 0;

      const cursorReq = index.openCursor(range);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          cursor.delete();
          removed += 1;
          cursor.continue();
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve(removed);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to prune telemetry events'));
      };
    });
  } catch {
    return 0;
  }
}

export async function recordTelemetryEvent(
  settings: TelemetrySettings,
  source: TelemetrySourceId,
  kind: string,
  payload: Record<string, string | number | boolean | null> = {}
): Promise<boolean> {
  if (settings.paused || !settings.sources[source]) {
    return false;
  }

  const now = Date.now();
  const record: TelemetryEvent = {
    ts: now,
    source,
    kind,
    bucket: getTimeBucket(now),
    payload,
  };

  if (!hasIndexedDb()) {
    memoryFallbackEvents.push({ ...record, id: nextFallbackId++ });
    await pruneTelemetryEvents(settings.retentionDays);
    return true;
  }

  try {
    const db = await openTelemetryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).add(record);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to record telemetry event'));
      };
    });
    await pruneTelemetryEvents(settings.retentionDays);
    return true;
  } catch {
    return false;
  }
}

export async function getAllTelemetryEvents(
  retentionDays?: RetentionDays
): Promise<TelemetryEvent[]> {
  if (retentionDays) {
    await pruneTelemetryEvents(retentionDays);
  }

  if (!hasIndexedDb()) {
    return [...memoryFallbackEvents].sort((a, b) => a.ts - b.ts);
  }

  try {
    const db = await openTelemetryDb();
    return await new Promise<TelemetryEvent[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const list = (req.result as TelemetryEvent[]) ?? [];
        resolve(list.sort((a, b) => a.ts - b.ts));
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to read telemetry events'));
      };
    });
  } catch {
    return [];
  }
}

export async function wipeTelemetryStore(): Promise<void> {
  memoryFallbackEvents = [];
  if (!hasIndexedDb()) return;

  try {
    const db = await openTelemetryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to wipe telemetry store'));
      };
    });
  } catch {
    // ignore
  }
}

interface BatterySnapshot {
  levelPct: number;
  charging: boolean;
}

export async function sampleBatterySnapshot(): Promise<BatterySnapshot | null> {
  const nav = navigator as Navigator & {
    getBattery?: () => Promise<{ level: number; charging: boolean }>;
  };
  if (typeof nav.getBattery !== 'function') return null;
  try {
    const battery = await nav.getBattery();
    return {
      levelPct: Math.round(battery.level * 100),
      charging: Boolean(battery.charging),
    };
  } catch {
    return null;
  }
}

export function getNetworkSnapshot(): { online: boolean; connectionType: string } {
  const nav = navigator as Navigator & {
    connection?: { effectiveType?: string; type?: string };
  };
  const online = typeof navigator !== 'undefined' ? navigator.onLine !== false : true;
  const connectionType = nav.connection?.type || nav.connection?.effectiveType || (online ? 'online' : 'none');
  return { online, connectionType };
}

export async function captureExplicitLocationSnapshot(
  settings: TelemetrySettings
): Promise<{ ok: boolean; summary: string }> {
  if (settings.paused || !settings.sources.locationSnapshots) {
    return {
      ok: false,
      summary: 'Enable Location Snapshots (and unpause) to record an on-demand snapshot.',
    };
  }
  if (!('geolocation' in navigator)) {
    return { ok: false, summary: 'Geolocation API unavailable on this device.' };
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        // Store coarse rounded coordinates (~1.1 km) locally only
        const lat = Number(pos.coords.latitude.toFixed(2));
        const lon = Number(pos.coords.longitude.toFixed(2));
        const accuracyM = Math.round(pos.coords.accuracy);
        await recordTelemetryEvent(settings, 'locationSnapshots', 'manual_snapshot', {
          lat,
          lon,
          accuracyM,
        });
        resolve({
          ok: true,
          summary: `Local snapshot saved (${lat}, ${lon} · ±${accuracyM}m)`,
        });
      },
      (err) => {
        resolve({ ok: false, summary: err.message || 'Location permission denied.' });
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 60_000 }
    );
  });
}

function computeDrainRatePctPerHour(events: TelemetryEvent[]): number | null {
  const batt = events.filter(
    (e) => e.source === 'batteryCurves' && typeof e.payload.levelPct === 'number'
  );
  if (batt.length < 2) return null;

  let totalDrop = 0;
  let totalHours = 0;
  for (let i = 1; i < batt.length; i++) {
    const prev = batt[i - 1];
    const curr = batt[i];
    const dtHours = (curr.ts - prev.ts) / MS_PER_HOUR;
    if (dtHours <= 0.01 || dtHours > 12) continue;
    const prevCharging = Boolean(prev.payload.charging);
    const currCharging = Boolean(curr.payload.charging);
    if (prevCharging || currCharging) continue;
    const drop = Number(prev.payload.levelPct) - Number(curr.payload.levelPct);
    if (drop >= 0) {
      totalDrop += drop;
      totalHours += dtHours;
    }
  }

  if (totalHours <= 0.01) return null;
  return Number((totalDrop / totalHours).toFixed(1));
}

function computeAvgBatteryLevel(events: TelemetryEvent[]): number | null {
  const levels = events
    .filter((e) => e.source === 'batteryCurves' && typeof e.payload.levelPct === 'number')
    .map((e) => Number(e.payload.levelPct));
  if (levels.length === 0) return null;
  return Math.round(levels.reduce((sum, v) => sum + v, 0) / levels.length);
}

/**
 * Deterministic Pattern & Diff Summary generator.
 * Compares baseline averages against the last 24h and stays strictly < 300 tokens.
 */
export function generateTelemetryDigest(
  events: TelemetryEvent[],
  settings: TelemetrySettings,
  nowMs: number = Date.now()
): TelemetryDigest {
  const cutoff24h = nowMs - MS_PER_DAY;
  const recent = events.filter((e) => e.ts >= cutoff24h);
  const baseline = events.filter((e) => e.ts < cutoff24h);

  // Baseline span in days (at least 1 day if baseline events exist)
  let baselineDays = 1;
  if (baseline.length >= 2) {
    const spanMs = baseline[baseline.length - 1].ts - baseline[0].ts;
    baselineDays = Math.max(1, spanMs / MS_PER_DAY);
  }

  // 1. Battery drain variance (24h vs baseline)
  const recentDrain = computeDrainRatePctPerHour(recent);
  const baseDrain = computeDrainRatePctPerHour(baseline);
  const recentAvgLvl = computeAvgBatteryLevel(recent);
  const baseAvgLvl = computeAvgBatteryLevel(baseline);

  let batteryDrainDelta = 'no samples';
  if (recentDrain !== null && baseDrain !== null) {
    const diff = Number((recentDrain - baseDrain).toFixed(1));
    const sign = diff > 0 ? '+' : '';
    batteryDrainDelta = `${recentDrain}%/h (${sign}${diff}%/h vs base)`;
  } else if (recentDrain !== null) {
    batteryDrainDelta = `${recentDrain}%/h (24h)`;
  } else if (recentAvgLvl !== null && baseAvgLvl !== null) {
    const diff = recentAvgLvl - baseAvgLvl;
    batteryDrainDelta = `avg ${recentAvgLvl}% (${diff >= 0 ? '+' : ''}${diff}% vs base)`;
  } else if (recentAvgLvl !== null) {
    batteryDrainDelta = `avg ${recentAvgLvl}% (24h)`;
  }

  // 2. Peak active hours (buckets)
  const bucketCounts: Record<TimeBucket, number> = {
    '00-05': 0,
    '06-11': 0,
    '12-17': 0,
    '18-23': 0,
  };
  const activityPool = recent.length > 0 ? recent : events;
  for (const e of activityPool) {
    if (e.source === 'appActivity') {
      bucketCounts[e.bucket] = (bucketCounts[e.bucket] ?? 0) + 1;
    }
  }
  const rankedBuckets = (Object.entries(bucketCounts) as Array<[TimeBucket, number]>)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);
  const peakActiveHours =
    rankedBuckets.length > 0
      ? `${rankedBuckets[0][0]}h (${rankedBuckets[0][1]}x)`
      : 'no activity';

  // 3. Offline spikes (24h vs baseline daily average)
  const recentOffline = recent.filter(
    (e) => e.source === 'networkTransitions' && e.payload.online === false
  ).length;
  const baseOfflinePerDay =
    baseline.length > 0
      ? Number(
          (
            baseline.filter(
              (e) => e.source === 'networkTransitions' && e.payload.online === false
            ).length / baselineDays
          ).toFixed(1)
        )
      : 0;
  const netRecentTotal = recent.filter((e) => e.source === 'networkTransitions').length;
  const offlineSpikes =
    netRecentTotal === 0 && baseline.filter((e) => e.source === 'networkTransitions').length === 0
      ? 'no transitions'
      : `${recentOffline} offline/24h (base ${baseOfflinePerDay}/d)`;

  // 4. Top tools used
  const toolCounts = new Map<string, number>();
  for (const e of activityPool) {
    if (e.source === 'appActivity' && typeof e.payload.tool === 'string' && e.payload.tool) {
      toolCounts.set(e.payload.tool, (toolCounts.get(e.payload.tool) ?? 0) + 1);
    }
  }
  const topToolsUsed = Array.from(toolCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([tool, count]) => ({ tool, count }));

  // 5. Latest explicit location snapshot
  const locEvents = events.filter((e) => e.source === 'locationSnapshots');
  const latestLoc = locEvents.length > 0 ? locEvents[locEvents.length - 1] : null;
  const lastLocationSnapshot = latestLoc
    ? `${latestLoc.payload.lat},${latestLoc.payload.lon} @ ${new Date(latestLoc.ts).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })}`
    : null;

  const toolsStr =
    topToolsUsed.length > 0
      ? topToolsUsed.map((t) => `${t.tool}(${t.count})`).join(', ')
      : 'none';

  const lines = [
    `[Aether Local Pattern Digest · ${settings.retentionDays}d window · ${recent.length}/24h, ${events.length} total]`,
    `Battery: ${batteryDrainDelta}`,
    `Peak active: ${peakActiveHours}`,
    `Network: ${offlineSpikes}`,
    `Top tools: ${toolsStr}`,
  ];
  if (lastLocationSnapshot) {
    lines.push(`Last loc snapshot: ${lastLocationSnapshot}`);
  }

  // Strictly enforce < 300 tokens (~<= 900 chars)
  const rawCompact = lines.join('\n');
  const compactText = rawCompact.length > 900 ? `${rawCompact.slice(0, 897)}...` : rawCompact;
  const estimatedTokens = Math.ceil(compactText.length / 4);

  return {
    generatedAt: new Date(nowMs).toISOString(),
    retentionDays: settings.retentionDays,
    totalEvents: events.length,
    last24hEvents: recent.length,
    baselineEvents: baseline.length,
    batteryDrainDelta,
    peakActiveHours,
    offlineSpikes,
    topToolsUsed,
    lastLocationSnapshot,
    estimatedTokens,
    compactText,
  };
}

export function buildTelemetryChatContext(
  digest: TelemetryDigest,
  settings: TelemetrySettings
): string | null {
  if (!settings.attachDigestToChat || settings.paused) return null;
  if (digest.totalEvents === 0) return null;
  return `Optional user-attached on-device pattern digest (<300 tokens, summary only):\n${digest.compactText}`;
}

export async function exportTelemetryJson(settings: TelemetrySettings): Promise<string> {
  const events = await getAllTelemetryEvents(settings.retentionDays);
  const digest = generateTelemetryDigest(events, settings);
  return JSON.stringify(
    {
      schema: 'aether.telemetry.export.v1',
      exportedAt: new Date().toISOString(),
      settings,
      digest,
      events,
    },
    null,
    2
  );
}
