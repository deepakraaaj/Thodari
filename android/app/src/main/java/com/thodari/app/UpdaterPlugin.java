package com.thodari.app;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;

/**
 * Updates from inside the app: finds the newest published version, downloads it here and hands it
 * to Android, which refuses an APK signed by anyone else.
 */
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {
    private static final String RELEASES = "https://github.com/deepakraaaj/Thodari/releases/";

    private final OkHttpClient client = new OkHttpClient();
    private static final String RESULT = "com.thodari.app.UPDATE_RESULT";
    private boolean downloading;
    private BroadcastReceiver receiver;

    /** Newest version ("0.2.0"), from where the "latest" page leads: no account and no request limit. Null: none. */
    static String latestVersion(OkHttpClient client) throws IOException {
        try (Response res = client.newBuilder().followRedirects(false).build()
                .newCall(new Request.Builder().url(RELEASES + "latest").head().build()).execute()) {
            String to = res.header("Location", "");
            int at = to.lastIndexOf("/tag/v");
            return at < 0 ? null : to.substring(at + 6);
        }
    }

    static String fileUrl(String version, String name) { return RELEASES + "download/v" + version + "/" + name; }

    @PluginMethod
    public void latest(PluginCall call) {
        new Thread(() -> {
            try {
                String version = latestVersion(client);
                if (version == null) { call.reject("no release"); return; }
                JSObject ret = new JSObject();
                ret.put("version", version);
                call.resolve(ret);
            } catch (IOException e) {
                call.reject("offline");
            }
        }).start();
    }

    /** Downloads `version` ("progress" events, 0-100) and installs it. */
    @PluginMethod
    public void install(PluginCall call) {
        String version = call.getString("version", "");
        if (!version.matches("[0-9.]+")) { call.reject("bad version"); return; }
        synchronized (this) {
            if (downloading) { call.reject("busy"); return; }
            downloading = true;
        }
        File dir = new File(getContext().getCacheDir(), "updates"), apk = new File(dir, "Thodari-" + version + ".apk");
        if (isUpdate(apk)) { finish(call, apk); return; } // downloaded before, not installed then
        client.newCall(new Request.Builder().url(fileUrl(version, "Thodari.apk")).build()).enqueue(new Callback() {
            @Override public void onFailure(Call c, IOException e) { fail(call); }
            @Override public void onResponse(Call c, Response res) {
                try (Response r = res) {
                    if (!r.isSuccessful() || r.body() == null) throw new IOException("HTTP " + r.code());
                    dir.mkdirs();
                    File[] old = dir.listFiles();
                    if (old != null) for (File f : old) f.delete();
                    save(r.body().byteStream(), apk, r.body().contentLength());
                    if (!isUpdate(apk)) throw new IOException("not an update");
                    finish(call, apk);
                } catch (IOException e) {
                    apk.delete();
                    fail(call);
                }
            }
        });
    }

    private void save(InputStream in, File to, long size) throws IOException {
        try (OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[64 * 1024];
            long done = 0;
            int told = -1;
            for (int n; (n = in.read(buf)) > 0; ) {
                out.write(buf, 0, n);
                done += n;
                int percent = size > 0 ? (int) (done * 100 / size) : 0;
                if (percent == told) continue;
                told = percent;
                JSObject o = new JSObject();
                o.put("percent", percent);
                notifyListeners("progress", o);
            }
        }
    }

    /** A complete APK of this app, newer than the one running. */
    private boolean isUpdate(File apk) {
        if (!apk.exists()) return false;
        Context ctx = getContext();
        try {
            PackageInfo next = ctx.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
            PackageInfo mine = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return next != null && ctx.getPackageName().equals(next.packageName)
                && PackageInfoCompat.getLongVersionCode(next) > PackageInfoCompat.getLongVersionCode(mine);
        } catch (Exception e) {
            return false;
        }
    }

    /**
     * Android 12 and newer install an app's update of itself without asking, once it has been allowed
     * to install apps. Otherwise (older, or not allowed yet) Android answers with its question to show.
     */
    private void finish(PluginCall call, File apk) {
        synchronized (this) { downloading = false; }
        Context ctx = getContext();
        PackageInstaller installer = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(ctx.getPackageName());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        try {
            int id = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(id)) {
                try (InputStream in = new FileInputStream(apk); OutputStream out = session.openWrite("thodari", 0, apk.length())) {
                    byte[] buf = new byte[64 * 1024];
                    for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                    session.fsync(out);
                }
                listen(ctx, call);
                int mutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0; // Android adds the result
                session.commit(PendingIntent.getBroadcast(ctx, id, new Intent(RESULT).setPackage(ctx.getPackageName()),
                    PendingIntent.FLAG_UPDATE_CURRENT | mutable).getIntentSender());
            }
        } catch (IOException | RuntimeException e) {
            call.reject("can't install");
        }
    }

    /** No answer comes when it's installed straight away: Android closes the app to replace it. */
    private void listen(Context ctx, PluginCall call) {
        if (receiver != null) ctx.unregisterReceiver(receiver);
        receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent result) {
                int status = result.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                Intent question = result.getParcelableExtra(Intent.EXTRA_INTENT);
                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION && question != null) {
                    ctx.startActivity(question.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    return; // the answer to it comes here too
                }
                ctx.unregisterReceiver(this);
                receiver = null;
                if (status == PackageInstaller.STATUS_SUCCESS || status == PackageInstaller.STATUS_FAILURE_ABORTED) call.resolve(); // aborted: they said no
                else call.reject("install failed");
            }
        };
        ContextCompat.registerReceiver(ctx, receiver, new IntentFilter(RESULT), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    /** Just updated: the app was closed for it, so offer the way back in. */
    public static class Updated extends BroadcastReceiver {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            if (!Intent.ACTION_MY_PACKAGE_REPLACED.equals(intent.getAction())) return;
            UpdateCheckJob.schedule(ctx);
            UpdateCheckJob.channel(ctx);
            PendingIntent open = PendingIntent.getActivity(ctx, 4, new Intent(ctx, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            try {
                NotificationManagerCompat.from(ctx).notify(UpdateCheckJob.NOTIFICATION_ID, new NotificationCompat.Builder(ctx, UpdateCheckJob.CHANNEL)
                    .setSmallIcon(ctx.getApplicationInfo().icon)
                    .setContentTitle("Thodari is updated")
                    .setContentText("Tap to open it and see what's new")
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setAutoCancel(true)
                    .setContentIntent(open)
                    .build());
            } catch (SecurityException ignored) {} // notifications declined
        }
    }

    private void fail(PluginCall call) {
        synchronized (this) { downloading = false; }
        call.reject("download failed");
    }
}
