package com.thodari.app;

import android.content.Context;
import android.media.AudioAttributes;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Says alerts aloud at alarm volume. Android's own voice, because the page's speech is muted once
 * the phone is locked.
 */
final class Speaker {
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final Map<String, Runnable> startCalls = new HashMap<>();
    private static final Map<String, Runnable> doneCalls = new HashMap<>();
    private static TextToSpeech tts;
    private static boolean ready;
    private static String waitingText; // asked for while the voice was starting: only the newest matters
    private static Runnable waitingStart;
    private static Runnable waitingDone;
    private static int count;

    private Speaker() {}

    /**
     * Both run on the main thread. `started`: the first word is being said. `done` also runs when the
     * phone has no voice installed, but neither does if the voice engine hangs.
     */
    static void say(Context ctx, String text, Runnable started, Runnable done) {
        MAIN.post(() -> start(ctx, text, started, done));
    }

    private static void start(Context ctx, String text, Runnable started, Runnable done) {
        if (text == null || text.isEmpty()) { done.run(); return; }
        if (ready) { speak(text, started, done); return; }
        if (waitingDone != null) waitingDone.run();
        waitingText = text;
        waitingStart = started;
        waitingDone = done;
        if (tts != null) return; // still starting
        tts = new TextToSpeech(ctx.getApplicationContext(), status -> MAIN.post(() -> {
            String t = waitingText;
            Runnable s = waitingStart;
            Runnable d = waitingDone;
            waitingText = null;
            waitingStart = null;
            waitingDone = null;
            if (status != TextToSpeech.SUCCESS) {
                tts = null; // try again next time
                if (d != null) d.run();
                return;
            }
            prepare();
            if (t != null) speak(t, s, d);
        }));
    }

    static void stop() {
        MAIN.post(() -> {
            waitingText = null;
            waitingStart = null;
            waitingDone = null;
            startCalls.clear();
            doneCalls.clear();
            if (ready) tts.stop();
        });
    }

    private static void prepare() {
        ready = true;
        Locale india = new Locale("en", "IN"); // alerts are in English, names mostly Indian
        tts.setLanguage(tts.isLanguageAvailable(india) >= TextToSpeech.LANG_AVAILABLE ? india : Locale.ENGLISH);
        tts.setAudioAttributes(new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build());
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override public void onStart(String id) { MAIN.post(() -> run(startCalls.remove(id))); }
            @Override public void onDone(String id) { finished(id); }
            @Override public void onError(String id) { finished(id); }
            @Override public void onStop(String id, boolean interrupted) { finished(id); }
        });
    }

    private static void speak(String text, Runnable started, Runnable done) {
        String id = "say" + (++count);
        startCalls.put(id, started);
        doneCalls.put(id, done);
        if (tts.speak(text, TextToSpeech.QUEUE_ADD, new Bundle(), id) != TextToSpeech.SUCCESS) finished(id);
    }

    private static void finished(String id) {
        MAIN.post(() -> {
            startCalls.remove(id);
            run(doneCalls.remove(id));
        });
    }

    private static void run(Runnable call) {
        if (call != null) call.run();
    }
}
