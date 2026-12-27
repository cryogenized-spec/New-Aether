package com.aetherdeck.assistant

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.URL
import java.security.KeyStore
import java.util.UUID
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection

/** Provider secrets never leave native code after enrollment. Fixed HTTPS origins and model IDs. */
internal object DeviceInference {
    private val targets = mapOf(
        "nvidia" to Pair("https://integrate.api.nvidia.com/v1/chat/completions", "nvidia/nemotron-3.5-super-vl-120b-a12b"),
        "groq" to Pair("https://api.groq.com/openai/v1/chat/completions", "openai/gpt-oss-120b")
    )
    private const val alias = "aether_device_provider_v1"
    private fun prefs(context: Context) = context.getSharedPreferences("aether_device_provider_v1", Context.MODE_PRIVATE)
    @Synchronized private fun key(create: Boolean): SecretKey? {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val current = store.getKey(alias, null) as? SecretKey
        if (current != null || !create) return current
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build())
        return generator.generateKey()
    }
    fun save(context: Context, provider: String, value: String): Boolean {
        val token = value.trim()
        if (provider !in targets || token.isBlank() || token.length > 4096 || token.any { it.isWhitespace() }) return false
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key(true))
            cipher.updateAAD(provider.toByteArray(Charsets.UTF_8))
            val encrypted = cipher.doFinal(token.toByteArray(Charsets.UTF_8))
            prefs(context).edit().putString(provider + ".iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
                .putString(provider + ".ciphertext", Base64.encodeToString(encrypted, Base64.NO_WRAP)).commit()
        } catch (_: Exception) { false }
    }
    private fun load(context: Context, provider: String): String {
        if (provider !in targets) return ""
        return try {
            val secretKey = key(false) ?: return ""
            val iv = Base64.decode(prefs(context).getString(provider + ".iv", "") ?: "", Base64.NO_WRAP)
            val encrypted = Base64.decode(prefs(context).getString(provider + ".ciphertext", "") ?: "", Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(128, iv))
            cipher.updateAAD(provider.toByteArray(Charsets.UTF_8))
            String(cipher.doFinal(encrypted), Charsets.UTF_8)
        } catch (_: Exception) { "" }
    }
    fun has(context: Context, provider: String) = load(context, provider).isNotBlank()
    fun clear(context: Context, provider: String): Boolean {
        if (provider !in targets) return false
        return prefs(context).edit().remove(provider + ".iv").remove(provider + ".ciphertext").commit()
    }
    // Metadata checks use the same native credential and provider origin as chat.
    // No inference, prompts, or personal data are transmitted by this check.
    private class CheckJob(val id: String) {
        @Volatile var result: JSONObject? = null
    }
    private val checks = java.util.concurrent.ConcurrentHashMap<String, CheckJob>()
    @Synchronized fun startCheck(context: Context, provider: String, model: String): String {
        val target = targets[provider] ?: return ""
        if (model != target.second) return ""
        checks[provider]?.let { if (it.result == null) return it.id }
        val job = CheckJob(UUID.randomUUID().toString())
        checks[provider] = job
        Thread {
            val started = System.currentTimeMillis()
            var conn: HttpsURLConnection? = null
            fun finish(ok: Boolean, message: String, status: Int = 0, modelListed: Boolean? = null) {
                job.result = JSONObject().put("ok",ok).put("message",message).put("status",status)
                    .put("latencyMs",System.currentTimeMillis()-started).apply {
                        if (modelListed != null) put("modelListed",modelListed)
                    }
            }
            try {
                val token = load(context,provider)
                if (token.isBlank()) { finish(false,"No device inference key in Android Lockbox"); return@Thread }
                val url = target.first.removeSuffix("/chat/completions") + "/models"
                conn = URL(url).openConnection() as HttpsURLConnection
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 10_000
                conn.readTimeout = 12_000
                conn.requestMethod = "GET"
                conn.setRequestProperty("Authorization","Bearer " + token)
                conn.setRequestProperty("Accept","application/json")
                val status = conn.responseCode
                if (status !in 200..299) {
                    val message = when(status) {
                        401 -> "HTTP 401: provider rejected the key. Check the device Lockbox."
                        403 -> "HTTP 403: provider access forbidden. Check account permissions or network restrictions."
                        429 -> "HTTP 429: provider rate or quota limit."
                        else -> "HTTP $status: model metadata unavailable. Chat may still work."
                    }
                    finish(false,message,status); return@Thread
                }
                // Bound metadata size; neither raw response nor key crosses the JS bridge.
                val buf = ByteArray(8192)
                val output = java.io.ByteArrayOutputStream()
                conn.inputStream.use { input ->
                    while (true) {
                        val count = input.read(buf)
                        if (count < 0) break
                        if (output.size() + count > 2_000_000) throw java.io.IOException("Metadata too large")
                        output.write(buf,0,count)
                    }
                }
                val models = JSONObject(output.toString("UTF-8")).optJSONArray("data")
                if (models == null) { finish(false,"Provider responded, but returned no model catalog.",status); return@Thread }
                val listed = (0 until models.length()).any { models.optJSONObject(it)?.optString("id") == model }
                finish(listed, if (listed) "Device key accepted; selected model listed. Chat not inference-tested."
                    else "Device key accepted, but selected model is not in the returned catalog.", status,listed)
            } catch (_: Exception) { finish(false,"Could not complete model metadata check. Check network or provider status.") }
            finally { conn?.disconnect() }
        }.apply { isDaemon = true; start() }
        return job.id
    }
    fun pollCheck(id: String): String {
        val entry = checks.entries.firstOrNull { it.value.id == id } ?: return JSONObject().put("ok",false)
            .put("message","Provider check expired. Retry.").toString()
        val result = entry.value.result ?: return JSONObject().put("pending",true).toString()
        return result.toString()
    }

    private class Job(val id: String) {
        val events = ArrayBlockingQueue<JSONObject>(512)
        val cancelled = AtomicBoolean(false)
        @Volatile var connection: HttpsURLConnection? = null
        @Volatile var finished = false
        @Volatile var lastPoll = System.currentTimeMillis()
    }
    @Volatile private var active: Job? = null
    @Synchronized fun start(context: Context, raw: String): String {
        if (raw.length > 600_000) return ""
        val req = try { JSONObject(raw) } catch (_: Exception) { return "" }
        val provider = req.optString("provider")
        val target = targets[provider] ?: return ""
        if (req.optString("model") != target.second || req.optString("message").isBlank()) return ""
        val token = load(context, provider)
        if (token.isBlank()) return ""
        active?.let { if (!it.finished && System.currentTimeMillis() - it.lastPoll < 30_000) return ""; cancel(it.id) }
        val job = Job(UUID.randomUUID().toString())
        active = job
        Thread {
            val started = System.currentTimeMillis()
            fun emit(value: JSONObject) {
                if (job.cancelled.get() || !job.events.offer(value, 20, java.util.concurrent.TimeUnit.SECONDS)) throw InterruptedException()
            }
            fun error(code: String, message: String, status: Int? = null) {
                val event = JSONObject().put("type", "error").put("provider", provider).put("code", code).put("message", message)
                if (status != null) event.put("status", status)
                emit(event)
            }
            try {
                val messages = JSONArray()
                messages.put(JSONObject().put("role", "system").put("content",
                    req.optString("systemInstruction", "You are Aether.") + "\nDirect device inference: external server-side tools are unavailable unless verified context is already supplied."))
                val history = req.optJSONArray("history") ?: JSONArray()
                for (i in maxOf(0, history.length()-12) until history.length()) {
                    val turn = history.optJSONObject(i) ?: continue
                    if (turn.optString("role") in setOf("user","assistant"))
                        messages.put(JSONObject().put("role", turn.optString("role")).put("content", turn.optString("content")))
                }
                val note = req.optString("contextNote")
                messages.put(JSONObject().put("role","user").put("content", if (note.isBlank()) req.optString("message") else "[Context] " + note + "\n" + req.optString("message")))
                val payload = JSONObject().put("model", target.second).put("messages", messages).put("stream", true)
                val effort = req.optString("reasoningEffort", "Auto")
                if (provider == "nvidia") {
                    payload.put("max_tokens",16384)
                    if (effort != "Auto") {
                        payload.put("chat_template_kwargs",JSONObject().put("enable_thinking",effort!="Off"))
                        if (effort != "Off") payload.put("reasoning_budget", when(effort) {"Low"->512; "Med"->2048; else->8192})
                    }
                } else if (effort != "Auto") payload.put("reasoning_effort",when(effort) {"High"->"high"; "Med"->"medium"; else->"low"})
                val conn = URL(target.first).openConnection() as HttpsURLConnection
                job.connection = conn
                if (job.cancelled.get()) return@Thread
                conn.instanceFollowRedirects = false
                conn.connectTimeout = 12_000
                conn.readTimeout = 90_000
                conn.requestMethod = "POST"
                conn.doOutput = true
                conn.setRequestProperty("Authorization", "Bearer " + token)
                conn.setRequestProperty("Content-Type", "application/json")
                conn.setRequestProperty("Accept", "text/event-stream")
                conn.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                val status = conn.responseCode
                if (status !in 200..299) {
                    val explanation = when (status) {
                        401 -> "Provider rejected the device key. Check Android Lockbox."
                        403 -> "Provider refused access. Check account permissions or network restrictions."
                        429 -> "Provider rate or quota limit reached."
                        400 -> "Provider rejected the model or request parameters."
                        404 -> "Selected model or endpoint unavailable."
                        else -> "Provider request failed."
                    }
                    error(if(status==429) "quota_429" else if(status==401) "missing_key" else "upstream", "Direct " + provider + " HTTP " + status + ": " + explanation, status)
                    return@Thread
                }
                var complete = false
                conn.inputStream.bufferedReader().use { reader ->
                    while (!job.cancelled.get()) {
                        val line = reader.readLine() ?: break
                        if (!line.startsWith("data:")) continue
                        val data = line.substringAfter("data:").trim()
                        if (data == "[DONE]") { complete = true; break }
                        val obj = try { JSONObject(data) } catch (_: Exception) { continue }
                        if (obj.has("error")) { error("upstream", "Provider reported a streaming error"); return@Thread }
                        val choice = obj.optJSONArray("choices")?.optJSONObject(0) ?: continue
                        val delta = choice.optJSONObject("delta")
                        if (delta != null) {
                            for ((name,type) in listOf("content" to "text", "reasoning_content" to "reasoning")) {
                                val value = delta.opt(name) as? String ?: continue
                                if (value.isNotEmpty()) emit(JSONObject().put("type",type).put("text",value))
                            }
                            if (!delta.has("reasoning_content")) (delta.opt("reasoning") as? String)?.takeIf { it.isNotBlank() }?.let { emit(JSONObject().put("type","reasoning").put("text",it)) }
                        }
                        if (choice.opt("finish_reason") == "stop") complete = true
                        if (choice.opt("finish_reason") == "length") { error("upstream","Provider reached its output limit; partial response not committed as a memory."); return@Thread }
                    }
                }
                if (!job.cancelled.get()) {
                    if (complete) emit(JSONObject().put("type","done").put("model",target.second).put("provider",provider).put("latencyMs",System.currentTimeMillis()-started))
                    else error("upstream","Direct provider stream ended before completion.")
                }
            } catch (_: Exception) {
                if (!job.cancelled.get()) try { error("upstream","Direct provider connection failed or timed out. Check internet and provider status.") } catch (_: Exception) {}
            } finally { job.connection?.disconnect(); job.finished = true }
        }.apply { isDaemon = true; start() }
        return job.id
    }
    fun poll(id: String): String {
        val job = active?.takeIf { it.id == id } ?: return JSONObject().put("finished",true).put("events",JSONArray()).toString()
        job.lastPoll = System.currentTimeMillis()
        val result = JSONArray()
        repeat(128) { val value = job.events.poll() ?: return@repeat; result.put(value) }
        return JSONObject().put("finished",job.finished && job.events.isEmpty()).put("events",result).toString()
    }
    @Synchronized fun cancel(id: String) {
        active?.takeIf { it.id == id }?.let { it.cancelled.set(true); it.connection?.disconnect(); active = null }
    }
}
