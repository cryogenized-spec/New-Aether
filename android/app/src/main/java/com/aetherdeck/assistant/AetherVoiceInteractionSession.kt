package com.aetherdeck.assistant

import android.app.assist.AssistStructure
import android.content.Context
import android.graphics.Bitmap
import android.os.Bundle
import android.service.voice.VoiceInteractionSession
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebView
import java.io.ByteArrayOutputStream

/**
 * Native Android System Assist Session (invoked by long-pressing Power / Home on HyperOS 2.0 / Android 15).
 * Automatically captures the foreground app's AssistStructure text + system screenshot bitmap
 * and renders Aether Deck's compact translucent Baby Screen directly over the active app.
 */
class AetherVoiceInteractionSession(context: Context) : VoiceInteractionSession(context) {
    private var webView: WebView? = null
    private var nativeBridge: AetherNativeBridge? = null
    private var lastText: String? = null
    private var lastPackage: String? = null
    private var lastScreenshotDataUrl: String? = null

    override fun onCreateContentView(): View {
        // The assistant window must accept text input and resize for the IME.
        window?.window?.apply {
            clearFlags(WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_ALT_FOCUSABLE_IM)
            setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        }
        val wv = WebView(context).apply {
            isFocusable = true
            isFocusableInTouchMode = true
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        }
        val bridge = AetherNativeBridge(
            context = context,
            onDismissOverlay = { hide() },
            onLaunchAssistantActivity = { intent -> startAssistantActivity(intent) }
        )
        nativeBridge = bridge
        AetherWebViewFactory.configure(
            context = context,
            webView = wv,
            transparent = true,
            nativeBridge = bridge
        )
        AssistContextStore.registerWebView(wv)
        wv.loadUrl("${AetherWebViewFactory.BASE_URL}?mode=assist")
        webView = wv
        return wv
    }

    override fun onShow(args: Bundle?, showFlags: Int) {
        super.onShow(args, showFlags)
        nativeBridge?.setClockRequestsActive(true)
        webView?.evaluateJavascript("window.dispatchEvent(new Event('aether:assist_shown'))", null)
        // Reset per invocation so stale screen text never bleeds into a new hold-to-invoke session
        lastText = null
        lastPackage = null
        lastScreenshotDataUrl = null
    }

    override fun onHandleAssist(state: AssistState) {
        super.onHandleAssist(state)
        val structure = state.assistStructure ?: return
        lastPackage = structure.activityComponent?.packageName
        val builder = StringBuilder()
        for (i in 0 until structure.windowNodeCount) {
            val root = structure.getWindowNodeAt(i).rootViewNode
            collectViewText(root, builder, 5500)
            if (builder.length >= 5500) break
        }
        lastText = builder.toString().trim().take(5500)
        AssistContextStore.updateAssistContext(lastScreenshotDataUrl, lastText, lastPackage)
    }

    override fun onHandleScreenshot(screenshot: Bitmap?) {
        super.onHandleScreenshot(screenshot)
        if (screenshot == null) return
        lastScreenshotDataUrl = encodeScaledScreenshot(screenshot)
        AssistContextStore.updateAssistContext(lastScreenshotDataUrl, lastText, lastPackage)
    }

    override fun onHide() {
        nativeBridge?.setClockRequestsActive(false)
        webView?.evaluateJavascript("window.dispatchEvent(new Event('aether:assist_hidden'))", null)
        super.onHide()
    }

    override fun onDestroy() {
        nativeBridge?.setClockRequestsActive(false)
        nativeBridge = null
        webView?.let {
            AssistContextStore.unregisterWebView(it)
            it.destroy()
        }
        webView = null
        super.onDestroy()
    }

    private fun collectViewText(
        node: AssistStructure.ViewNode?,
        out: StringBuilder,
        maxChars: Int
    ) {
        if (node == null || out.length >= maxChars) return
        val text = node.text?.toString()?.trim()
        if (!text.isNullOrEmpty()) {
            out.append(text).append('\n')
        } else {
            val desc = node.contentDescription?.toString()?.trim()
            if (!desc.isNullOrEmpty()) {
                out.append(desc).append('\n')
            }
        }
        for (i in 0 until node.childCount) {
            if (out.length >= maxChars) break
            collectViewText(node.getChildAt(i), out, maxChars)
        }
    }

    private fun encodeScaledScreenshot(bitmap: Bitmap): String? {
        return try {
            val maxDim = 720
            val scale = minOf(1f, maxDim.toFloat() / maxOf(bitmap.width, bitmap.height).toFloat())
            val targetW = (bitmap.width * scale).toInt().coerceAtLeast(1)
            val targetH = (bitmap.height * scale).toInt().coerceAtLeast(1)
            val scaled = if (scale < 1f) {
                Bitmap.createScaledBitmap(bitmap, targetW, targetH, true)
            } else {
                bitmap
            }
            val baos = ByteArrayOutputStream()
            scaled.compress(Bitmap.CompressFormat.JPEG, 72, baos)
            if (scaled !== bitmap) scaled.recycle()
            val b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
            "data:image/jpeg;base64,$b64"
        } catch (_: Throwable) {
            null
        }
    }
}
