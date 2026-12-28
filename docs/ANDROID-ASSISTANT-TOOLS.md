# Compact Android assistant tool integration

Aether uses the existing default NVIDIA Nemotron model and honors the active conversation model selection. With NVIDIA, typed requests in the compact panel use model function calling. The model receives only supported tools relevant to the current explicit action request (read-only clock/weather tools remain available); ordinary, hypothetical, negated, and instructional questions cannot directly execute an Android action. Explicit quick chips are local commands. Clear offline timer/field shortcuts and alternate-provider shortcuts remain available, while model-driven Android tool calls remain NVIDIA-only.

## Clock and assistant lifecycle

Timer arguments must be whole seconds from 1 through 86,400, the documented Android Clock range. Explicit numeric commands are cross-checked against the returned model duration: 15 minutes is 900 seconds. Invalid/mismatched durations are rejected, not clamped. Clock requests are queued on Android's main thread and the JavaScript bridge returns a job ID immediately; the client asynchronously polls for a result. This avoids blocking WebView on the UI thread. Android accepts a timer intent, then the app separately requests the Clock timers screen. If opening the screen fails after creation, the result reports partial success; it does not repeat the timer. The OS intent handoff does not independently prove a running countdown. Alarm UI may require confirmation.

Closing or expanding the overlay, native hide/pause, or React unmount cancels pending inference and queued native actions. A native generation prevents stale work surviving a hide/reopen. Once Android has accepted an action it cannot be undone by dismissing Aether; check Clock before retrying. Identical calls in a single model batch are deduplicated and follow-up requests cannot execute further device actions. The native voice window now explicitly permits keyboard input and resize.

The existing SET_ALARM permission covers delegated Clock intents. Local weather uses the existing location permission and Open-Meteo outdoor weather data (not a phone sensor); grant permission in the full app if necessary.

## Validation

- TypeScript check and web/server production build.
- Assistant QA: exact 900-second tool round trip, false-positive parsing, invalid/out-of-range duration, model duration mismatch, duplicate IDs/arguments, cancellation of a late response and queued native task, partial foreground failure, permission error and field-tool callback. All inference/device calls in this suite are mocked.
- NVIDIA, Worker, stabilization and scheduler QA.
- The APK workflow is now configured to build/test debug APKs for pull requests targeting main, in addition to its existing main/manual triggers. Release signing remains manual-only.

Physical Redmi/HyperOS verification is still required: hold the Square assistant gesture, tap/type in the inline field, submit a normal question, ask for a 15-minute timer and confirm one foreground countdown, open level and OCR, request local weather with location granted/denied, and dismiss during inference. Verify current phone APK version and signing before installation. GitHub main's native version is 1.0.10; prior laptop work reportedly had a newer build. Reconcile against laptop source before installation. No APK deployment or live inference is implied by the mocked QA.

Android references: https://developer.android.com/reference/android/provider/AlarmClock and https://developer.android.com/reference/android/service/voice/VoiceInteractionSession
