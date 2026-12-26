package com.aetherdeck.assistant

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject

object AetherWebViewFactory {
    const val ASSET_HOST = "appassets.androidplatform.net"
    const val BASE_URL = "https://$ASSET_HOST/index.html"

    @SuppressLint("SetJavaScriptEnabled")
    fun configure(
        context: Context,
        webView: WebView,
        transparent: Boolean,
        nativeBridge: AetherNativeBridge
    ) {
        // Vite emits root-relative /assets, /icons and /src/assets URLs.
        // Serve the packaged public directory as the origin root, just as the web build expects.
        val publicAssets = WebViewAssetLoader.AssetsPathHandler(context)
        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(ASSET_HOST)
            .addPathHandler("/", WebViewAssetLoader.PathHandler { path ->
                if (path.split('/').any { it == ".." || it == "." } || path.contains('\\')) {
                    WebResourceResponse(null, null, null)
                } else {
                    publicAssets.handle("public/" + path.ifEmpty { "index.html" })
                }
            })
            .build()

        webView.setBackgroundColor(if (transparent) Color.TRANSPARENT else Color.parseColor("#070812"))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(true)
        }

        webView.addJavascriptInterface(nativeBridge, "AetherNative")
        webView.addJavascriptInterface(AetherPythonJsBridge(), "AetherAndroidPython")
        webView.addJavascriptInterface(AetherInboxJsBridge(), "AetherAndroidInbox")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                val backend = BuildConfig.AETHER_BACKEND_URL
                if (backend.isNotBlank()) {
                    val script = "window.__AETHER_BACKEND_URL__ = ${JSONObject.quote(backend)};"
                    view.evaluateJavascript(script, null)
                }
                val latestAssist = AssistContextStore.getLatestAssistJson()
                if (latestAssist.isNotBlank()) {
                    view.evaluateJavascript(
                        "window.__AETHER_ASSIST_CONTEXT__ = $latestAssist; window.dispatchEvent(new CustomEvent('aether:assist_context', { detail: $latestAssist }));",
                        null
                    )
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                val originHost = request.origin?.host
                if (originHost == ASSET_HOST) {
                    request.grant(request.resources)
                } else {
                    request.deny()
                }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback
            ) {
                val host = origin?.let { Uri.parse(it).host }
                callback.invoke(origin, host == ASSET_HOST, false)
            }
        }
    }
}
