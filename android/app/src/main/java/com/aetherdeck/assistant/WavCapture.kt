package com.aetherdeck.assistant

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.util.Base64
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder

internal object WavCapture {
    private val rate = 16000
    private val maxBytes = rate * 2 * 120
    private class Session(val recorder: AudioRecord) {
        @Volatile var running = true
        @Volatile var failure: String? = null
        val samples = ByteArrayOutputStream()
        lateinit var thread: Thread
    }
    private var session: Session? = null
    private fun fail(message: String) = JSONObject().put("ok", false).put("error", message).toString()
    @Synchronized fun start(context: Context): String {
        if (session != null) return fail("Recording already active")
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED)
            return fail("Microphone permission required. Grant it in Settings > Sensors.")
        try {
            val min = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
            if (min <= 0) return fail("PCM microphone format unavailable")
            val rec = AudioRecord(MediaRecorder.AudioSource.MIC, rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min * 2, 4096))
            try {
                check(rec.state == AudioRecord.STATE_INITIALIZED)
                rec.startRecording()
                check(rec.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            } catch (e: Exception) { rec.release(); throw e }
            val s = Session(rec)
            session = s
            s.thread = Thread {
                val buf = ByteArray(4096)
                try {
                    while (s.running && s.samples.size() < maxBytes) {
                        val n = rec.read(buf, 0, minOf(buf.size, maxBytes - s.samples.size()))
                        if (n > 0) s.samples.write(buf, 0, n)
                        else if (n < 0 && s.running) { s.failure = "Microphone read failed ($n)"; break }
                    }
                } catch (e: Exception) { s.failure = "Microphone capture failed" }
                finally { try { rec.stop() } catch (_: Exception) {}; rec.release() }
            }.apply { isDaemon = true; start() }
            return JSONObject().put("ok", true).toString()
        } catch (e: Exception) { return fail("Could not start microphone recording") }
    }
    @Synchronized fun finish(discard: Boolean): String {
        val s = session ?: return fail("No active recording")
        session = null
        s.running = false
        try { s.recorder.stop() } catch (_: Exception) {}
        s.thread.join(2000)
        if (discard) return JSONObject().put("ok", true).toString()
        if (s.thread.isAlive) return fail("Microphone did not stop cleanly")
        s.failure?.let { return fail(it) }
        val pcm = s.samples.toByteArray()
        if (pcm.size < 320) return fail("No usable microphone audio captured")
        val wav = ByteBuffer.allocate(44 + pcm.size).order(ByteOrder.LITTLE_ENDIAN)
        wav.put("RIFF".toByteArray()).putInt(36 + pcm.size).put("WAVEfmt ".toByteArray()).putInt(16)
        wav.putShort(1).putShort(1).putInt(rate).putInt(rate * 2).putShort(2).putShort(16)
        wav.put("data".toByteArray()).putInt(pcm.size).put(pcm)
        return JSONObject().put("ok",true).put("audio_b64",Base64.encodeToString(wav.array(),Base64.NO_WRAP)).put("bytes",wav.capacity()).toString()
    }
}
