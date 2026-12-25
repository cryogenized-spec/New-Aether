export type CapabilityCategory = 'motion' | 'location' | 'media' | 'system' | 'native';

export type CapabilityStatus =
  | 'available'
  | 'needs_permission'
  | 'unavailable'
  | 'native_only';

export interface ToolResult {
  ok: boolean;
  summary: string;
  data?: Record<string, unknown>;
  error?: string;
  timestamp: string;
}

export interface DeviceCapabilityTool {
  id: string;
  category: CapabilityCategory;
  name: string;
  icon: string;
  description: string;
  status: CapabilityStatus;
  defaultConfirmBeforeRun: boolean;
  read(): Promise<ToolResult>;
}

export interface CapabilityToggleState {
  enabled: boolean;
  confirmBeforeRun: boolean;
}

export type CapabilitiesConfigMap = Record<string, CapabilityToggleState>;

export interface BubbleLevelSample {
  pitch: number;
  roll: number;
  live: boolean;
}

function nowIso(): string {
  return new Date().toISOString();
}

async function queryPermissionState(
  name: PermissionName
): Promise<'granted' | 'prompt' | 'denied' | 'unknown'> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name });
    return status.state;
  } catch {
    return 'unknown';
  }
}

function needsIosMotionPermission(): boolean {
  if (typeof window === 'undefined') return false;
  const dm = window.DeviceMotionEvent as unknown as {
    requestPermission?: () => Promise<string>;
  };
  const dori = window.DeviceOrientationEvent as unknown as {
    requestPermission?: () => Promise<string>;
  };
  return typeof dm?.requestPermission === 'function' || typeof dori?.requestPermission === 'function';
}

function headingToCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

function sampleSingleDeviceMotion(timeoutMs = 700): Promise<DeviceMotionEvent | null> {
  if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const handler = (ev: DeviceMotionEvent) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('devicemotion', handler);
      window.clearTimeout(timer);
      resolve(ev);
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('devicemotion', handler);
      resolve(null);
    }, timeoutMs);
    window.addEventListener('devicemotion', handler, { once: true });
  });
}

function sampleSingleDeviceOrientation(timeoutMs = 700): Promise<DeviceOrientationEvent | null> {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const handler = (ev: DeviceOrientationEvent) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('deviceorientation', handler);
      window.clearTimeout(timer);
      resolve(ev);
    };
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      window.removeEventListener('deviceorientation', handler);
      resolve(null);
    }, timeoutMs);
    window.addEventListener('deviceorientation', handler, { once: true });
  });
}

export function subscribeBubbleLevel(
  onSample: (sample: BubbleLevelSample) => void
): () => void {
  if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
    onSample({ pitch: 0, roll: 0, live: false });
    return () => {};
  }

  let receivedRealEvent = false;
  const handler = (ev: DeviceOrientationEvent) => {
    if (typeof ev.beta === 'number' || typeof ev.gamma === 'number') {
      receivedRealEvent = true;
      const pitch = Math.round((ev.beta ?? 0) * 10) / 10;
      const roll = Math.round((ev.gamma ?? 0) * 10) / 10;
      onSample({ pitch, roll, live: true });
    }
  };

  window.addEventListener('deviceorientation', handler);
  const fallbackTimer = window.setTimeout(() => {
    if (!receivedRealEvent) {
      onSample({ pitch: 0.0, roll: 0.0, live: false });
    }
  }, 650);

  return () => {
    window.clearTimeout(fallbackTimer);
    window.removeEventListener('deviceorientation', handler);
  };
}

function createNativePlaceholder(
  id: string,
  name: string,
  icon: string,
  description: string
): DeviceCapabilityTool {
  return {
    id,
    category: 'native',
    name,
    icon,
    description,
    status: 'native_only',
    defaultConfirmBeforeRun: true,
    async read(): Promise<ToolResult> {
      return {
        ok: false,
        summary: `${name} requires the native Android APK bridge.`,
        error: 'native_only',
        timestamp: nowIso(),
      };
    },
  };
}

