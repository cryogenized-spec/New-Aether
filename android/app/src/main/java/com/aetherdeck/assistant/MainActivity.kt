package com.aetherdeck.assistant

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.WebView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import android.widget.FrameLayout

class MainActivity : AppCompatActivity() {
    private lateinit var webView: WebView
    private val webFilePicker = WebFilePicker(this)

    private var pendingPermission: ((Boolean) -> Unit)? = null
    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { results ->
        pendingPermission?.invoke(results.values.isNotEmpty() && results.values.all { it })
        pendingPermission = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        webView = WebView(this)
        val bridge = AetherNativeBridge(
            context = this,
            onRequestPermissions = { runOnUiThread { requestCorePermissions() } }
        )
        AetherWebViewFactory.configure(
            context = this,
            webView = webView,
            transparent = false,
            nativeBridge = bridge,
            filePicker = webFilePicker::open,
            requestPermissions = { perms, result -> runOnUiThread {
                if (pendingPermission != null) result(false)
                else {
                    pendingPermission = result
                    permissionLauncher.launch(perms.filter {
                        ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
                    }.toTypedArray())
                }
            } }
        )
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val container = FrameLayout(this)
        container.addView(webView, FrameLayout.LayoutParams(-1, -1))
        setContentView(container)
        ViewCompat.setOnApplyWindowInsetsListener(container) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or
                WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(container)
        AssistContextStore.registerWebView(webView)

        loadFromIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        loadFromIntent(intent)
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) webView.evaluateJavascript("window.dispatchEvent(new Event('mother-resume'))", null)
    }

    override fun onPause() {
        WavCapture.finish(true)
        MotherBaseTransport.stopStream()
        super.onPause()
    }

    override fun onDestroy() {
        webFilePicker.cancel()
        AssistContextStore.unregisterWebView(webView)
        webView.destroy()
        super.onDestroy()
    }

    private fun requestCorePermissions() {
        val needed = mutableListOf(
            Manifest.permission.CAMERA,
            Manifest.permission.RECORD_AUDIO,
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            permissionLauncher.launch(missing.toTypedArray())
        }
    }

    private fun loadFromIntent(launchIntent: Intent?) {
        val targetBuilder = Uri.parse(AetherWebViewFactory.BASE_URL).buildUpon()

        if (launchIntent?.action == Intent.ACTION_SEND && launchIntent.type == "text/plain") {
            val sharedText = launchIntent.getStringExtra(Intent.EXTRA_TEXT).orEmpty()
            val sharedSubject = launchIntent.getStringExtra(Intent.EXTRA_SUBJECT).orEmpty()
            if (sharedText.isNotBlank()) {
                targetBuilder.appendQueryParameter("shared_text", sharedText.take(2000))
                if (sharedSubject.isNotBlank()) {
                    targetBuilder.appendQueryParameter("shared_title", sharedSubject.take(120))
                }
            }
        } else if (launchIntent?.action == Intent.ACTION_VIEW && launchIntent.data?.scheme == "aether") {
            val data = launchIntent.data
            val host = data?.host.orEmpty()
            val path = data?.path.orEmpty().trimStart('/')
            when {
                host == "tool" && path in setOf("bubble_level", "ocr_reader", "qr_scanner") -> {
                    targetBuilder.appendQueryParameter("tool", path)
                }
                host == "mother" -> {
                    targetBuilder.appendQueryParameter("tab", data?.getQueryParameter("tab"))
                    targetBuilder.appendQueryParameter("id", data?.getQueryParameter("id"))
                }
                host == "assist" -> {
                    targetBuilder.appendQueryParameter("mode", "assist")
                }
                host == "chat" -> {
                    targetBuilder.appendQueryParameter("handoff", "1")
                    val prompt = data?.getQueryParameter("prompt")
                    if (!prompt.isNullOrBlank()) targetBuilder.appendQueryParameter("prompt", prompt.take(500))
                }
                else -> {
                    val prompt = data?.getQueryParameter("prompt")
                    if (!prompt.isNullOrBlank()) {
                        targetBuilder.appendQueryParameter("prompt", prompt.take(500))
                    }
                }
            }
        }

        webView.loadUrl(targetBuilder.build().toString())
    }
}
