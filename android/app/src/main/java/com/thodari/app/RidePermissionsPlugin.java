package com.thodari.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.location.LocationManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.location.LocationManagerCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;
import com.google.android.gms.location.Priority;

/**
 * One-tap system prompts so riders never have to dig through Settings:
 *  - notification permission (Android 13+), so the "sharing location" notice shows
 *  - battery-optimisation exemption, so the OS doesn't stop tracking when locked
 *  - device location switched on (Google's "Turn on location?" dialog)
 * and posts group alerts as high-priority notifications, which still buzz and
 * ring on a locked screen (in-app haptics and speech get muted in the background).
 */
@CapacitorPlugin(
    name = "RidePermissions",
    permissions = {
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class RidePermissionsPlugin extends Plugin {

    private static final int LOCATION_SETTINGS_REQUEST = 7301;
    private static final String ALERT_CHANNEL = "ride_alerts";
    private static final int ALERT_ID = 7302; // default slot: "back together" replaces "separated"
    private static final long[] ALERT_VIBRATION = { 0, 400, 200, 400 };
    private static final String FRIEND_CHANNEL = "friend_alerts";
    private MediaPlayer chime; // kept, or it could be cleaned up mid-chime
    private PluginCall pendingLocationCall;

    /** `tone`: "voice" or "met" for those sounds; left out, a group alert with the phone's own sound. */
    @PluginMethod
    public void notifyAlert(PluginCall call) {
        Context ctx = getContext();
        String tone = call.getString("tone", "");
        // Android fixes a channel's sound when it's created, so each sound has its own channel
        String channelId = ALERT_CHANNEL, name = "Group alerts", about = "When someone separates from or rejoins the group";
        Uri sound = Settings.System.DEFAULT_NOTIFICATION_URI;
        if (tone.equals("voice")) {
            channelId = "voice_messages"; name = "Voice messages"; about = "When a friend talks while the app is closed";
            sound = toneUri(ctx, "voice_message");
        } else if (tone.equals("met")) {
            channelId = "met"; name = "You've met"; about = "When you meet the friend you're tracking";
            sound = toneUri(ctx, "met");
        }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(channelId) == null) {
            NotificationChannel channel = new NotificationChannel(channelId, name, NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription(about);
            channel.setSound(sound, new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build());
            channel.enableVibration(true);
            channel.setVibrationPattern(ALERT_VIBRATION);
            nm.createNotificationChannel(channel);
        }

        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent open = launch == null ? null : PendingIntent.getActivity(
            ctx, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, channelId)
            .setSmallIcon(ctx.getApplicationInfo().icon)
            .setContentTitle(call.getString("title", "Thodari"))
            .setContentText(call.getString("body", ""))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVibrate(ALERT_VIBRATION)
            .setSound(sound)
            .setAutoCancel(true)
            .setContentIntent(open);
        try {
            NotificationManagerCompat.from(ctx).notify(call.getInt("id", ALERT_ID), builder.build());
        } catch (SecurityException e) {
            // notification permission declined: nothing more we can do while locked
        }
        call.resolve();
    }

    @PluginMethod
    public void getSystemInsets(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("top", MainActivity.insetTop);
        ret.put("bottom", MainActivity.insetBottom);
        call.resolve(ret);
    }

    @PluginMethod
    public void startAlarm(PluginCall call) {
        ArrivalAlarm.start(getContext(), call.getString("title", "Wake up"), call.getString("body", ""),
            call.getString("action", "I'm awake"), "kelambu".equals(call.getString("tone")) ? R.raw.kelambu : R.raw.wake_up);
        call.resolve();
    }

    private static Uri toneUri(Context ctx, String name) {
        return Uri.parse("android.resource://" + ctx.getPackageName() + "/raw/" + name);
    }

    /**
     * Friend approach alert: a short chime at alarm volume (1 = one call, 2 = call and answer,
     * so the two are told apart without looking) plus a notification on a silent channel,
     * so the notification's own sound doesn't cover the chime.
     */
    @PluginMethod
    public void friendChime(PluginCall call) {
        Context ctx = getContext();
        boolean twice = call.getInt("level", 1) == 2;
        MediaPlayer player = MediaPlayer.create(ctx, twice ? R.raw.friend_closer : R.raw.friend_coming,
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build(), AudioManager.AUDIO_SESSION_ID_GENERATE);
        if (player != null) { // null: sound unavailable, the notification still vibrates
            chime = player;
            player.setOnCompletionListener(MediaPlayer::release);
            player.start();
        }

        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(FRIEND_CHANNEL) == null) {
            NotificationChannel channel = new NotificationChannel(
                FRIEND_CHANNEL, "Friend alerts", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("When a friend you're waiting for gets close");
            channel.setSound(null, null); // the chime plays separately, at alarm volume
            channel.enableVibration(true);
            channel.setVibrationPattern(ALERT_VIBRATION);
            channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(channel);
        }

        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent open = launch == null ? null : PendingIntent.getActivity(
            ctx, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, FRIEND_CHANNEL)
            .setSmallIcon(ctx.getApplicationInfo().icon)
            .setContentTitle(call.getString("title", "Thodari"))
            .setContentText(call.getString("body", ""))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setVibrate(ALERT_VIBRATION)
            .setAutoCancel(true)
            .setContentIntent(open);
        try {
            NotificationManagerCompat.from(ctx).notify(call.getInt("id", 7400), builder.build());
        } catch (SecurityException e) {
            // notifications declined: the chime still played
        }
        call.resolve();
    }

    @PluginMethod
    public void stopAlarm(PluginCall call) {
        ArrivalAlarm.stop(getContext()); // also puts the app back behind the lock screen
        call.resolve();
    }

    @PluginMethod
    public void isAlarmRinging(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("ringing", ArrivalAlarm.isRinging());
        call.resolve(ret);
    }

    @PluginMethod
    public void ensureLocationOn(PluginCall call) {
        if (isLocationOn()) {
            resolve(call, true);
            return;
        }
        LocationSettingsRequest request = new LocationSettingsRequest.Builder()
            .addLocationRequest(new LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 1000).build())
            .setAlwaysShow(true)
            .build();

        LocationServices.getSettingsClient(getActivity())
            .checkLocationSettings(request)
            .addOnSuccessListener(r -> resolve(call, true))
            .addOnFailureListener(e -> {
                pendingLocationCall = call; // resolved in handleOnResume once the dialog closes
                try {
                    if (e instanceof ResolvableApiException) {
                        ((ResolvableApiException) e).startResolutionForResult(getActivity(), LOCATION_SETTINGS_REQUEST);
                    } else {
                        getActivity().startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS));
                    }
                } catch (IntentSender.SendIntentException | RuntimeException ex) {
                    pendingLocationCall = null;
                    resolve(call, false);
                }
            });
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (pendingLocationCall != null) {
            PluginCall call = pendingLocationCall;
            pendingLocationCall = null;
            resolve(call, isLocationOn());
        }
    }

    private boolean isLocationOn() {
        LocationManager lm = (LocationManager) getContext().getSystemService(android.content.Context.LOCATION_SERVICE);
        return lm != null && LocationManagerCompat.isLocationEnabled(lm); // compat: minSdk 22
    }

    @PluginMethod
    public void ensureNotifications(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || getPermissionState("notifications") == PermissionState.GRANTED) {
            resolve(call, true);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsCallback");
    }

    @PermissionCallback
    private void notificationsCallback(PluginCall call) {
        resolve(call, getPermissionState("notifications") == PermissionState.GRANTED);
    }

    @PluginMethod
    public void ensureBatteryExemption(PluginCall call) {
        if (isIgnoringBatteryOptimizations()) {
            resolve(call, true);
            return;
        }
        Intent intent = new Intent(
            Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
            Uri.parse("package:" + getContext().getPackageName())
        );
        try {
            startActivityForResult(call, intent, "batteryCallback");
        } catch (Exception e) {
            resolve(call, false); // some OEM builds hide this dialog
        }
    }

    @ActivityCallback
    private void batteryCallback(PluginCall call, ActivityResult result) {
        resolve(call, isIgnoringBatteryOptimizations());
    }

    private boolean isIgnoringBatteryOptimizations() {
        PowerManager pm = (PowerManager) getContext().getSystemService(android.content.Context.POWER_SERVICE);
        return pm != null && pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
    }

    private void resolve(PluginCall call, boolean granted) {
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }
}
