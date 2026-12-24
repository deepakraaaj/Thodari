package com.thodari.app;

import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Base64;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayDeque;

/** Friends' voices out loud while the phone is locked (the page can't play then), one after another. */
final class VoicePlayer {
    interface Done { void played(boolean yes); } // java.util.function needs Android 7

    private static final class Clip {
        final String data; final Done done;
        Clip(String data, Done done) { this.data = data; this.done = done; }
    }

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final long STUCK_MS = 20_000; // a clip is 10 s at most
    private static final ArrayDeque<Clip> queue = new ArrayDeque<>();
    private static boolean busy;

    private VoicePlayer() {}

    /** `done` gets false if it wasn't played: silent, vibrate, Do Not Disturb, volume off, in a call, or unreadable. */
    static void play(Context ctx, String data, Done done) {
        MAIN.post(() -> { queue.add(new Clip(data, done)); if (!busy) next(ctx.getApplicationContext()); });
    }

    private static boolean mayPlay(Context app) {
        AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        if (am.getRingerMode() != AudioManager.RINGER_MODE_NORMAL || am.getMode() != AudioManager.MODE_NORMAL
            || am.getStreamVolume(AudioManager.STREAM_MUSIC) == 0 || ArrivalAlarm.isRinging()) return false;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        return ((NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE)).getCurrentInterruptionFilter()
            <= NotificationManager.INTERRUPTION_FILTER_ALL;
    }

    private static void next(Context app) {
        Clip clip = queue.poll();
        busy = clip != null;
        if (clip == null) return;
        if (!mayPlay(app)) { clip.done.played(false); next(app); return; }

        // Media sound: the volume keys set it, and with earphones in only they play it
        AudioAttributes voice = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        AudioFocusRequest focus = Build.VERSION.SDK_INT < Build.VERSION_CODES.O ? null
            : new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK).setAudioAttributes(voice).build();
        File file = new File(app.getCacheDir(), "voice-in");
        MediaPlayer player = new MediaPlayer();
        boolean[] over = { false };
        Done end = (played) -> {
            if (over[0]) return;
            over[0] = true;
            player.release();
            file.delete();
            if (focus != null) am.abandonAudioFocusRequest(focus); // music comes back up
            clip.done.played(played);
            next(app);
        };
        try {
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(Base64.decode(clip.data, Base64.DEFAULT)); }
            player.setAudioAttributes(voice);
            player.setWakeMode(app, PowerManager.PARTIAL_WAKE_LOCK);
            player.setDataSource(file.getPath());
            player.setOnCompletionListener(p -> end.played(true));
            player.setOnErrorListener((p, what, extra) -> { end.played(false); return true; });
            player.prepare();
            if (focus != null) am.requestAudioFocus(focus);
            player.start();
            MAIN.postDelayed(() -> end.played(true), STUCK_MS);
        } catch (Exception e) {
            end.played(false);
        }
    }
}
