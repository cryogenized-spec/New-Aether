package com.aetherdeck.assistant

import android.app.Notification
import android.app.RemoteInput
import android.content.Intent
import android.os.Bundle
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject
import java.util.concurrent.ConcurrentHashMap

/**
 * Native NotificationListenerService capturing WhatsApp and messaging notifications
 * plus caching Android RemoteInput actions for direct inline replies without Baileys.
 */
class AetherNotificationListenerService : NotificationListenerService() {

    companion object {
        @Volatile
        var isConnected: Boolean = false
            private set

        private val ALLOWED_PACKAGES = setOf(
            "com.whatsapp",
            "com.whatsapp.w4b",
            "org.telegram.messenger",
            "com.google.android.apps.messaging",
            "com.android.mms"
        )

        private data class CachedReplyAction(
            val action: Notification.Action,
            val remoteInput: RemoteInput,
            val storedAt: Long
        )

        private val replyActions = ConcurrentHashMap<String, CachedReplyAction>()

        fun sendDirectReply(replyKey: String, text: String): Boolean {
            val entry = replyActions[replyKey] ?: return false
            val trimmed = text.trim()
            if (trimmed.isEmpty()) return false
            return try {
                val fillIn = Intent()
                val bundle = Bundle().apply {
                    putCharSequence(entry.remoteInput.resultKey, trimmed)
                }
                RemoteInput.addResultsToIntent(arrayOf(entry.remoteInput), fillIn, bundle)
                entry.action.actionIntent.send(null, 0, fillIn)
                true
            } catch (_: Throwable) {
                false
            }
        }
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        isConnected = true
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        isConnected = false
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return
        if (pkg !in ALLOWED_PACKAGES) return

        val notification = sbn.notification ?: return
        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim()
            ?: extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()

        if (title.isBlank() || text.isBlank()) return

        var replyKey: String? = null
        val actions = notification.actions ?: emptyArray()
        for (action in actions) {
            val inputs = action.remoteInputs ?: continue
            val firstInput = inputs.firstOrNull() ?: continue
            val key = "${pkg}:${sbn.key}"
            replyActions[key] = CachedReplyAction(action, firstInput, System.currentTimeMillis())
            replyKey = key
            // Keep cache bounded to 40 latest reply targets
            if (replyActions.size > 40) {
                val oldestKey = replyActions.entries.minByOrNull { it.value.storedAt }?.key
                if (oldestKey != null) replyActions.remove(oldestKey)
            }
            break
        }

        val payload = JSONObject().apply {
            put("id", sbn.key)
            put("packageName", pkg)
            put("sender", title)
            put("title", title)
            put("body", text.take(1500))
            put("timestamp", sbn.postTime)
            if (replyKey != null) {
                put("replyKey", replyKey)
            }
        }.toString()

        AssistContextStore.dispatchNotificationEvent(payload)
    }
}
