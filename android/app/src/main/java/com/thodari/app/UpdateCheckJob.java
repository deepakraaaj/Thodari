package com.thodari.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.IOException;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * Looks for a new version every few hours, also with the app closed, and says once per version what
 * it brings. Android picks the exact moment, to save battery.
 */
public class UpdateCheckJob extends JobService {
    static final String CHANNEL = "app_updates";
    static final int NOTIFICATION_ID = 7320; // "Thodari is updated" replaces it
    private static final int JOB_ID = 7321;
    private static final long EVERY_MS = 6 * 60 * 60_000L;

    /** Repeating it is harmless; a job already waiting keeps its time. */
    static void schedule(Context ctx) {
        JobScheduler jobs = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        for (JobInfo job : jobs.getAllPendingJobs()) if (job.getId() == JOB_ID) return;
        jobs.schedule(new JobInfo.Builder(JOB_ID, new ComponentName(ctx, UpdateCheckJob.class))
            .setPeriodic(EVERY_MS)
            .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
            .setPersisted(true) // also after a restart
            .build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            try { check(); } catch (Exception e) { /* offline or unreadable: next time */ }
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return false; }

    private void check() throws Exception {
        if (MainActivity.isTracking(this)) return; // a ride or wake-up alarm: they can't update now
        OkHttpClient client = new OkHttpClient();
        String version = UpdaterPlugin.latestVersion(client);
        String mine = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        SharedPreferences told = getSharedPreferences("updates", MODE_PRIVATE);
        if (version == null || !isNewer(version, mine) || version.equals(told.getString("told", ""))) return;
        if (notify(whatsNew(client, version))) told.edit().putString("told", version).apply();
    }

    /** One line per change; a plain sentence if the release doesn't say. */
    private static String whatsNew(OkHttpClient client, String version) {
        try (Response res = client.newCall(new Request.Builder().url(UpdaterPlugin.fileUrl(version, "whats-new.json")).build()).execute()) {
            JSONArray items = new JSONObject(res.body().string()).getJSONArray("items");
            StringBuilder text = new StringBuilder();
            for (int i = 0; i < Math.min(items.length(), 4); i++) text.append(i == 0 ? "" : "\n").append("• ").append(items.getString(i));
            if (text.length() > 0) return text.toString();
        } catch (Exception e) { /* below */ }
        return "Tap to update. Your name and places stay.";
    }

    private boolean notify(String text) {
        channel(this);
        PendingIntent open = PendingIntent.getActivity(this, 4, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationManagerCompat nm = NotificationManagerCompat.from(this);
        if (!nm.areNotificationsEnabled()) return false;
        try {
            nm.notify(NOTIFICATION_ID, new NotificationCompat.Builder(this, CHANNEL)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle("New Thodari version. Tap to update")
                .setContentText(text.split("\n")[0])
                .setStyle(new NotificationCompat.BigTextStyle().bigText(text))
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(open)
                .build());
            return true;
        } catch (SecurityException e) {
            return false;
        }
    }

    static void channel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        ((NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE))
            .createNotificationChannel(new NotificationChannel(CHANNEL, "App updates", NotificationManager.IMPORTANCE_HIGH));
    }

    /** "0.10.0" is newer than "0.9.9"; anything that isn't a version number is not newer. */
    static boolean isNewer(String a, String b) {
        if (!a.matches("\\d+(\\.\\d+)*") || !b.matches("\\d+(\\.\\d+)*")) return false;
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int d = (i < x.length ? Integer.parseInt(x[i]) : 0) - (i < y.length ? Integer.parseInt(y[i]) : 0);
            if (d != 0) return d > 0;
        }
        return false;
    }
}
