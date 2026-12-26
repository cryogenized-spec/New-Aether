package com.aetherdeck.assistant

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.AlarmClock
import android.provider.Settings
import android.webkit.JavascriptInterface
import com.chaquo.python.Python
import org.json.JSONArray
import org.json.JSONObject

class AetherNativeBridge(
    private val context: Context,
    private val onRequestPermissions: (() -> Unit)? = null,
    private val onDismissOverlay: (() -> Unit)? = null,
    private val onExpandToApp: ((String) -> Unit)? = null
) {
    @JavascriptInterface
    fun isNativeApk(): Boolean = true

    @JavascriptInterface
    fun getDeviceAbi(): String = BuildConfig.TARGET_ABI

    @JavascriptInterface
    fun startTimer(seconds: Int, label: String): Boolean {
        val safeSeconds = seconds.coerceIn(1, 86400)
        val safeLabel = label.trim().take(64).ifBlank { "Aether Timer" }
        return try {
            val intent = Intent(AlarmClock.ACTION_SET_TIMER).apply {
                putExtra(AlarmClock.EXTRA_LENGTH, safeSeconds)
                putExtra(AlarmClock.EXTRA_MESSAGE, safeLabel)
                putExtra(AlarmClock.EXTRA_SKIP_UI, true)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun setAlarm(hour: Int, minutes: Int, label: String): Boolean {
        val safeHour = hour.coerceIn(0, 23)
        val safeMinutes = minutes.coerceIn(0, 59)
        val safeLabel = label.trim().take(64).ifBlank { "Aether Alarm" }
        return try {
            val intent = Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, safeHour)
                putExtra(AlarmClock.EXTRA_MINUTES, safeMinutes)
                putExtra(AlarmClock.EXTRA_MESSAGE, safeLabel)
                putExtra(AlarmClock.EXTRA_SKIP_UI, false)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun requestRuntimePermissions() {
        onRequestPermissions?.invoke()
    }

    @JavascriptInterface
    fun openAssistantSettings() {
        try {
            val intent = Intent(Settings.ACTION_VOICE_INPUT_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Throwable) {
            val fallback = Intent(Settings.ACTION_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(fallback)
        }
    }

    @JavascriptInterface
    fun openNotificationAccessSettings() {
        try {
            val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        } catch (_: Throwable) {
            // ignore
        }
    }

    @JavascriptInterface
    fun requestAssistContext(): String = AssistContextStore.getLatestAssistJson()

    @JavascriptInterface
    fun dismissAssistOverlay() {
        onDismissOverlay?.invoke()
    }

    @JavascriptInterface
    fun expandToFullApp(prompt: String) {
        if (onExpandToApp != null) {
            onExpandToApp.invoke(prompt)
            return
        }
        val uriBuilder = Uri.parse("aether://chat").buildUpon()
        if (prompt.isNotBlank()) {
            uriBuilder.appendQueryParameter("prompt", prompt.take(500))
        }
        val intent = Intent(Intent.ACTION_VIEW, uriBuilder.build(), context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        context.startActivity(intent)
        onDismissOverlay?.invoke()
    }
}

class AetherPythonJsBridge {
    @JavascriptInterface
    fun run(code: String): String {
        return try {
            val py = Python.getInstance()
            val module = py.getModule("aether_runner")
            module.callAttr("run_snippet", code).toString()
        } catch (t: Throwable) {
            JSONObject().apply {
                put("stdout", "")
                put("stderr", t.message ?: "Chaquopy execution failed")
                put("exitCode", 1)
                put("durationMs", 0)
                put("backend", "chaquopy")
                put("loadedPackages", JSONArray())
            }.toString()
        }
    }

    @JavascriptInterface
    fun getPackages(): String {
        return JSONArray(listOf("Pillow", "fpdf2", "openpyxl", "qrcode", "sqlite3", "zipfile")).toString()
    }
}

class AetherInboxJsBridge {
    @JavascriptInterface
    fun isNotificationListenerReady(): Boolean = AetherNotificationListenerService.isConnected

    @JavascriptInterface
    fun sendDirectReply(replyKey: String, text: String): Boolean {
        return AetherNotificationListenerService.sendDirectReply(replyKey, text)
    }
}
