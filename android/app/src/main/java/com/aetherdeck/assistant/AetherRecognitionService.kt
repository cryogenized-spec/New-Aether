package com.aetherdeck.assistant

import android.content.Intent
import android.os.Bundle
import android.speech.RecognitionService
import android.speech.SpeechRecognizer

class AetherRecognitionService : RecognitionService() {
    override fun onStartListening(recognizerIntent: Intent?, listener: Callback?) {
        // Voice transcription is handled via Aether Deck's Whisper / Speech pipeline
        listener?.error(SpeechRecognizer.ERROR_NO_MATCH)
    }

    override fun onCancel(listener: Callback?) {
        listener?.endOfSpeech()
    }

    override fun onStopListening(listener: Callback?) {
        listener?.endOfSpeech()
    }
}