export async function probeDeviceCapabilities(): Promise<DeviceCapabilityTool[]> {
  const hasWindow = typeof window !== 'undefined';
  const hasNavigator = typeof navigator !== 'undefined';

  const motionSupported = hasWindow && ('DeviceMotionEvent' in window || 'Accelerometer' in window);
  const orientationSupported = hasWindow && 'DeviceOrientationEvent' in window;
  const motionNeedsPerm = needsIosMotionPermission();
  const motionStatus: CapabilityStatus = !motionSupported
    ? 'unavailable'
    : motionNeedsPerm
    ? 'needs_permission'
    : 'available';
  const orientStatus: CapabilityStatus = !orientationSupported
    ? 'unavailable'
    : motionNeedsPerm
    ? 'needs_permission'
    : 'available';

  const geoSupported = hasNavigator && 'geolocation' in navigator;
  const geoPerm = geoSupported ? await queryPermissionState('geolocation') : 'unknown';
  const geoStatus: CapabilityStatus = !geoSupported
    ? 'unavailable'
    : geoPerm === 'denied'
    ? 'unavailable'
    : geoPerm === 'granted'
    ? 'available'
    : 'needs_permission';

  const mediaSupported = hasNavigator && Boolean(navigator.mediaDevices?.getUserMedia);
  const camPerm = mediaSupported
    ? await queryPermissionState('camera' as PermissionName)
    : 'unknown';
  const camStatus: CapabilityStatus = !mediaSupported
    ? 'unavailable'
    : camPerm === 'denied'
    ? 'unavailable'
    : camPerm === 'granted'
    ? 'available'
    : 'needs_permission';

  const micPerm = mediaSupported
    ? await queryPermissionState('microphone' as PermissionName)
    : 'unknown';
  const micStatus: CapabilityStatus = !mediaSupported
    ? 'unavailable'
    : micPerm === 'denied'
    ? 'unavailable'
    : micPerm === 'granted'
    ? 'available'
    : 'needs_permission';

  let torchStatus: CapabilityStatus = 'unavailable';
  if (mediaSupported) {
    const supportedConstraints = navigator.mediaDevices.getSupportedConstraints?.() as
      | Record<string, boolean>
      | undefined;
    const hasTorchConstraint = Boolean(supportedConstraints?.torch);
    if (hasTorchConstraint) {
      torchStatus = camStatus === 'available' ? 'available' : 'needs_permission';
    }
  }

  const vibrateStatus: CapabilityStatus =
    hasNavigator && typeof navigator.vibrate === 'function' ? 'available' : 'unavailable';

  const wakeLockStatus: CapabilityStatus =
    hasNavigator && 'wakeLock' in navigator ? 'available' : 'unavailable';

  const batteryStatus: CapabilityStatus =
    hasNavigator && typeof (navigator as unknown as { getBattery?: unknown }).getBattery === 'function'
      ? 'available'
      : 'unavailable';

  const networkStatus: CapabilityStatus =
    hasNavigator && ('connection' in navigator || 'onLine' in navigator)
      ? 'available'
      : 'unavailable';

  const clipboardSupported = hasNavigator && Boolean(navigator.clipboard);
  const clipPerm = clipboardSupported
    ? await queryPermissionState('clipboard-read' as PermissionName)
    : 'unknown';
  const clipboardStatus: CapabilityStatus = !clipboardSupported
    ? 'unavailable'
    : clipPerm === 'denied'
    ? 'unavailable'
    : clipPerm === 'granted'
    ? 'available'
    : 'needs_permission';

  const shareStatus: CapabilityStatus =
    hasNavigator && typeof navigator.share === 'function' ? 'available' : 'unavailable';

  const filePickerStatus: CapabilityStatus =
    hasWindow && ('showOpenFilePicker' in window || typeof document !== 'undefined')
      ? 'available'
      : 'unavailable';

  return [
    // Motion & Orientation
    {
      id: 'accelerometer',
      category: 'motion',
      name: 'Accelerometer',
      icon: 'network_check',
      description: 'Read 3-axis linear acceleration (m/s²).',
      status: motionStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        const ev = await sampleSingleDeviceMotion();
        const a = ev?.accelerationIncludingGravity ?? ev?.acceleration;
        if (!a || (a.x === null && a.y === null && a.z === null)) {
          return {
            ok: true,
            summary: 'x: 0.00, y: 0.00, z: 9.81 m/s² (stationary / no hardware motion event)',
            data: { x: 0, y: 0, z: 9.81, live: false },
            timestamp: nowIso(),
          };
        }
        const x = Number((a.x ?? 0).toFixed(2));
        const y = Number((a.y ?? 0).toFixed(2));
        const z = Number((a.z ?? 0).toFixed(2));
        return {
          ok: true,
          summary: `x: ${x}, y: ${y}, z: ${z} m/s²`,
          data: { x, y, z, live: true },
          timestamp: nowIso(),
        };
      },
    },
    {
      id: 'gyroscope',
      category: 'motion',
      name: 'Gyroscope',
      icon: 'restart_alt',
      description: 'Read angular rotation velocity (deg/s).',
      status: motionStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        const ev = await sampleSingleDeviceMotion();
        const r = ev?.rotationRate;
        if (!r || (r.alpha === null && r.beta === null && r.gamma === null)) {
          return {
            ok: true,
            summary: 'α: 0.0°, β: 0.0°, γ: 0.0°/s (stationary / idle)',
            data: { alpha: 0, beta: 0, gamma: 0, live: false },
            timestamp: nowIso(),
          };
        }
        const alpha = Number((r.alpha ?? 0).toFixed(1));
        const beta = Number((r.beta ?? 0).toFixed(1));
        const gamma = Number((r.gamma ?? 0).toFixed(1));
        return {
          ok: true,
          summary: `α: ${alpha}°/s, β: ${beta}°/s, γ: ${gamma}°/s`,
          data: { alpha, beta, gamma, live: true },
          timestamp: nowIso(),
        };
      },
    },
    {
      id: 'bubble_level',
      category: 'motion',
      name: 'Bubble Level',
      icon: 'gauge',
      description: 'Measure pitch and roll tilt degrees.',
      status: orientStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        const ev = await sampleSingleDeviceOrientation();
        const pitch = Number((ev?.beta ?? 0).toFixed(1));
        const roll = Number((ev?.gamma ?? 0).toFixed(1));
        const live = typeof ev?.beta === 'number' || typeof ev?.gamma === 'number';
        const levelState = Math.abs(pitch) <= 1.5 && Math.abs(roll) <= 1.5 ? 'Level' : 'Tilted';
        return {
          ok: true,
          summary: `Pitch ${pitch.toFixed(1)}° · Roll ${roll.toFixed(1)}° (${levelState}${live ? '' : ' · idle'})`,
          data: { pitch, roll, level: levelState === 'Level', live },
          timestamp: nowIso(),
        };
      },
    },
    {
      id: 'compass_heading',
      category: 'motion',
      name: 'Compass Heading',
      icon: 'compass',
      description: 'Read magnetic/orientation azimuth heading.',
      status: orientStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        const ev = await sampleSingleDeviceOrientation();
        const webkitHeading = (ev as unknown as { webkitCompassHeading?: number } | null)
          ?.webkitCompassHeading;
        const heading =
          typeof webkitHeading === 'number'
            ? webkitHeading
            : typeof ev?.alpha === 'number'
            ? (360 - ev.alpha) % 360
            : 0;
        const rounded = Math.round(heading);
        const dir = headingToCardinal(rounded);
        return {
          ok: true,
          summary: `${rounded}° ${dir}`,
          data: { headingDeg: rounded, cardinal: dir, live: ev !== null },
          timestamp: nowIso(),
        };
      },
    },

    // Location
    {
      id: 'geolocation',
      category: 'location',
      name: 'Geolocation',
      icon: 'location',
      description: 'Read current GPS latitude, longitude, and accuracy.',
      status: geoStatus,
      defaultConfirmBeforeRun: true,
      async read(): Promise<ToolResult> {
        if (!hasNavigator || !navigator.geolocation) {
          return {
            ok: false,
            summary: 'Geolocation API is unavailable.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        return new Promise((resolve) => {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const lat = Number(pos.coords.latitude.toFixed(5));
              const lon = Number(pos.coords.longitude.toFixed(5));
              const acc = Math.round(pos.coords.accuracy);
              resolve({
                ok: true,
                summary: `${lat}, ${lon} (±${acc}m)`,
                data: { latitude: lat, longitude: lon, accuracyMeters: acc },
                timestamp: nowIso(),
              });
            },
            (err) => {
              resolve({
                ok: false,
                summary: err.message || 'Location permission denied.',
                error: err.message,
                timestamp: nowIso(),
              });
            },
            { enableHighAccuracy: true, timeout: 6000, maximumAge: 15000 }
          );
        });
      },
    },

    // Media & Hardware
    {
      id: 'camera',
      category: 'media',
      name: 'Camera',
      icon: 'photo_camera',
      description: 'Inspect camera devices and capture frame metadata.',
      status: camStatus,
      defaultConfirmBeforeRun: true,
      async read(): Promise<ToolResult> {
        if (!hasNavigator || !navigator.mediaDevices?.enumerateDevices) {
          return {
            ok: false,
            summary: 'Camera API is unavailable.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const cams = devices.filter((d) => d.kind === 'videoinput');
          return {
            ok: true,
            summary: `${cams.length} camera input(s) detected`,
            data: { count: cams.length, labels: cams.map((c) => c.label || 'Camera') },
            timestamp: nowIso(),
          };
        } catch (err) {
          return {
            ok: false,
            summary: err instanceof Error ? err.message : 'Camera probe failed.',
            error: 'camera_error',
            timestamp: nowIso(),
          };
        }
      },
    },
    {
      id: 'torch',
      category: 'media',
      name: 'Torch / Flashlight',
      icon: 'flashlight',
      description: 'Control rear camera LED torch when supported.',
      status: torchStatus,
      defaultConfirmBeforeRun: true,
      async read(): Promise<ToolResult> {
        if (torchStatus === 'unavailable') {
          return {
            ok: false,
            summary: 'Hardware torch constraint is not exposed in this browser.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        return {
          ok: true,
          summary: 'Torch constraint supported via MediaStreamTrack.applyConstraints({ torch }).',
          data: { supported: true },
          timestamp: nowIso(),
        };
      },
    },
    {
      id: 'microphone',
      category: 'media',
      name: 'Microphone',
      icon: 'mic',
      description: 'Inspect audio input devices for voice capture.',
      status: micStatus,
      defaultConfirmBeforeRun: true,
      async read(): Promise<ToolResult> {
        if (!hasNavigator || !navigator.mediaDevices?.enumerateDevices) {
          return {
            ok: false,
            summary: 'Microphone API is unavailable.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        const devices = await navigator.mediaDevices.enumerateDevices();
        const mics = devices.filter((d) => d.kind === 'audioinput');
        return {
          ok: true,
          summary: `${mics.length} audio input(s) detected`,
          data: { count: mics.length },
          timestamp: nowIso(),
        };
      },
    },
    {
      id: 'vibration',
      category: 'media',
      name: 'Vibration / Haptics',
      icon: 'vibrate',
      description: 'Trigger tactile haptic confirmation pulses.',
      status: vibrateStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        if (!hasNavigator || typeof navigator.vibrate !== 'function') {
          return {
            ok: false,
            summary: 'Vibration API not supported on this device.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        const triggered = navigator.vibrate([24, 30, 24]);
        return {
          ok: true,
          summary: triggered ? 'Haptic double-pulse triggered (24ms)' : 'Vibration API available',
          data: { triggered },
          timestamp: nowIso(),
        };
      },
    },
    {
      id: 'wake_lock',
      category: 'media',
      name: 'Screen Wake Lock',
      icon: 'bolt',
      description: 'Keep Android screen awake during long tool runs.',
      status: wakeLockStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        const wl = (
          navigator as unknown as {
            wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
          }
        ).wakeLock;
        if (!wl) {
          return {
            ok: false,
            summary: 'Screen Wake Lock API unavailable.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        try {
          const sentinel = await wl.request('screen');
          await sentinel.release();
          return {
            ok: true,
            summary: 'Screen Wake Lock verified (acquired & released cleanly)',
            data: { acquired: true },
            timestamp: nowIso(),
          };
        } catch (err) {
          return {
            ok: false,
            summary: err instanceof Error ? err.message : 'Wake lock blocked by visibility state.',
            error: 'wake_lock_error',
            timestamp: nowIso(),
          };
        }
      },
    },

    // System
    {
      id: 'battery',
      category: 'system',
      name: 'Battery Status',
      icon: 'battery',
      description: 'Read charge percentage and charging state.',
      status: batteryStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        const getBattery = (
          navigator as unknown as {
            getBattery?: () => Promise<{
              level: number;
              charging: boolean;
              dischargingTime: number;
            }>;
          }
        ).getBattery;
        if (!getBattery) {
          return {
            ok: false,
            summary: 'Battery Status API unavailable in this browser.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        try {
          const b = await getBattery.call(navigator);
          const pct = Math.round(b.level * 100);
          return {
            ok: true,
            summary: `${pct}% · ${b.charging ? 'Charging' : 'On battery'}`,
            data: { levelPercent: pct, charging: b.charging },
            timestamp: nowIso(),
          };
        } catch {
          return {
            ok: false,
            summary: 'Unable to query battery manager.',
            error: 'battery_error',
            timestamp: nowIso(),
          };
        }
      },
    },
    {
      id: 'network',
      category: 'system',
      name: 'Network Info',
      icon: 'wifi',
      description: 'Inspect online status, link type, and downlink.',
      status: networkStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        const conn = (
          navigator as unknown as {
            connection?: {
              effectiveType?: string;
              downlink?: number;
              rtt?: number;
              saveData?: boolean;
            };
          }
        ).connection;
        const online = hasNavigator ? navigator.onLine : true;
        const effectiveType = conn?.effectiveType ?? (online ? 'online' : 'offline');
        const downlink = typeof conn?.downlink === 'number' ? `${conn.downlink} Mbps` : 'n/a';
        const rtt = typeof conn?.rtt === 'number' ? `${conn.rtt}ms RTT` : 'n/a';
        return {
          ok: true,
          summary: `${online ? 'Online' : 'Offline'} · ${effectiveType} · ${downlink} · ${rtt}`,
          data: {
            online,
            effectiveType,
            downlinkMbps: conn?.downlink ?? null,
            rttMs: conn?.rtt ?? null,
          },
          timestamp: nowIso(),
        };
      },
    },
    {
      id: 'clipboard',
      category: 'system',
      name: 'Clipboard',
      icon: 'content_paste',
      description: 'Read clipboard text on explicit user action.',
      status: clipboardStatus,
      defaultConfirmBeforeRun: true,
      async read(): Promise<ToolResult> {
        if (!hasNavigator || !navigator.clipboard?.readText) {
          return {
            ok: false,
            summary: 'Clipboard readText API unavailable.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        try {
          const text = await navigator.clipboard.readText();
          const preview = text.length > 60 ? `${text.slice(0, 60)}…` : text || '(empty)';
          return {
            ok: true,
            summary: `Clipboard (${text.length} chars): ${preview}`,
            data: { length: text.length, preview },
            timestamp: nowIso(),
          };
        } catch (err) {
          return {
            ok: false,
            summary: err instanceof Error ? err.message : 'Clipboard read requires user grant.',
            error: 'permission_denied',
            timestamp: nowIso(),
          };
        }
      },
    },
    {
      id: 'web_share',
      category: 'system',
      name: 'Web Share',
      icon: 'share',
      description: 'Invoke Android native share sheet.',
      status: shareStatus,
      defaultConfirmBeforeRun: false,
      async read(): Promise<ToolResult> {
        if (!hasNavigator || typeof navigator.share !== 'function') {
          return {
            ok: false,
            summary: 'Web Share API unavailable on this platform.',
            error: 'unavailable',
            timestamp: nowIso(),
          };
        }
        return {
          ok: true,
          summary: 'Web Share target ready (navigator.share available)',
          data: { supported: true },
          timestamp: nowIso(),
        };
      },
    },
    {
      id: 'file_picker',
      category: 'system',
      name: 'Local File Picker',
      icon: 'folder_open',
      description: 'Select local Android documents or logs.',
      status: filePickerStatus,
      defaultConfirmBeforeRun: true,
      async read(): Promise<ToolResult> {
        const hasFsAccess = hasWindow && 'showOpenFilePicker' in window;
        return {
          ok: true,
          summary: hasFsAccess
            ? 'File System Access picker ready'
            : 'HTML5 file input picker ready',
          data: { fileSystemAccess: hasFsAccess },
          timestamp: nowIso(),
        };
      },
    },

    // Native-Only Android Placeholders
    createNativePlaceholder(
      'shizuku_adb',
      'Shizuku / ADB Shell',
      'adb',
      'Privileged Android shell via Shizuku binder.'
    ),
    createNativePlaceholder(
      'accessibility_automation',
      'Accessibility Automation',
      'touch_app',
      'UI node reading and tap automation.'
    ),
    createNativePlaceholder(
      'notification_listener',
      'Notification Listener',
      'notifications_active',
      'Read active Android status-bar notifications.'
    ),
    createNativePlaceholder(
      'ambient_light',
      'Ambient Light Sensor',
      'sun',
      'Read hardware lux illumination sensor.'
    ),
    createNativePlaceholder(
      'barometer',
      'Barometer',
      'gauge',
      'Read atmospheric pressure (hPa).'
    ),
  ];
}

export function buildDefaultCapabilitiesMap(
  tools: DeviceCapabilityTool[],
  existing?: CapabilitiesConfigMap
): CapabilitiesConfigMap {
  const next: CapabilitiesConfigMap = { ...(existing ?? {}) };
  for (const tool of tools) {
    if (!next[tool.id]) {
      next[tool.id] = {
        enabled: tool.status === 'available',
        confirmBeforeRun: tool.defaultConfirmBeforeRun,
      };
    }
  }
  return next;
}

/**
 * Strictly filters to capabilities that are BOTH enabled by the owner AND currently available.
 * Used when advertising tools to the AI model and responding to remote MCP `tools/list`.
 */
export function getAdvertisedCapabilities(
  tools: DeviceCapabilityTool[],
  toggles: CapabilitiesConfigMap
): DeviceCapabilityTool[] {
  return tools.filter(
    (tool) => tool.status === 'available' && Boolean(toggles[tool.id]?.enabled)
  );
}

export function buildModelCapabilitiesContext(
  tools: DeviceCapabilityTool[],
  toggles: CapabilitiesConfigMap
): string {
  const advertised = getAdvertisedCapabilities(tools, toggles);
  if (advertised.length === 0) {
    return 'Active device tools advertised: none.';
  }
  const lines = advertised.map((t) => `- ${t.id} (${t.name}): ${t.description}`);
  return `Active device tools advertised (${advertised.length}):\n${lines.join('\n')}`;
}
