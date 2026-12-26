package com.aetherdeck.assistant

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Color
import android.net.Uri
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.ValueCallback
import android.widget.Toast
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
        nativeBridge: AetherNativeBridge,
        requestPermissions: ((Array<String>, (Boolean) -> Unit) -> Unit)? = null,
        filePicker: ((ValueCallback<Array<Uri>>, WebChromeClient.FileChooserParams) -> Boolean)? = null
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
            allowContentAccess = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setGeolocationEnabled(true)
        }

        webView.addJavascriptInterface(nativeBridge, "AetherNative")
        webView.addJavascriptInterface(AetherInboxJsBridge(), "AetherAndroidInbox")

        fun trusted(uri: Uri): Boolean = uri.scheme == "https" && uri.host == ASSET_HOST &&
            (uri.port == -1 || uri.port == 443) && uri.userInfo == null
        fun permission(perms: Array<String>, result: (Boolean) -> Unit) {
            if (perms.all { ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }) {
                result(true)
            } else if (requestPermissions != null) {
                requestPermissions.invoke(perms, result)
            } else result(false)
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (request.isForMainFrame && trusted(request.url) && request.url.path == "/index.html") return false
                if (request.isForMainFrame && request.hasGesture() && request.url.scheme in setOf("https", "http")) {
                    try {
                        context.startActivity(Intent(Intent.ACTION_VIEW, request.url).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                    } catch (_: Exception) {}
                }
                return true
            }
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                if (request.isForMainFrame && !trusted(request.url)) return WebResourceResponse(null, null, null)
                val response = assetLoader.shouldInterceptRequest(request.url)
                if (trusted(request.url) && request.url.path == "/index.html" && response != null) {
                    response.responseHeaders = (response.responseHeaders ?: emptyMap()) + mapOf(
                        "Content-Security-Policy" to "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'self' blob:; connect-src 'self' https: wss:; img-src 'self' data: blob: https:"
                    )
                }
                return response
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                if (url == null || !trusted(Uri.parse(url))) return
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
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams
            ): Boolean {
                val uri = view.url?.let { Uri.parse(it) }
                if (uri == null || !trusted(uri) || uri.path != "/index.html") {
                    callback.onReceiveValue(null)
                    return true
                }
                if (filePicker == null) {
                    callback.onReceiveValue(null)
                    Toast.makeText(context, "Expand Aether to select a file.", Toast.LENGTH_SHORT).show()
                    return true
                }
                return filePicker.invoke(callback, params)
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                if (!trusted(request.origin) || request.resources.any {
                    it != PermissionRequest.RESOURCE_VIDEO_CAPTURE && it != PermissionRequest.RESOURCE_AUDIO_CAPTURE
                }) { request.deny(); return }
                val perms = request.resources.map {
                    if (it == PermissionRequest.RESOURCE_VIDEO_CAPTURE) Manifest.permission.CAMERA else Manifest.permission.RECORD_AUDIO
                }.distinct().toTypedArray()
                permission(perms) { allowed ->
                    if (allowed) request.grant(request.resources) else request.deny()
                }
            }

            override fun onGeolocationPermissionsShowPrompt(
                origin: String?,
                callback: GeolocationPermissions.Callback
            ) {
                if (origin == null || !trusted(Uri.parse(origin))) { callback.invoke(origin, false, false); return }
                permission(arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)) { allowed ->
                    callback.invoke(origin, allowed, false)
                }
            }
        }
    }
}
