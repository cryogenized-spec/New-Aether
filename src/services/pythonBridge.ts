import { apiFetch } from './apiFetch';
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

export async function runPython(code: string, signal?: AbortSignal): Promise<PythonExecutionResult> {
  const start = performance.now();
  try {
    const response = await apiFetch('/api/python/run', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({code}), signal });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Desktop sandbox unavailable');
    if (data.backend !== 'sandbox-bridge' || typeof data.exitCode !== 'number') throw new Error('Invalid sandbox response');
    return { stdout: String(data.stdout ?? ''), stderr: String(data.stderr ?? ''), exitCode: data.exitCode,
      durationMs: Number(data.durationMs) || Math.round(performance.now() - start), backend: 'sandbox-bridge', loadedPackages: [] };
  } catch (error) {
    return { stdout: '', stderr: error instanceof Error ? error.message : 'Desktop sandbox unavailable',
      exitCode: 1, durationMs: Math.round(performance.now() - start), backend: 'sandbox-bridge', loadedPackages: [] };
  }
}
