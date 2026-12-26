package com.aetherdeck.assistant

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts

/** Native user-selected documents only; no broad storage grant or arbitrary file paths. */
class WebFilePicker(private val activity: ComponentActivity) {
    private var pending: ValueCallback<Array<Uri>>? = null
    private val launcher = activity.registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val callback = pending
        pending = null
        val uris = if (result.resultCode == Activity.RESULT_OK) {
            WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
                ?.filter { it.scheme == "content" }
                ?.distinct()
                ?.takeIf { it.isNotEmpty() }
                ?.toTypedArray()
        } else null
        callback?.onReceiveValue(uris)
    }

    fun open(callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
        if (pending != null) {
            callback.onReceiveValue(null)
            return true
        }
        val types = params.acceptTypes.flatMap { it.split(",") }.map { it.trim() }
            .filter { it.matches(Regex("[A-Za-z0-9.+*-]+/[A-Za-z0-9.+*-]+")) }.distinct()
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (types.size == 1) types[0] else "*/*"
            if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        pending = callback
        return try {
            launcher.launch(intent)
            true
        } catch (_: Exception) {
            pending = null
            callback.onReceiveValue(null)
            true
        }
    }

    fun cancel() {
        pending?.onReceiveValue(null)
        pending = null
    }
}
