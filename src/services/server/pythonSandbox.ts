import { spawn } from 'node:child_process';

export interface SandboxResult {
  stdout: string; stderr: string; exitCode: number; durationMs: number;
  backend: 'sandbox-bridge'; loadedPackages: string[];
}
let running = false;
export async function runDesktopPython(code: string, signal?: AbortSignal): Promise<SandboxResult> {
  const started = Date.now();
  const result = (stdout: string, stderr: string, exitCode: number): SandboxResult => ({
    stdout, stderr, exitCode, durationMs: Date.now() - started,
    backend: 'sandbox-bridge', loadedPackages: [],
  });
  if (!code.trim() || Buffer.byteLength(code) > 32_768) return result('', 'Invalid or oversized Python snippet.', 1);
  if (running) return result('', 'Sandbox is busy; wait for the current execution.', 1);
  if (signal?.aborted) return result('', 'Cancelled.', 1);
  running = true;
  try {
    return await new Promise<SandboxResult>((resolve) => {
      // Fail closed: no fallback to the host interpreter. No host home, keyring,
      // environment, sockets, or network; writable temporary storage is bounded.
      const child = spawn('/usr/bin/systemd-run', [
        '--user', '--scope', '--quiet', '--collect', '-p', 'TasksMax=16', '-p', 'MemoryMax=384M', '-p', 'MemorySwapMax=0', '-p', 'RuntimeMaxSec=10s',
        '/usr/bin/prlimit', '--as=268435456', '--cpu=5', '--fsize=1048576', '--nofile=64',
        '--', '/usr/bin/bwrap', '--unshare-all', '--unshare-user', '--disable-userns', '--die-with-parent',
        '--new-session', '--cap-drop', 'ALL', '--clearenv',
        '--ro-bind', '/usr/bin', '/usr/bin', '--ro-bind', '/usr/lib', '/usr/lib',
        '--ro-bind', '/lib', '/lib', '--ro-bind', '/lib64', '/lib64',
        '--proc', '/proc', '--dev', '/dev', '--size', '16777216', '--tmpfs', '/tmp',
        '--setenv', 'PATH', '/usr/bin', '--setenv', 'HOME', '/tmp', '--chdir', '/tmp',
        '/usr/bin/python3', '-I', '-B', '-',
      ], { env: { PATH: '/usr/bin', XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || '/run/user/' + process.getuid?.(), DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS || 'unix:path=/run/user/' + process.getuid?.() + '/bus' }, stdio: ['pipe', 'pipe', 'pipe'], cwd: '/tmp' });
      let stdout = '', stderr = '', stopped = '';
      let settled = false;
      const stop = (reason: string) => { if (!stopped) { stopped = reason; child.kill('SIGKILL'); } };
      const cancel = () => stop('Execution cancelled.');
      const timer = setTimeout(() => stop('Execution timed out.'), 8000);
      signal?.addEventListener('abort', cancel, { once: true });
      const finish = (exitCode: number) => {
        if (settled) return;
        settled = true; clearTimeout(timer); signal?.removeEventListener('abort', cancel);
        resolve(result(stdout, stopped || stderr, stopped ? 1 : exitCode));
      };
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString(); if (Buffer.byteLength(stdout) > 32000) { stdout = stdout.slice(0, 32000); stop('Output limit reached.'); }
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString(); if (Buffer.byteLength(stderr) > 8000) { stderr = stderr.slice(0, 8000); stop('Error output limit reached.'); }
      });
      child.stdin.on('error', () => {}); // A failed sandbox startup may close stdin.
      child.on('error', () => { stopped = 'Isolated runtime unavailable; no code was run on the host.'; finish(1); });
      child.on('close', (code) => finish(code ?? 1));
      child.stdin.end(code);
    });
  } finally { running = false; }
}
