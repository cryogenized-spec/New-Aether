package com.aetherdeck.assistant

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import org.json.JSONObject
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicLong

internal object MotherBaseTransport {
    private val executor = Executors.newFixedThreadPool(4)
    private val jobs = ConcurrentHashMap<String, String>()
    private val generation = AtomicLong()
    private val revisions = AtomicLong()
    @Volatile private var stream: HttpURLConnection? = null
    @Volatile private var streamActive = false
    @Volatile private var streamRunning = false
    fun isActive() = streamActive
    fun revision() = revisions.get().toString()
    fun validOrigin(origin: String): Boolean {
        val uri = Uri.parse(origin)
        val host = uri.host ?: return false
        val octets = host.split(".").map { it.toIntOrNull() ?: -1 }
        val tailscale = octets.size == 4 && octets[0] == 100 && octets[1] in 64..127 &&
            octets.all { it in 0..255 } && host == octets.joinToString(".")
        return (uri.scheme == "https" || (uri.scheme == "http" && tailscale)) &&
            uri.userInfo == null && uri.path.isNullOrEmpty() && uri.query == null && uri.fragment == null &&
            (uri.port == -1 || uri.port in 1..65535)
    }
    private val getRoutes = setOf("/api/agents", "/api/health", "/api/mobile/sync", "/api/mobile/mcp", "/api/chat/history", "/api/approvals", "/api/notifications", "/api/activity", "/api/routines", "/api/soul", "/api/pulse", "/api/events/stream")
    private val postRoutes = setOf("/api/agents", "/api/chat", "/api/chat/clear", "/api/stt/transcribe", "/api/approvals", "/api/notifications/ack", "/api/pause", "/api/relay", "/api/routines", "/api/soul")
    private fun connect(origin: String, token: String, path: String, method: String, accept: String): HttpURLConnection {
        require(validOrigin(origin) && path.startsWith("/api/") && !path.contains("..") && !path.contains("\\") &&
            method in setOf("GET", "POST")) { "Invalid Mother Base route" }
        val route = path.substringBefore("?")
        require(if (method == "GET") route in getRoutes || route.startsWith("/api/activity/") else route in postRoutes) { "Unsupported cockpit endpoint" }
        val conn = URL(origin + path).openConnection() as HttpURLConnection
        conn.instanceFollowRedirects = false
        conn.connectTimeout = 8000
        conn.readTimeout = if (accept == "text/event-stream") 35000 else 180000
        conn.requestMethod = method
        conn.setRequestProperty("Accept", accept)
        if (path != "/api/health") {
            require(token.isNotBlank()) { "Pair Mother Base first" }
            conn.setRequestProperty("Authorization", "Bearer " + token)
        }
        return conn
    }
    fun request(origin: String, token: String, path: String, method: String, body: String): JSONObject {
        val conn = connect(origin, token, path, method, "application/json")
        try {
            if (method == "POST") {
                conn.doOutput = true
                conn.setRequestProperty("Content-Type", "application/json")
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (code !in 200..299) return JSONObject().put("ok", false).put("error", "Mother Base HTTP $code").put("status", code)
            return JSONObject(text)
        } finally { conn.disconnect() }
    }
    fun startJob(context: Context, origin: String, token: String, path: String, method: String, body: String, onVerified: ((JSONObject) -> Unit)? = null): String {
        val id = UUID.randomUUID().toString()
        executor.execute {
            jobs[id] = try {
                val res = request(origin, token, path, method, body)
                if (res.optBoolean("ok")) {
                    if (onVerified != null) onVerified(res)
                    val data = res.optJSONObject("data")
                    if (path == "/api/mobile/sync" && data != null) {
                        streamActive = true
                        reconcile(context, data.optJSONArray("notifications"), data.optInt("unread_notifications_count",-1))
                    }
                    if (path.startsWith("/api/notifications?") && data != null) reconcile(context, data.optJSONArray("notifications"), data.optInt("unread_count", -1))
                    if (path == "/api/notifications/ack") acknowledge(context, JSONObject(body))
                }
                res.toString()
            } catch (_: Exception) {
                JSONObject().put("ok", false).put("error", "Mother Base connection failed or timed out. Refresh before retrying a write.").toString()
            }
        }
        return id
    }
    fun poll(id: String): String = jobs.remove(id) ?: ""
    @Synchronized fun stopStream() {
        generation.incrementAndGet()
        streamActive = false
        streamRunning = false
        stream?.disconnect()
    }
    @Synchronized fun startStream(context: Context, origin: String, token: String) {
        if (streamRunning) return
        stopStream()
        if (token.isBlank() || !validOrigin(origin)) return
        if (origin.startsWith("https://")) {
            streamRunning = true
            executor.execute {
                try { autoSync(context, origin, token) } catch (_: Exception) { streamActive = false }
                finally { streamRunning = false }
            }
            return
        }
        val current = generation.get()
        streamRunning = true
        Thread {
            val delays = longArrayOf(2000, 5000, 10000, 30000)
            var attempt = 0
            while (generation.get() == current) {
                var conn: HttpURLConnection? = null
                try {
                    val sync = request(origin, token, "/api/mobile/sync", "GET", "")
                    if (!sync.optBoolean("ok")) throw IllegalStateException("Sync failed")
                    val data = sync.optJSONObject("data")
                    if (data != null) reconcile(context, data.optJSONArray("notifications"), data.optInt("unread_notifications_count", -1))
                    revisions.incrementAndGet()
                    conn = connect(origin, token, "/api/events/stream", "GET", "text/event-stream")
                    stream = conn
                    if (conn.responseCode != 200) throw IllegalStateException("Stream failed")
                    streamActive = true
                    attempt = 0
                    conn.inputStream.bufferedReader().use { reader ->
                        var event = ""
                        val payload = StringBuilder()
                        while (generation.get() == current) {
                            val line = reader.readLine() ?: break
                            when {
                                line.startsWith("event:") -> event = line.substringAfter(":").trim()
                                line.startsWith("data:") -> payload.append(line.substringAfter(":").trim())
                                line.isEmpty() && event.isNotEmpty() -> {
                                    val obj = JSONObject(payload.toString())
                                    when (event) {
                                        "notification.created" -> obj.optJSONObject("notification")?.let { postNotification(context, it) }
                                        "notification.acked" -> acknowledge(context, obj)
                                        "snapshot" -> reconcile(context, obj.optJSONArray("notifications"), obj.optInt("unread_notifications", -1))
                                    }
                                    revisions.incrementAndGet()
                                    event = ""
                                    payload.clear()
                                }
                            }
                        }
                    }
                } catch (_: Exception) {
                    if (generation.get() == current) { streamActive = false; revisions.incrementAndGet() }
                } finally {
                    conn?.disconnect()
                    if (conn != null && generation.get() == current) {
                        streamActive = false
                        revisions.incrementAndGet()
                    }
                }
                if (generation.get() == current) {
                    try { Thread.sleep(delays[attempt.coerceAtMost(3)]) } catch (_: InterruptedException) {}
                    attempt++
                }
            }
        }.apply { isDaemon = true; start() }
    }
    private val notificationPrefix = "mother-base:"
    private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)
    private fun postNotification(context: Context, item: JSONObject) {
        val id = item.optString("id")
        if (id.isBlank() || item.optInt("acked", 0) != 0 || item.optBoolean("acked")) return
        val nm = manager(context)
        val tag = notificationPrefix + id
        if (nm.activeNotifications.any { it.tag == tag }) return
        val urgent = item.optString("severity") in setOf("urgent", "action_needed")
        val channel = if (urgent) "mother-base-urgent" else "mother-base-alerts"
        nm.createNotificationChannel(NotificationChannel(channel, if (urgent) "Mother Base urgent" else "Mother Base alerts",
            if (urgent) NotificationManager.IMPORTANCE_HIGH else NotificationManager.IMPORTANCE_DEFAULT))
        val approval = item.optString("approval_id").takeUnless { it == "null" || it.isBlank() }
        val activity = item.optString("activity_session_id").takeUnless { it == "null" || it.isBlank() }
        val uri = Uri.Builder().scheme("aether").authority("mother").appendQueryParameter("tab",
            if (approval != null) "approvals" else if (activity != null) "activity" else "notifications")
            .appendQueryParameter("id", approval ?: activity ?: id).build()
        val intent = Intent(Intent.ACTION_VIEW, uri, context, MainActivity::class.java)
        val pi = PendingIntent.getActivity(context, id.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val n = Notification.Builder(context, channel)
            .setSmallIcon(android.R.drawable.ic_dialog_info).setContentTitle(item.optString("title", "Mother Base"))
            .setContentText(item.optString("body")).setStyle(Notification.BigTextStyle().bigText(item.optString("body")))
            .setContentIntent(pi).setAutoCancel(false).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PRIVATE).build()
        try { nm.notify(tag, 1, n) } catch (_: SecurityException) {}
    }
    private fun acknowledge(context: Context, obj: JSONObject) {
        val nm = manager(context)
        val ids = obj.optJSONArray("ids") ?: JSONArray()
        if (obj.optBoolean("all")) {
            nm.activeNotifications.filter { it.tag?.startsWith(notificationPrefix) == true }.forEach { nm.cancel(it.tag, it.id) }
        } else for (i in 0 until ids.length()) nm.cancel(notificationPrefix + ids.optString(i), 1)
    }
    private fun reconcile(context: Context, items: JSONArray?, unreadCount: Int) {
        if (items == null) return
        val tags = mutableSetOf<String>()
        for (i in 0 until items.length()) items.optJSONObject(i)?.let {
            tags.add(notificationPrefix + it.optString("id"))
            postNotification(context, it)
        }
        if (unreadCount >= 0 && unreadCount <= items.length()) {
            val nm = manager(context)
            nm.activeNotifications.filter { it.tag?.startsWith(notificationPrefix) == true && it.tag !in tags }
                .forEach { nm.cancel(it.tag, it.id) }
        }
    }
    fun schedule(context: Context) {
        val scheduler = context.getSystemService(JobScheduler::class.java)
        val existing = scheduler.getPendingJob(8787)
        val period = 120 * 60 * 1000L
        if (existing?.intervalMillis == period) return
        val job = JobInfo.Builder(8787, ComponentName(context, MotherBaseAlertJob::class.java))
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(period).setPersisted(true).build()
        scheduler.schedule(job)
    }
    fun cancelSchedule(context: Context) {
        context.getSystemService(JobScheduler::class.java).cancel(8787)
        acknowledge(context, JSONObject().put("all", true))
    }
    private fun workingHours(): Boolean {
        val c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("Africa/Johannesburg"))
        val day = c.get(java.util.Calendar.DAY_OF_WEEK)
        val hour = c.get(java.util.Calendar.HOUR_OF_DAY)
        return when(day) {
            java.util.Calendar.SUNDAY -> false
            java.util.Calendar.SATURDAY -> hour in 8..12
            else -> hour in 8..16
        }
    }
    private fun autoSync(context: Context, origin: String, token: String) {
        if (!workingHours() || token.isBlank() || !validOrigin(origin)) return
        val prefs = context.getSharedPreferences("mother_sync_clock", Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        synchronized(prefs) {
        if (now - prefs.getLong("attempt", 0) < 120 * 60 * 1000L) {
            streamActive = now - prefs.getLong("success", 0) < 120 * 60 * 1000L
            return
        }
        prefs.edit().putLong("attempt",now).apply()
        }
        val result = request(origin, token, "/api/mobile/sync", "GET", "")
        streamActive = result.optBoolean("ok")
        if (streamActive) {
            prefs.edit().putLong("success", now).apply()
            result.optJSONObject("data")?.let {
                reconcile(context,it.optJSONArray("notifications"),it.optInt("unread_notifications_count",-1))
            }
            revisions.incrementAndGet()
        }
    }
    fun backgroundCheck(context: Context) {
        if (!workingHours()) return
        val bridge = AetherNativeBridge(context)
        val origin = bridge.motherOrigin()
        val token = bridge.loadMotherAccess(origin)
        autoSync(context, origin, token)
    }

}

class MotherBaseAlertJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread {
            try { MotherBaseTransport.backgroundCheck(applicationContext) } catch (_: Exception) {}
            jobFinished(params, false)
        }.start()
        return true
    }
    override fun onStopJob(params: JobParameters): Boolean = false
}
