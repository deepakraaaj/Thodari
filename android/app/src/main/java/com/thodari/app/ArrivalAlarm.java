package com.thodari.app;

import android.app.Activity;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/**
 * "Wake me near my stop": rings like an alarm clock (alarm volume, loops, keeps
 * vibrating) and shows a full-screen notification over the lock screen until
 * the traveller taps "I'm awake". Runs entirely on the phone, no network.
 */
public final class ArrivalAlarm {
    static final String CHANNEL = "arrival_alarm";
    static final int NOTIFICATION_ID = 7310;
    static final String EXTRA_ALARM = "thodari_alarm";
    private static final long[] PATTERN = { 0, 800, 600 };

    private static MediaPlayer player;
    /** The app screen, so stopping from anywhere (incl. the notification) puts it back behind the lock. */
    private static java.lang.ref.WeakReference<Activity> screen = new java.lang.ref.WeakReference<>(null);
    private static Vibrator vibrator;
    private static boolean ringing;
    private static final long FIRST_WORDS_MS = 3_000, WORDS_EVERY_MS = 15_000, QUIET_MAX_MS = 10_000;
    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static Runnable talk;
    private static final float MIN_VOLUME = 0.7f;
    private static int volumeBefore = -1, volumeRaised; // -1: the phone's alarm volume was left alone

    private ArrivalAlarm() {}

    static boolean isRinging() { return ringing; }

    /**
     * action = the stop button's label ("I'm awake" for the wake-up alarm, "Leaving now" for a friend);
     * tone = the R.raw sound to loop; speech = said over it every few seconds (null: tone only).
     */
    static synchronized void start(Context ctx, String title, String body, String action, int tone, String speech) {
        Context app = ctx.getApplicationContext();
        stopSound(app);
        ringing = true;
        raiseVolume(app);

        player = MediaPlayer.create(app, tone, new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build(), AudioManager.AUDIO_SESSION_ID_GENERATE);
        if (player != null) { // null: sound unavailable, vibration and the notification still wake them
            player.setLooping(true);
            player.start();
        }

        vibrator = (Vibrator) app.getSystemService(Context.VIBRATOR_SERVICE);
        if (vibrator != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(PATTERN, 0),
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
            } else {
                vibrator.vibrate(PATTERN, 0);
            }
        }

        showNotification(app, title, body, action);
        if (speech != null) talkOver(app, speech);
    }

    /** A phone whose alarm volume is low or 0 must still wake them. */
    private static void raiseVolume(Context app) {
        AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        int now = am.getStreamVolume(AudioManager.STREAM_ALARM);
        int wanted = Math.round(am.getStreamMaxVolume(AudioManager.STREAM_ALARM) * MIN_VOLUME);
        if (now >= wanted) return;
        try {
            am.setStreamVolume(AudioManager.STREAM_ALARM, wanted, 0);
        } catch (SecurityException e) {
            return; // Do Not Disturb forbids it: vibration and the notification still wake them
        }
        volumeBefore = now;
        volumeRaised = am.getStreamVolume(AudioManager.STREAM_ALARM);
    }

    /** Back to the person's own level, unless they moved it while it rang. */
    private static void restoreVolume(Context ctx) {
        if (volumeBefore < 0) return;
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        try {
            if (am.getStreamVolume(AudioManager.STREAM_ALARM) == volumeRaised) {
                am.setStreamVolume(AudioManager.STREAM_ALARM, volumeBefore, 0);
            }
        } catch (SecurityException ignored) {}
        volumeBefore = -1;
    }

    /** The tone goes quiet under the words, then comes back, even if the voice never says it's done. */
    private static void talkOver(Context app, String speech) {
        Runnable words = new Runnable() {
            @Override
            public void run() {
                Speaker.say(app, speech, () -> {
                    if (talk != this) return;
                    volume(0.15f);
                    MAIN.postDelayed(() -> { if (talk == this) volume(1f); }, QUIET_MAX_MS);
                }, () -> {
                    if (talk != this) return; // stopped, or another alarm took over
                    volume(1f);
                    MAIN.postDelayed(this, WORDS_EVERY_MS);
                });
            }
        };
        talk = words;
        MAIN.postDelayed(words, FIRST_WORDS_MS);
    }

    private static synchronized void volume(float v) {
        if (player != null) player.setVolume(v, v);
    }

    static void attach(Activity activity) { screen = new java.lang.ref.WeakReference<>(activity); }

    static synchronized void stop(Context ctx) {
        ringing = false;
        stopSound(ctx);
        Activity a = screen.get();
        if (a != null) a.runOnUiThread(() -> applyLockScreenFlags(a, false));
        NotificationManagerCompat.from(ctx.getApplicationContext()).cancel(NOTIFICATION_ID);
    }

    private static void stopSound(Context ctx) {
        if (talk != null) {
            MAIN.removeCallbacks(talk);
            talk = null;
            Speaker.stop();
        }
        if (player != null) {
            try { player.stop(); } catch (IllegalStateException ignored) {}
            player.release();
            player = null;
        }
        if (vibrator != null) {
            vibrator.cancel();
            vibrator = null;
        }
        restoreVolume(ctx);
    }

    private static void showNotification(Context app, String title, String body, String action) {
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Wake-up alarm", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Rings when you're close to your stop");
            channel.setSound(null, null);    // the alarm tone plays separately, at alarm volume
            channel.enableVibration(false);
            channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(channel);
        }

        Intent open = new Intent(app, MainActivity.class)
            .putExtra(EXTRA_ALARM, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent full = PendingIntent.getActivity(app, 1, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent awake = PendingIntent.getBroadcast(app, 2, new Intent(app, StopReceiver.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder b = new NotificationCompat.Builder(app, CHANNEL)
            .setSmallIcon(app.getApplicationInfo().icon)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setContentIntent(full)
            .setFullScreenIntent(full, true)
            .addAction(0, action, awake);
        try {
            NotificationManagerCompat.from(app).notify(NOTIFICATION_ID, b.build());
        } catch (SecurityException ignored) {
            // notifications declined: the tone and vibration still play
        }
    }

    /** Lets the app appear over the lock screen and light it up only while ringing. */
    static void applyLockScreenFlags(Activity activity, boolean show) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            activity.setShowWhenLocked(show);
            activity.setTurnScreenOn(show);
        }
    }

    /** The notification's "I'm awake" button. */
    public static class StopReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            stop(context);
        }
    }
}
