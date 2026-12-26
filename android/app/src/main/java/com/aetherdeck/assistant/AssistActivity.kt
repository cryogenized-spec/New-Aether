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

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        val bridge = AetherNativeBridge(
            context = this,
            onDismissOverlay = { runOnUiThread { finish() } }
        )
        AetherWebViewFactory.configure(
            context = this,
            webView = webView,
            transparent = true,
            nativeBridge = bridge
        )
        setContentView(webView)
        AssistContextStore.registerWebView(webView)
        webView.loadUrl("${AetherWebViewFactory.BASE_URL}?mode=assist")
    }

    override fun onDestroy() {
        AssistContextStore.unregisterWebView(webView)
        webView.destroy()
        super.onDestroy()
    }
}
