package com.aetherdeck.assistant

import android.os.Bundle
import android.webkit.WebView
import androidx.appcompat.app.AppCompatActivity

/**
 * Compact translucent "Baby Screen" Assist Overlay Activity.
 * Invoked via ACTION_ASSIST, VOICE_COMMAND, SEARCH_LONG_PRESS, or the Quick Ask App Shortcut.
 */
class AssistActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private var nativeBridge: AetherNativeBridge? = null
    private val webFilePicker = WebFilePicker(this)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        val bridge = AetherNativeBridge(
            context = this,
            onDismissOverlay = { runOnUiThread { finish() } }
        )
        nativeBridge = bridge
        AetherWebViewFactory.configure(
            context = this,
            webView = webView,
            transparent = true,
            nativeBridge = bridge,
            filePicker = webFilePicker::open
        )
        setContentView(webView)
        AssistContextStore.registerWebView(webView)
        webView.loadUrl("${AetherWebViewFactory.BASE_URL}?mode=assist")
    }

    override fun onResume() {
        super.onResume()
        nativeBridge?.setClockRequestsActive(true)
        if (::webView.isInitialized) webView.evaluateJavascript("window.dispatchEvent(new Event('aether:assist_shown'))", null)
    }

    override fun onPause() {
        nativeBridge?.setClockRequestsActive(false)
        if (::webView.isInitialized) webView.evaluateJavascript("window.dispatchEvent(new Event('aether:assist_hidden'))", null)
        super.onPause()
    }

    override fun onDestroy() {
        nativeBridge?.setClockRequestsActive(false)
        nativeBridge = null
        webFilePicker.cancel()
        AssistContextStore.unregisterWebView(webView)
        webView.destroy()
        super.onDestroy()
    }
}
