package com.thodari.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;

import androidx.core.app.AlarmManagerCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.location.LocationManagerCompat;

/**
 * Tells the traveller when their wake-up alarm can no longer ring: Android closed the app, the phone
 * restarted, location went off, or positions stopped coming. While a stop is set a system alarm is
 * kept a few minutes ahead, and Android delivers it even when the app is gone or the phone asleep.
 */
public class Watchdog extends BroadcastReceiver {
    private static final String CHANNEL = "wake_up_stopped";
    private static final int NOTIFICATION_ID = 7311;
    static final int LOST_ID = 7308; // shared with arrival.ts, which may notice first: never two notices
    private static final String PREFS = "watchdog", ARMED = "armed";
    private static final long AHEAD_MS = 6 * 60_000, REFRESH_MS = 60_000, LOST_MS = 5 * 60_000;

    /** When this process last set the system alarm; 0 = never, so a restarted process knows the trip was lost. */
    private static long setAt;
    private static long positionAt; // the last arm(): a position, or the stop being set
    private static boolean lostTold, lostOurs; // "Can't find you" is out; posted from here, not by the page

    /** Called on every position while a stop is set; only notes the time if the alarm was moved in the last minute. */
    static synchronized void arm(Context ctx) {
        positionAt = SystemClock.elapsedRealtime();
        // The page clears its own notice, once a position is good enough. setAt 0: one may be left from before a restart
        if (lostOurs || setAt == 0) found(ctx);
        if (setAt != 0 && SystemClock.elapsedRealtime() - setAt < REFRESH_MS) return;
        prefs(ctx).edit().putBoolean(ARMED, true).apply();
        NotificationManagerCompat.from(ctx).cancel(NOTIFICATION_ID); // working again
        schedule(ctx);
    }

    static synchronized void disarm(Context ctx) {
        setAt = 0;
        prefs(ctx).edit().putBoolean(ARMED, false).apply();
        alarms(ctx).cancel(pending(ctx));
        NotificationManagerCompat.from(ctx).cancel(NOTIFICATION_ID);
        if (lostTold) found(ctx);
    }

    /** The page is about to say "Can't find you": false if that has been said already. */
    static synchronized boolean pageLost() {
        boolean first = !lostTold;
        lostTold = true;
        lostOurs = false;
        return first;
    }

    static synchronized void found(Context ctx) {
        lostTold = lostOurs = false;
        NotificationManagerCompat.from(ctx).cancel(LOST_ID);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        check(context.getApplicationContext()); // our alarm, or the phone has restarted
    }

    private static synchronized void check(Context ctx) {
        if (!prefs(ctx).getBoolean(ARMED, false)) return;
        LocationManager lm = (LocationManager) ctx.getSystemService(Context.LOCATION_SERVICE);
        boolean locationOn = lm != null && LocationManagerCompat.isLocationEnabled(lm);
        if (setAt != 0 && locationOn && MainActivity.isTracking(ctx)) {
            schedule(ctx); // same process, still tracking: keep watching
            if (!lostTold && SystemClock.elapsedRealtime() - positionAt >= LOST_MS) {
                lostTold = lostOurs = true;
                showNotification(ctx, LOST_ID, "Can't find you. The alarm may not ring", "Tap to check");
            }
            return;
        }
        setAt = 0;
        prefs(ctx).edit().putBoolean(ARMED, false).apply(); // told once; the app arms it again when it resumes
        if (lostTold) found(ctx); // this says more
        showNotification(ctx, NOTIFICATION_ID, "Your wake-up alarm stopped working",
            locationOn ? "Tap to continue" : "Location is off. Turn it on, then tap to continue");
    }

    private static void schedule(Context ctx) {
        setAt = SystemClock.elapsedRealtime();
        AlarmManagerCompat.setAndAllowWhileIdle(alarms(ctx), AlarmManager.ELAPSED_REALTIME_WAKEUP, setAt + AHEAD_MS, pending(ctx));
    }

    private static AlarmManager alarms(Context ctx) {
        return (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
    }

    private static PendingIntent pending(Context ctx) {
        return PendingIntent.getBroadcast(ctx, 3, new Intent(ctx, Watchdog.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private static void showNotification(Context ctx, int id, String title, String body) {
        // The traveller may be asleep: the wake-up tone, at alarm volume
        Uri sound = Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/game_wake_up");
        long[] vibration = { 0, 800, 600, 800, 600, 800 };
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(CHANNEL) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Wake-up alarm stopped", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("When your wake-up alarm can no longer ring");
            channel.setSound(sound, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
            channel.enableVibration(true);
            channel.setVibrationPattern(vibration);
            channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(channel);
        }

        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent open = launch == null ? null : PendingIntent.getActivity(
            ctx, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(ctx.getApplicationInfo().icon)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setVibrate(vibration)
            .setSound(sound, AudioManager.STREAM_ALARM)
            .setAutoCancel(true)
            .setContentIntent(open);
        try {
            NotificationManagerCompat.from(ctx).notify(id, builder.build());
        } catch (SecurityException ignored) {
            // notifications declined: nothing else can reach them with the app closed
        }
    }
}
