package com.aetherdeck.assistant

import android.content.Context
import android.content.Intent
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
    private val onExpandToApp: ((String) -> Unit)? = null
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

    private val motherAlias = "aether_mother_base_access_v1"
    private val motherPrefs get() = context.getSharedPreferences("aether_mother_base_access", Context.MODE_PRIVATE)
    private fun validMotherOrigin(origin: String): Boolean = MotherBaseTransport.validOrigin(origin)
    private fun motherKey(create: Boolean): SecretKey? {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val current = store.getKey(motherAlias, null) as? SecretKey
        if (current != null || !create) return current
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(motherAlias,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build())
        return generator.generateKey()
    }
    fun saveMotherAccess(origin: String, token: String): Boolean {
        if (!validMotherOrigin(origin) || token.isBlank() || token.length > 4096) return false
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, motherKey(true))
            cipher.updateAAD(origin.toByteArray(Charsets.UTF_8))
            val encrypted = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
            motherPrefs.edit().putString("origin", origin)
                .putString("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                .putString("ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit()
        } catch (_: Exception) { false }
    }
    fun loadMotherAccess(origin: String): String {
        if (!validMotherOrigin(origin) || motherPrefs.getString("origin", null) != origin) return ""
        return try {
            val key = motherKey(false) ?: return ""
            val iv = Base64.decode(motherPrefs.getString("iv", "") ?: "", Base64.NO_WRAP)
            val encrypted = Base64.decode(motherPrefs.getString("ciphertext", "") ?: "", Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, iv))
            cipher.updateAAD(origin.toByteArray(Charsets.UTF_8))
            String(cipher.doFinal(encrypted), Charsets.UTF_8)
        } catch (_: Exception) { "" }
    }
    fun clearMotherAccess(): Boolean = motherPrefs.edit().clear().commit()

    @JavascriptInterface
    fun motherOrigin(): String = motherPrefs.getString("origin", null) ?: ""
    @JavascriptInterface
    fun motherPaired(): Boolean = loadMotherAccess(motherOrigin()).isNotBlank()
    @JavascriptInterface
    fun motherPair(origin: String, token: String): Boolean {
        if (!saveMotherAccess(origin, token)) return false
        MotherBaseTransport.stopStream()
        MotherBaseTransport.schedule(context.applicationContext)
        return true
    }
    @JavascriptInterface
    fun motherMigrate(origin: String): String {
        val old = motherOrigin()
        val token = loadMotherAccess(old)
        if (!origin.startsWith("https://") || !validMotherOrigin(origin) || token.isBlank()) return ""
        return MotherBaseTransport.startJob(context.applicationContext, origin, token, "/api/mobile/sync", "GET", "") { res ->
            val data = res.optJSONObject("data")
            require(data?.optString("role") == "mother_base" && data.optString("api_version") == "1.0") { "Unexpected server" }
            require(saveMotherAccess(origin, token)) { "Could not save pairing" }
            MotherBaseTransport.stopStream()
        }
    }

    @JavascriptInterface
    fun motherDisconnect() {
        MotherBaseTransport.stopStream()
        MotherBaseTransport.cancelSchedule(context.applicationContext)
        clearMotherAccess()
    }
    @JavascriptInterface
    fun motherRequest(path: String, method: String, body: String): String {
        val origin = motherOrigin()
        return MotherBaseTransport.startJob(context.applicationContext, origin, loadMotherAccess(origin), path, method, body)
    }
    @JavascriptInterface
    fun motherPoll(id: String): String = MotherBaseTransport.poll(id)
    @JavascriptInterface
    fun motherStreamStart() {
        val origin = motherOrigin()
        MotherBaseTransport.startStream(context.applicationContext, origin, loadMotherAccess(origin))
        MotherBaseTransport.schedule(context.applicationContext)
    }
    @JavascriptInterface
    fun motherStreamStop() = MotherBaseTransport.stopStream()
    @JavascriptInterface
    fun motherRevision(): String = MotherBaseTransport.revision()
    @JavascriptInterface
    fun motherLive(): Boolean = MotherBaseTransport.isActive()

    @JavascriptInterface
    fun saveDeviceProviderKey(provider: String, key: String): Boolean = DeviceInference.save(context, provider, key)
    @JavascriptInterface
    fun hasDeviceProviderKey(provider: String): Boolean = DeviceInference.has(context, provider)
    @JavascriptInterface
    fun clearDeviceProviderKey(provider: String): Boolean = DeviceInference.clear(context, provider)
    @android.webkit.JavascriptInterface
    fun startDeviceProviderCheck(provider: String, model: String): String =
        DeviceInference.startCheck(context.applicationContext, provider, model)
    @android.webkit.JavascriptInterface
    fun pollDeviceProviderCheck(id: String): String = DeviceInference.pollCheck(id)

    @JavascriptInterface
    fun startDeviceInference(request: String): String = DeviceInference.start(context.applicationContext, request)
    @JavascriptInterface
    fun pollDeviceInference(id: String): String = DeviceInference.poll(id)
    @JavascriptInterface
    fun cancelDeviceInference(id: String) = DeviceInference.cancel(id)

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
    // Explicit same-provider reuse. Never expose the already-enrolled credential to the WebView.
    @JavascriptInterface
    fun reuseGroqVoiceKeyForInference(): Boolean {
        if (DeviceInference.has(context, "groq")) return false
        val token = groqVoiceKey()
        return token.isNotBlank() && DeviceInference.save(context, "groq", token)
    }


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

    @JavascriptInterface fun startNativeWav(): String = WavCapture.start(context)
    @JavascriptInterface fun stopNativeWav(): String = WavCapture.finish(false)
    @JavascriptInterface fun cancelNativeWav() { WavCapture.finish(true) }
    @JavascriptInterface fun copyDiagnosticText(text: String) {
        android.os.Handler(android.os.Looper.getMainLooper()).post {
            val clipboard = context.getSystemService(android.content.ClipboardManager::class.java)
            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Aether diagnostic", text))
        }
    }
    @JavascriptInterface fun nativePermissionReport(): String {
        val permissions = JSONObject()
        listOf("RECORD_AUDIO","CAMERA","ACCESS_FINE_LOCATION","ACCESS_COARSE_LOCATION","POST_NOTIFICATIONS").forEach {
            permissions.put(it, if (it == "POST_NOTIFICATIONS" && android.os.Build.VERSION.SDK_INT < 33) "not required"
            else if (context.checkSelfPermission("android.permission." + it) == android.content.pm.PackageManager.PERMISSION_GRANTED) "granted" else "not granted")
        }
        val sensors = JSONObject()
        val sm = context.getSystemService(android.hardware.SensorManager::class.java)
        listOf(1, 2, 4, 5, 6, 8).forEach { type -> sensors.put(type.toString(), sm.getDefaultSensor(type)?.name ?: "unavailable") }
        return JSONObject().put("permissions",permissions).put("sensors",sensors)
            .put("notifications_enabled", context.getSystemService(android.app.NotificationManager::class.java).areNotificationsEnabled())
            .put("sdk",android.os.Build.VERSION.SDK_INT).put("shizuku","not elevated by this report").toString()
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
