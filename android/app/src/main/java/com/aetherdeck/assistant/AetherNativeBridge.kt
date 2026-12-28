package com.aetherdeck.assistant

import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit
import android.net.Uri
import android.provider.AlarmClock
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

class AetherNativeBridge(
    private val context: Context,
    private val onRequestPermissions: (() -> Unit)? = null,
    private val onDismissOverlay: (() -> Unit)? = null,
    private val onExpandToApp: ((String) -> Unit)? = null,
    private val onLaunchAssistantActivity: ((Intent) -> Unit)? = null
) {
    private val accessAlias = "aether_backend_access_v1"
    private val accessPrefs get() = context.getSharedPreferences("aether_secure_access", Context.MODE_PRIVATE)
    private fun validOrigin(origin: String): Boolean {
        val uri = Uri.parse(origin)
        return uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.userInfo == null &&
            uri.path.isNullOrEmpty() && uri.query == null && uri.fragment == null
    }
    private fun accessKey(create: Boolean): SecretKey? {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val current = store.getKey(accessAlias, null) as? SecretKey
        if (current != null || !create) return current
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(accessAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build())
        return generator.generateKey()
    }
    @JavascriptInterface
    fun saveServerAccess(origin: String, token: String): Boolean {
        if (!validOrigin(origin) || token.isBlank() || token.length > 4096) return false
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, accessKey(true))
            cipher.updateAAD(origin.toByteArray(Charsets.UTF_8))
            val encrypted = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
            accessPrefs.edit().putString("origin", origin)
                .putString("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                .putString("ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit()
        } catch (_: Exception) { false }
    }
    @JavascriptInterface
    fun loadServerAccess(origin: String): String {
        if (!validOrigin(origin) || accessPrefs.getString("origin", null) != origin) return ""
        return try {
            val key = accessKey(false) ?: return ""
            val iv = Base64.decode(accessPrefs.getString("iv", "") ?: "", Base64.NO_WRAP)
            val encrypted = Base64.decode(accessPrefs.getString("ciphertext", "") ?: "", Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            cipher.updateAAD(origin.toByteArray(Charsets.UTF_8))
            String(cipher.doFinal(encrypted), Charsets.UTF_8)
        } catch (_: Exception) { "" }
    }
    @JavascriptInterface
    fun clearServerAccess(): Boolean = accessPrefs.edit().clear().commit()

    private val voicePrefs get() = context.getSharedPreferences("aether_secure_voice", Context.MODE_PRIVATE)
    private val voiceRunning = AtomicBoolean(false)
    private val voiceConnection = AtomicReference<HttpsURLConnection?>(null)
    @Volatile private var voiceJob = ""
    @Volatile private var voiceResult = ""
    private val voiceAad = "aether-groq-voice-v1".toByteArray(Charsets.UTF_8)

    @JavascriptInterface
    fun saveGroqVoiceKey(value: String): Boolean {
        val token = value.trim()
        if (token.isBlank() || token.length > 4096 || token.any { it.isWhitespace() }) return false
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, accessKey(true))
            cipher.updateAAD(voiceAad)
            val encrypted = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
            voicePrefs.edit().putString("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                .putString("ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit()
        } catch (_: Exception) { false }
    }
    private fun groqVoiceKey(): String {
        return try {
            val key = accessKey(false) ?: return ""
            val iv = Base64.decode(voicePrefs.getString("iv", "") ?: "", Base64.NO_WRAP)
            val encrypted = Base64.decode(voicePrefs.getString("ciphertext", "") ?: "", Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            cipher.updateAAD(voiceAad)
            String(cipher.doFinal(encrypted), Charsets.UTF_8)
        } catch (_: Exception) { "" }
    }
    @JavascriptInterface
    fun hasGroqVoiceKey(): Boolean = groqVoiceKey().isNotBlank()

    @JavascriptInterface
    fun clearGroqVoiceKey(): Boolean = voicePrefs.edit().clear().commit()

    @JavascriptInterface
    fun startGroqTranscription(audioBase64: String, mimeType: String): String {
        val token = groqVoiceKey()
        if (token.isBlank() || audioBase64.isBlank() || audioBase64.length > 34_952_540) return ""
        if (!voiceRunning.compareAndSet(false, true)) return ""
        val job = UUID.randomUUID().toString()
        voiceJob = job
        voiceResult = ""
        Thread {
            var connection: HttpsURLConnection? = null
            val start = System.currentTimeMillis()
            fun publish(result: JSONObject) { if (voiceJob == job) voiceResult = result.toString() }
            try {
                val audio = Base64.decode(audioBase64, Base64.DEFAULT)
                if (audio.size > 25_000_000) throw IllegalArgumentException("Audio too large")
                val type = mimeType.substringBefore(';').lowercase()
                val extension = when (type) {
                    "audio/webm", "video/webm" -> "webm"
                    "audio/ogg", "application/ogg" -> "ogg"
                    "audio/wav", "audio/x-wav" -> "wav"
                    "audio/mp4", "audio/m4a", "audio/x-m4a" -> "m4a"
                    "audio/mpeg" -> "mp3"
                    "audio/flac" -> "flac"
                    else -> "webm"
                }
                val boundary = "Aether" + UUID.randomUUID().toString().replace("-", "")
                val url = URL("https://api.groq.com/openai/v1/audio/transcriptions")
                val conn = url.openConnection() as HttpsURLConnection
                connection = conn
                voiceConnection.set(conn)
                conn.requestMethod = "POST"
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 12_000
                conn.readTimeout = 35_000
                conn.doOutput = true
                conn.setRequestProperty("Authorization", "Bearer " + token)
                conn.setRequestProperty("Content-Type", "multipart/form-data; boundary=" + boundary)
                conn.setChunkedStreamingMode(16384)
                conn.outputStream.use { out ->
                    fun part(name: String, value: String) {
                        out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + name + "\"\r\n\r\n" + value + "\r\n").toByteArray(Charsets.UTF_8))
                    }
                    part("model", "whisper-large-v3-turbo")
                    part("response_format", "json")
                    out.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"file\"; filename=\"recording." + extension + "\"\r\nContent-Type: application/octet-stream\r\n\r\n").toByteArray(Charsets.UTF_8))
                    out.write(audio)
                    out.write(("\r\n--" + boundary + "--\r\n").toByteArray(Charsets.UTF_8))
                }
                val status = conn.responseCode
                if (status in 200..299) {
                    val body = conn.inputStream.bufferedReader().use { it.readText() }
                    val text = JSONObject(body).optString("text")
                    publish(JSONObject().put("text", text).put("providerUsed", "groq")
                        .put("failedOver", false).put("latencyMs", System.currentTimeMillis() - start))
                } else {
                    val error = when (status) {
                        401, 403 -> "Groq rejected the device voice key. Check it in Lockbox."
                        429 -> "Groq voice quota reached. Try again later."
                        else -> "Groq voice transcription HTTP " + status
                    }
                    publish(JSONObject().put("status", status).put("error", error))
                }
            } catch (_: Exception) {
                publish(JSONObject().put("status", 503).put("error", "Direct Groq voice request failed. Check network and recording size."))
            } finally {
                connection?.disconnect()
                voiceConnection.set(null)
                voiceRunning.set(false)
            }
        }.start()
        return job
    }

    @JavascriptInterface
    fun pollGroqTranscription(job: String): String {
        if (job != voiceJob) return JSONObject().put("status", 409).put("error", "Voice request no longer active.").toString()
        val result = voiceResult
        if (result.isNotEmpty()) { voiceResult = ""; return result }
        return ""
    }

    @JavascriptInterface
    fun cancelGroqTranscription(job: String) {
        if (job == voiceJob) { voiceConnection.get()?.disconnect(); voiceJob = ""; voiceResult = "" }
    }

    @JavascriptInterface
    fun isNativeApk(): Boolean = true

    @JavascriptInterface
    fun getDeviceAbi(): String = BuildConfig.TARGET_ABI

    // JavascriptInterface runs off the UI thread. Dispatch Clock through the active
    // voice session when present, so Android recognizes the assistant launch.
    private fun launchClock(action: () -> Unit): Boolean {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return try { action(); true } catch (_: Exception) { false }
        }
        val task = FutureTask<Boolean> { try { action(); true } catch (_: Exception) { false } }
        Handler(Looper.getMainLooper()).post(task)
        return try { task.get(5, TimeUnit.SECONDS) } catch (_: Exception) { task.cancel(false); false }
    }

    private fun launchClockIntent(intent: Intent) {
        if (onLaunchAssistantActivity != null) onLaunchAssistantActivity.invoke(intent)
        else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    @JavascriptInterface
    fun startTimer(seconds: Int, label: String): Boolean {
        if (seconds <= 0) return false
        val safeLabel = label.trim().take(64).ifBlank { "Aether Timer" }
        return launchClock {
            launchClockIntent(Intent(AlarmClock.ACTION_SET_TIMER).apply {
                putExtra(AlarmClock.EXTRA_LENGTH, seconds)
                putExtra(AlarmClock.EXTRA_MESSAGE, safeLabel)
                // Start immediately, then bring the timers screen forward separately.
                putExtra(AlarmClock.EXTRA_SKIP_UI, true)
            })
            // A failure to show the screen must never retry timer creation.
            try { launchClockIntent(Intent(AlarmClock.ACTION_SHOW_TIMERS)) } catch (_: Exception) {}
            onDismissOverlay?.invoke()
        }
    }

    @JavascriptInterface
    fun openClock(screen: String): Boolean {
        val action = when (screen) {
            "timers" -> AlarmClock.ACTION_SHOW_TIMERS
            "alarms" -> AlarmClock.ACTION_SHOW_ALARMS
            else -> return false
        }
        return launchClock {
            launchClockIntent(Intent(action))
            onDismissOverlay?.invoke()
        }
    }

    @JavascriptInterface
    fun setAlarm(hour: Int, minutes: Int, label: String): Boolean {
        if (hour !in 0..23 || minutes !in 0..59) return false
        val safeLabel = label.trim().take(64).ifBlank { "Aether Alarm" }
        return launchClock {
            launchClockIntent(Intent(AlarmClock.ACTION_SET_ALARM).apply {
                putExtra(AlarmClock.EXTRA_HOUR, hour)
                putExtra(AlarmClock.EXTRA_MINUTES, minutes)
                putExtra(AlarmClock.EXTRA_MESSAGE, safeLabel)
                putExtra(AlarmClock.EXTRA_SKIP_UI, false)
            })
            onDismissOverlay?.invoke()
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

class AetherInboxJsBridge {
    @JavascriptInterface
    fun isNotificationListenerReady(): Boolean = AetherNotificationListenerService.isConnected

    @JavascriptInterface
    fun sendDirectReply(replyKey: String, text: String): Boolean {
        return AetherNotificationListenerService.sendDirectReply(replyKey, text)
    }
}
