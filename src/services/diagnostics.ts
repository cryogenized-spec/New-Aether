export function diagnosticJson(value: unknown): string {
  const safe = JSON.stringify(value, (key, val) => /^(authorization|api[_-]?key|access[_-]?token|refresh[_-]?token|pairing[_-]?token|password|secret|audio_b64|audioBase64)$/i.test(key) ? '[REDACTED]' : val, 2) || '';
  return safe.replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer [REDACTED]').replace(/\b(?:sk-|gsk_|nvapi-)[A-Za-z0-9_-]{12,}/g, '[REDACTED KEY]');
}
export async function copyDiagnostic(text: string): Promise<void> {
  if (window.AetherNative?.copyDiagnosticText) { window.AetherNative.copyDiagnosticText(text); return; }
  await navigator.clipboard.writeText(text);
}
