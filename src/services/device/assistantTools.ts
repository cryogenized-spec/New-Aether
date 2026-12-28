import type { FieldToolId } from '../../types';
import { startAndroidTimer, awaitClockRequest, MAX_ANDROID_TIMER_SECONDS, type NativeAndroidBridge } from './androidNativeBridge';

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const tool = (name: string, description: string, parameters: Record<string, unknown>) => ({ type: 'function', function: { name, description, parameters } });
export const ASSISTANT_DEVICE_TOOLS = [
  tool('android_start_timer', 'Start a timer on this phone and show its Clock timer screen. Only on an explicit user request.', object({ seconds: { type: 'integer', minimum: 1, maximum: MAX_ANDROID_TIMER_SECONDS }, label: { type: 'string' } }, ['seconds'])),
  tool('android_set_alarm', 'Request an alarm in the phone Clock app using local 24-hour time. Ask if the time is ambiguous.', object({ hour: { type: 'integer', minimum: 0, maximum: 23 }, minutes: { type: 'integer', minimum: 0, maximum: 59 }, label: { type: 'string' } }, ['hour', 'minutes'])),
  tool('android_open_clock', 'Open the phone Clock app to alarms or timers.', object({ screen: { type: 'string', enum: ['alarms', 'timers'] } }, ['screen'])),
  tool('android_open_field_tool', 'Open an Aether phone tool when the user asks for it.', object({ tool: { type: 'string', enum: ['bubble_level', 'ocr_reader', 'qr_scanner'] } }, ['tool'])),
  tool('android_get_local_weather', 'Read the phone location with Android permission and fetch local outdoor weather and temperature. This is weather data, not a phone temperature sensor.', object({})),
  tool('android_get_time', 'Read this phone local date, time and timezone.', object({})),
];
export const DEVICE_TOOL_NAMES = new Set(ASSISTANT_DEVICE_TOOLS.map(t => t.function.name));
export interface AssistantToolResult { id: string; name: string; args: Record<string, unknown>; result: string }

export async function executeAssistantDeviceTool(
  name: string, args: Record<string, unknown>, native: NativeAndroidBridge | undefined,
  openFieldTool: ((tool: FieldToolId) => void) | undefined,
  signal: AbortSignal,
): Promise<string> {
  const integer = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
  const label = typeof args.label === 'string' ? args.label : 'Aether';
  try {
    if (signal.aborted) throw new Error('Request cancelled.');
    switch (name) {
      case 'android_start_timer': {
        if (!integer(args.seconds, 1, MAX_ANDROID_TIMER_SECONDS)) throw new Error('Invalid timer duration; no timer requested.');
        const response = await startAndroidTimer(args.seconds as number, label, signal, native);
        return JSON.stringify(response);
      }
      case 'android_set_alarm': {
        if (!integer(args.hour, 0, 23) || !integer(args.minutes, 0, 59)) throw new Error('Invalid alarm time; no alarm requested.');
        if (!native?.queueAlarm) throw new Error('Alarm requires the updated Android app.');
        return JSON.stringify(await awaitClockRequest(native, () => native.queueAlarm!(args.hour as number, args.minutes as number, label), signal));
      }
      case 'android_open_clock': {
        if (!['alarms', 'timers'].includes(String(args.screen)) || !native?.queueOpenClock) throw new Error('Clock screen unavailable.');
        return JSON.stringify(await awaitClockRequest(native, () => native.queueOpenClock!(String(args.screen)), signal));
      }
      case 'android_open_field_tool': {
        if (!['bubble_level', 'ocr_reader', 'qr_scanner'].includes(String(args.tool)) || !openFieldTool) throw new Error('Field tool unavailable.');
        openFieldTool(args.tool as FieldToolId);
        return JSON.stringify({ ok: true, opened: args.tool });
      }
      case 'android_get_time':
        return JSON.stringify({ time: new Date().toString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      case 'android_get_local_weather': {
        if (!navigator.geolocation) throw new Error('Phone location unavailable.');
        const position = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, error => reject(new Error(error.code === 1 ? 'Location permission denied. Open the full Aether app and grant location permission.' : error.message || 'Unable to read phone location.')), { enableHighAccuracy: false, maximumAge: 0, timeout: 15000 }));
        if (signal.aborted) throw new Error('Request cancelled.');
        const url = new URL('https://api.open-meteo.com/v1/forecast');
        url.searchParams.set('latitude', position.coords.latitude.toFixed(2));
        url.searchParams.set('longitude', position.coords.longitude.toFixed(2));
        url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code');
        url.searchParams.set('timezone', 'auto');
        const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]), redirect: 'error' });
        if (!response.ok) throw new Error('Weather service unavailable.');
        const data = await response.json();
        return JSON.stringify({ ok: true, current: data.current, units: data.current_units, timezone: data.timezone, source: 'Open-Meteo outdoor weather model using phone location; not a temperature sensor' });
      }
      default: throw new Error('Unknown phone tool.');
    }
  } catch (error) {
    return JSON.stringify({ ok: false, error: error instanceof Error ? error.message : 'Phone tool failed. Check location permission in Aether settings.' });
  }
}
