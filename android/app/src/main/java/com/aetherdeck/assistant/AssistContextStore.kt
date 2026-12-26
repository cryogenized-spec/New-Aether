package com.aetherdeck.assistant

import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import org.json.JSONObject
import java.lang.ref.WeakReference

object AssistContextStore {
    private val mainHandler = Handler(Looper.getMainLooper())
    @Volatile
    private var latestAssistJson: String = ""

    private val activeWebViews = mutableListOf<WeakReference<WebView>>()

    fun registerWebView(webView: WebView) {
        synchronized(activeWebViews) {
            activeWebViews.removeAll { it.get() == null || it.get() === webView }
            activeWebViews.add(WeakReference(webView))
        }
    }

    fun unregisterWebView(webView: WebView) {
        synchronized(activeWebViews) {
            activeWebViews.removeAll { it.get() == null || it.get() === webView }
        }
    }

    fun updateAssistContext(
        screenshotDataUrl: String?,
        screenText: String?,
        packageName: String?
    ) {
        val json = JSONObject().apply {
            if (!screenshotDataUrl.isNullOrBlank()) put("screenshotDataUrl", screenshotDataUrl)
            if (!screenText.isNullOrBlank()) put("screenText", screenText.take(6000))
            if (!packageName.isNullOrBlank()) put("packageName", packageName)
            put("capturedAt", System.currentTimeMillis())
        }.toString()
        latestAssistJson = json
        dispatchWindowEvent("aether:assist_context", json)
    }

    fun getLatestAssistJson(): String = latestAssistJson

    fun dispatchNotificationEvent(payloadJson: String) {
        dispatchWindowEvent("aether:notification", payloadJson)
    }

    private fun dispatchWindowEvent(eventName: String, jsonPayload: String) {
        val js = "window.dispatchEvent(new CustomEvent(${JSONObject.quote(eventName)}, { detail: $jsonPayload }));"
        mainHandler.post {
            val targets = synchronized(activeWebViews) {
                activeWebViews.mapNotNull { it.get() }
            }
            for (wv in targets) {
                try {
                    wv.evaluateJavascript(js, null)
                } catch (_: Throwable) {
                    // Ignore detached WebViews
                }
            }
        }
    }
}
