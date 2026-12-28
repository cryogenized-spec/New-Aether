import { requestedDeviceActions, parseQuickTimerCommand } from './androidNativeBridge';
import { apiFetch } from '../apiFetch';
import type { ProviderStreamRequest } from '../providers/types';
import type { FieldToolId } from '../../types';
import { ASSISTANT_DEVICE_TOOLS, executeAssistantDeviceTool, type AssistantToolResult } from './assistantTools';

export async function runCompactAgent(
  request: ProviderStreamRequest,
  openFieldTool: ((tool: FieldToolId) => void) | undefined,
  signal: AbortSignal,
): Promise<string> {
  const native = window.AetherNative;
  const actions = requestedDeviceActions(request.message);
  const explicitTimer = parseQuickTimerCommand(request.message);
  const clockReady = !!native?.pollClockRequest && !!native?.cancelClockRequest;
  const available = ASSISTANT_DEVICE_TOOLS.filter(({ function: { name } }) => {
    if (name === 'android_start_timer') return actions.has(name) && clockReady && !!native?.queueTimer;
    if (name === 'android_set_alarm') return actions.has(name) && clockReady && !!native?.queueAlarm;
    if (name === 'android_open_clock') return actions.has(name) && clockReady && !!native?.queueOpenClock;
    if (name === 'android_open_field_tool') return actions.has(name) && !!openFieldTool;
    if (name === 'android_get_local_weather') return !!navigator.geolocation;
    return true;
  }).map(t => t.function.name);
  let results: AssistantToolResult[] = [];
  let report = '';
  // One device batch, followed by a completion with device actions disabled.
  // No network retries: losing a reply must never create a second timer/alarm.
  for (let turn = 0; turn < 2; turn++) {
    try {
      signal.throwIfAborted();
      const response = await apiFetch('/api/chat', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...request, deviceTools: turn === 0 ? available : [], deviceToolResults: results }),
      });
      const data = await response.json();
      signal.throwIfAborted();
      if (!response.ok) throw new Error(data.error || 'Agent request failed.');
      const calls = Array.isArray(data.toolCalls) ? data.toolCalls : [];
      const pending = calls.filter(c => c && typeof c.result !== 'string');
      if (!pending.length) return String(data.text || report || 'The agent returned no answer. Please try again.');
      if (turn > 0) throw new Error('Agent requested another action after execution; it was not repeated.');
      results = [];
      const seen = new Set<string>();
      const dispatched = new Set<string>();
      for (const call of calls) {
        signal.throwIfAborted();
        if (!call || typeof call.id !== 'string' || seen.has(call.id)) continue;
        seen.add(call.id);
        const args = call.args && typeof call.args === 'object' && !Array.isArray(call.args) ? call.args : {};
        const signature = JSON.stringify([call.name, Object.entries(args).sort(([a], [b]) => a.localeCompare(b))]);
        const duplicate = dispatched.has(signature);
        if (typeof call.result !== 'string') dispatched.add(signature);
        const result = typeof call.result === 'string' ? call.result
          : duplicate ? JSON.stringify({ ok: false, error: 'Identical tool request already handled; no duplicate action was dispatched.' })
          : call.name === 'android_start_timer' && explicitTimer && args.seconds !== explicitTimer.seconds
            ? JSON.stringify({ ok: false, error: 'Requested timer duration does not match the user command; no timer requested.' })
          : available.includes(call.name) ? await executeAssistantDeviceTool(call.name, args, native, openFieldTool, signal)
          : JSON.stringify({ ok: false, error: 'Tool unavailable on this phone.' });
        results.push({ id: call.id, name: call.name, args, result });
      }
      report = results.map(c => `${c.name}: ${c.result}`).join('\n');
    } catch (error) {
      if (signal.aborted) throw error;
      if (report) return `${report}\n\nThe action results above were received, but the agent follow-up failed. No actions were retried.`;
      throw error;
    }
  }
  return report;
}
