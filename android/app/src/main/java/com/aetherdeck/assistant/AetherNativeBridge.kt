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

class AetherInboxJsBridge {
    @JavascriptInterface
    fun isNotificationListenerReady(): Boolean = AetherNotificationListenerService.isConnected

    @JavascriptInterface
    fun sendDirectReply(replyKey: String, text: String): Boolean {
        return AetherNotificationListenerService.sendDirectReply(replyKey, text)
    }
}
