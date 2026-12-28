# Compact Android assistant tool integration

Holding the configured Android assistant shortcut opens the existing compact sheet. The sheet keeps conversation history and the selected model; NVIDIA requests now advertise available phone tools and return pending calls to the phone. The phone validates and executes each call, then sends the result back as a tool message. The completion request omits device actions so it cannot repeat a timer or alarm. A failed completion preserves the local execution results and performs no automatic retry.

Supported tools: start timer, request alarm, open Clock alarms/timers, open bubble level/OCR/QR, read device time, and read local outdoor weather using permissioned phone location and Open-Meteo. Native methods are advertised only when present. Model-driven device calls currently use the existing NVIDIA adapter; other model adapters retain their existing behavior. Direct timer and field-tool commands continue to work without inference.

Timers use exact integer seconds (15 minutes = 900), request immediate start via ACTION_SET_TIMER, and then send ACTION_SHOW_TIMERS. The assistant session launches Clock through startAssistantActivity on the main thread and dismisses its sheet after dispatch. No new timer is created if showing its screen fails. Clock acceptance is reported as a request handoff, not independent confirmation of a running countdown. OEM Clock behavior remains a physical-device check.

SET_ALARM is already declared in AndroidManifest.xml. This path delegates scheduling to Clock and does not add an exact-alarm permission. Local weather needs the existing Android location permission. If it has not been granted, open the full app and grant location; the compact voice session cannot itself present a runtime permission dialog. Weather failures and denied permission return errors, without an invented temperature. Weather temperature is outdoor model data, not a phone ambient sensor.

Validation completed in the cloud workspace:

- npm run lint
- npm run build
- node --import tsx scripts/assistant-tools-qa.mjs
- node --import tsx scripts/nvidia-qa.mjs
- node --import tsx scripts/worker-qa.mjs

The integration test exercises compact client -> Worker -> NVIDIA adapter -> phone dispatcher -> tool-result continuation with all network inference/device operations mocked. It checks 900-second dispatch, malformed duration rejection, permission failure, bubble-level callback, and no duplicate timer after a failed follow-up.

Not completed: Android/Kotlin build, real model test, installed overlay reproduction, clock dispatch on Redmi/HyperOS, and location-permission behavior on the phone. The HP OMEN terminal connector was offline. This work is based on GitHub main 1577393c92da2a286aae1833a81a2c6e7495cfd4 (Android source labelled 1.0.10); reconcile it against newer local work before creating or installing an APK. Do not replace the newer installed app with a build of this older snapshot.

Physical checks after reconciliation:

1. Hold the square assistant button, submit a general question, and verify a response or a specific configuration/network error.
2. Ask for a 15-minute timer; verify one 15:00 countdown appears in the foreground. Remove the test timer afterwards.
3. Request an alarm, confirm the time in Clock, then remove the test alarm.
4. Ask to open the bubble level and verify its sensor responds.
5. With location granted, ask for local weather; repeat with location denied and verify an honest permission error.
6. Test offline and a disabled/missing Clock app; verify no false completion and no automatic retry.

Android intent reference: https://developer.android.com/reference/android/provider/AlarmClock
Assistant activity reference: https://developer.android.com/reference/android/service/voice/VoiceInteractionSession
