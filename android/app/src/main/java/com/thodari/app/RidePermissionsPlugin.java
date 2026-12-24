package com.thodari.app;

import android.Manifest;
import android.app.KeyguardManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.content.pm.PackageManager;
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
import androidx.core.content.ContextCompat;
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

import java.util.Arrays;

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
    /** Tone sets in res/raw, named <set>_<tone>; the first is the default. */
    private static final String[] STYLES = { "game", "kuthu", "night" };
    private static final String TALK_CHANNEL = "ride_talk";
    private static final String FRIEND_CHANNEL = "friend_alerts";
    private MediaPlayer chime; // kept, or it could be cleaned up mid-chime
    private PluginCall pendingLocationCall;

    /** `tone`: "voice" or "met" for those sounds; left out, a group alert with the phone's own sound. */
    @PluginMethod
    public void notifyAlert(PluginCall call) {
        Context ctx = getContext();
        if (call.getInt("id", ALERT_ID) == Watchdog.LOST_ID && !Watchdog.pageLost()) { call.resolve(); return; }
        String tone = call.getString("tone", ""), style = style(call);
        // Android fixes a channel's sound when it's created, so each sound has its own channel
        String channelId = ALERT_CHANNEL, name = "Group alerts", about = "When someone separates from or rejoins the group";
        Uri sound = Settings.System.DEFAULT_NOTIFICATION_URI;
        if (tone.equals("voice")) {
            channelId = "voice_messages_" + style; name = "Voice messages"; about = "When a friend talks while the app is closed";
            sound = toneUri(ctx, style + "_voice_message");
        } else if (tone.equals("met")) {
            channelId = "met_" + style; name = "You've met"; about = "When you meet the friend you're tracking";
            sound = toneUri(ctx, style + "_met");
        }
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(channelId) == null) {
            if (!tone.isEmpty()) { // drop the other styles' channel, so the phone's settings list it once
                String kind = tone.equals("voice") ? "voice_messages" : "met";
                nm.deleteNotificationChannel(kind); // 0.1.5
                for (String s : STYLES) if (!s.equals(style)) nm.deleteNotificationChannel(kind + "_" + s);
            }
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
        PendingIntent open = tone.equals("voice") ? talkIntent(ctx) // hear it and answer, also while locked
            : launch == null ? null : PendingIntent.getActivity(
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

    private static PendingIntent talkIntent(Context ctx) {
        return PendingIntent.getActivity(ctx, 3, new Intent(ctx, TalkActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** A silent notification that stays during a ride: talk to the group without unlocking. */
    @PluginMethod
    public void showTalk(PluginCall call) {
        Context ctx = getContext();
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm.getNotificationChannel(TALK_CHANNEL) == null) {
            // Default importance: some phones leave quieter ones off the lock screen
            NotificationChannel channel = new NotificationChannel(TALK_CHANNEL, "Talk button", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("Talk to your group from the lock screen during a ride");
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(channel);
        }
        PendingIntent talk = talkIntent(ctx);
        boolean reply = Boolean.TRUE.equals(call.getBoolean("reply", false)); // someone just talked: goes once tapped
        try {
            NotificationManagerCompat.from(ctx).notify(call.getInt("id", 7304), new NotificationCompat.Builder(ctx, TALK_CHANNEL)
                .setSmallIcon(ctx.getApplicationInfo().icon)
                .setContentTitle(call.getString("title", "Talk to your group"))
                .setContentText(call.getString("body", "Works while your phone is locked"))
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOngoing(!reply)
                .setAutoCancel(reply)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setShowWhen(false)
                .setContentIntent(talk)
                .addAction(0, "Talk", talk)
                .build());
        } catch (SecurityException e) {
            // notifications declined: talking still works in the app
        }
        call.resolve();
    }

    /** "Talk" was tapped; kept until the page listens. */
    void talkAsked(boolean locked) {
        JSObject o = new JSObject();
        o.put("locked", locked);
        notifyListeners("talk", o, true);
    }

    /** Out loud on a locked phone; `played` false if the phone is on silent, in a call and so on. */
    @PluginMethod
    public void playVoice(PluginCall call) {
        VoicePlayer.play(getContext(), call.getString("data", ""), played -> {
            JSObject ret = new JSObject();
            ret.put("played", played);
            call.resolve(ret);
        });
    }

    /** The page has covered the map. */
    @PluginMethod
    public void talkShown(PluginCall call) {
        getActivity().runOnUiThread(() -> { ((MainActivity) getActivity()).showPage(true); call.resolve(); });
    }

    @PluginMethod
    public void endTalk(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject ret = new JSObject();
            ret.put("locked", ((MainActivity) getActivity()).endTalk());
            call.resolve(ret);
        });
    }

    /** Asks for the PIN or fingerprint, to go from talking to the whole app. */
    @PluginMethod
    public void unlock(PluginCall call) {
        MainActivity app = (MainActivity) getActivity();
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) { unlocked(call, true); return; }
        app.runOnUiThread(() -> ((KeyguardManager) app.getSystemService(Context.KEYGUARD_SERVICE))
            .requestDismissKeyguard(app, new KeyguardManager.KeyguardDismissCallback() {
                @Override public void onDismissSucceeded() { app.endTalk(); unlocked(call, true); }
                @Override public void onDismissCancelled() { unlocked(call, false); }
                @Override public void onDismissError() { // not locked (any more)
                    unlocked(call, !app.endTalk());
                }
            }));
    }

    private static void unlocked(PluginCall call, boolean yes) {
        JSObject ret = new JSObject();
        ret.put("unlocked", yes);
        call.resolve(ret);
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
            call.getString("action", "I'm awake"), toneRes(style(call), "kelambu".equals(call.getString("tone")) ? "kelambu" : "wake_up"), call.getString("speech"));
        call.resolve();
    }

    /** The chosen tone set; an unknown name falls back to the default. */
    private static String style(PluginCall call) {
        String style = call.getString("style", STYLES[0]);
        return Arrays.asList(STYLES).contains(style) ? style : STYLES[0];
    }

    private int toneRes(String style, String name) {
        return getContext().getResources().getIdentifier(style + "_" + name, "raw", getContext().getPackageName());
    }

    /** Plays one tone at alarm volume, replacing any still playing. */
    private void playOnce(int tone) { playOnce(tone, null); }

    /** `speech` is said once the tone has finished. */
    private void playOnce(int tone, String speech) {
        if (chime != null) chime.release();
        chime = MediaPlayer.create(getContext(), tone, new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build(), AudioManager.AUDIO_SESSION_ID_GENERATE);
        Runnable say = () -> Speaker.say(getContext(), speech, () -> {}, () -> {});
        if (chime != null) {
            if (speech != null) chime.setOnCompletionListener(p -> say.run());
            chime.start();
        } else if (speech != null) { // tone unavailable: still say it, and the notification vibrates
            say.run();
        }
    }

    @PluginMethod
    public void previewTone(PluginCall call) {
        playOnce(toneRes(style(call), "friend_closer"));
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
        playOnce(toneRes(style(call), twice ? "friend_closer" : "friend_coming"), call.getString("speech"));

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

    /** A wake-up stop is set and being watched; see Watchdog. */
    @PluginMethod
    public void armWatchdog(PluginCall call) {
        Watchdog.arm(getContext());
        call.resolve();
    }

    @PluginMethod
    public void disarmWatchdog(PluginCall call) {
        Watchdog.disarm(getContext());
        call.resolve();
    }

    /** Looks without asking: what could keep the wake-up alarm from waking someone. */
    @PluginMethod
    public void alarmReadiness(PluginCall call) {
        Context ctx = getContext();
        AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        boolean notifications = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (notifications && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) { // the alarm's own channel can be switched off too
            NotificationChannel channel = nm.getNotificationChannel(ArrivalAlarm.CHANNEL);
            notifications = channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
        }
        JSObject ret = new JSObject();
        ret.put("alarmVolumePercent", Math.round(100f * am.getStreamVolume(AudioManager.STREAM_ALARM) / am.getStreamMaxVolume(AudioManager.STREAM_ALARM)));
        ret.put("fullScreenAllowed", Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || nm.canUseFullScreenIntent());
        ret.put("notificationsAllowed", notifications);
        ret.put("batteryUnrestricted", isIgnoringBatteryOptimizations());
        call.resolve(ret);
    }

    /** Android 14+ can withhold full-screen alarms; before that there is nothing to open. */
    @PluginMethod
    public void openFullScreenSetting(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            try {
                getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                    Uri.parse("package:" + getContext().getPackageName())));
            } catch (RuntimeException e) {
                call.reject("This phone has no full-screen alarm setting");
                return;
            }
        }
        call.resolve();
    }

    /** Can we see where this phone is? `permission`: allowed for this app; `on`: the phone's Location switch. */
    @PluginMethod
    public void locationState(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("permission", ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED);
        ret.put("on", isLocationOn());
        call.resolve(ret);
    }

    /** The copied text, so an invite can survive the install. Android only allows it with the app on screen. */
    @PluginMethod
    public void readClipboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject ret = new JSObject();
            ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            ClipData clip = cm == null ? null : cm.getPrimaryClip();
            CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).coerceToText(getContext());
            ret.put("text", text == null ? "" : text.toString());
            ret.put("focused", getActivity().hasWindowFocus()); // not yet: the empty answer means nothing
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void cancelNotification(PluginCall call) {
        int id = call.getInt("id", 0);
        if (id == Watchdog.LOST_ID) Watchdog.found(getContext());
        else NotificationManagerCompat.from(getContext()).cancel(id);
        call.resolve();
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
