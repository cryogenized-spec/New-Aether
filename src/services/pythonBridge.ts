export type PythonBackendKind = 'sandbox-bridge' | 'pyodide' | 'chaquopy';

export interface PythonExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
  backend: PythonBackendKind;
  loadedPackages: string[];
  generatedArtifact?: {
    filename: string;
    type: 'image' | 'doc' | 'data' | 'script';
    summary: string;
  };
}

export const PRELOADED_PYTHON_PACKAGES = [
  'Pillow',
  'fpdf2',
  'openpyxl',
  'qrcode',
  'sqlite3',
  'zipfile',
] as const;

let activeBackend: PythonBackendKind =
  typeof window !== 'undefined' && Boolean(window.AetherAndroidPython?.run)
    ? 'chaquopy'
    : 'sandbox-bridge';

export function getPythonBackend(): PythonBackendKind {
  if (typeof window !== 'undefined' && window.AetherAndroidPython?.run) {
    return 'chaquopy';
  }
  return activeBackend;
}

export function setPythonBackend(kind: PythonBackendKind): void {
  activeBackend = kind;
}

/**
 * Single `runPython(code)` tool bridge:
 * - In the packaged Xiaomi Redmi 15 4G APK, executes natively via embedded Chaquopy Python 3.12 (arm64-v8a).
 * - In browser PWA mode, reports honestly that native Chaquopy is required.
 */
export async function runPython(code: string): Promise<PythonExecutionResult> {
  const start = performance.now();
  if (typeof window !== 'undefined' && window.AetherAndroidPython?.run) {
    try {
      const raw = window.AetherAndroidPython.run(code);
      const parsed = JSON.parse(raw) as Partial<PythonExecutionResult>;
      return {
        stdout: typeof parsed.stdout === 'string' ? parsed.stdout : '',
        stderr: typeof parsed.stderr === 'string' ? parsed.stderr : '',
        exitCode: typeof parsed.exitCode === 'number' ? parsed.exitCode : 0,
        durationMs:
          typeof parsed.durationMs === 'number'
            ? parsed.durationMs
            : Math.round(performance.now() - start),
        backend: 'chaquopy',
        loadedPackages: Array.isArray(parsed.loadedPackages)
          ? parsed.loadedPackages
          : [...PRELOADED_PYTHON_PACKAGES],
        ...(parsed.generatedArtifact ? { generatedArtifact: parsed.generatedArtifact } : {}),
      };
    } catch (err: unknown) {
      return {
        stdout: '',
        stderr: err instanceof Error ? err.message : 'Chaquopy execution bridge failed.',
        exitCode: 1,
        durationMs: Math.round(performance.now() - start),
        backend: 'chaquopy',
        loadedPackages: [],
      };
    }
  }

  return {
    stdout:
      'No Python runtime is installed in browser mode. Install the arm64-v8a Android APK (embedded Chaquopy Python 3.12) to run Python natively on-device.',
    stderr: 'Python unavailable in browser PWA',
    exitCode: 1,
    durationMs: 0,
    backend: activeBackend,
    loadedPackages: [],
  };
}
