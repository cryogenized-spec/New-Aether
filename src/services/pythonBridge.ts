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
  'matplotlib',
  'openpyxl',
  'qrcode',
  'sqlite3',
  'zipfile',
] as const;

let activeBackend: PythonBackendKind = 'sandbox-bridge';

export function getPythonBackend(): PythonBackendKind {
  return activeBackend;
}

export function setPythonBackend(kind: PythonBackendKind): void {
  activeBackend = kind;
}

/**
 * Single `runPython(code)` tool bridge so WebAssembly (Pyodide) can be swapped
 * for native Android (Chaquopy) later without changing callers.
 */
export async function runPython(_code: string): Promise<PythonExecutionResult> {
  return { stdout: 'No Python runtime is installed. Native Chaquopy or an explicitly installed Pyodide runtime is required.', stderr: 'Python unavailable', exitCode: 1, durationMs: 0, backend: activeBackend, loadedPackages: [] };
}
