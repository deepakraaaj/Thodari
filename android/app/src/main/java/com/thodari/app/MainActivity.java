package com.thodari.app;

import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.PluginHandle;

import java.util.HashSet;
import java.util.Set;

public class MainActivity extends BridgeActivity {
    /** System bar sizes in CSS pixels, read by the web app (RidePermissions.getSystemInsets). */
    static volatile float insetTop = 0f;
    static volatile float insetBottom = 0f;

    /** The latest app screen; after a swipe-away mid-ride, the one whose page is still running. */
    private static MainActivity latest;
    private Bridge keptBridge;
    private static final String EXTRA_TALK = "thodari_talk";
    private boolean talking; // over the lock screen, only to talk
    private final Set<ServiceConnection> connections = new HashSet<>();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // This page takes the ride over: never two of them sharing at once
        if (latest != null) latest.stopKeptPage();
        latest = this;
        registerPlugin(RidePermissionsPlugin.class);
        registerPlugin(LiveSocketPlugin.class);
        registerPlugin(UpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        ArrivalAlarm.attach(this);
        UpdateCheckJob.schedule(this);
        drawEdgeToEdge();
        showOverLockIfRinging(getIntent());
        talkIfAsked(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        showOverLockIfRinging(intent);
        talkIfAsked(intent);
    }

    /** From the "Talk" notification: shows the app, over the lock screen if the phone is locked. */
    static void openTalk(Context from) {
        if (latest != null && !latest.isDestroyed() && locked(from)) {
            latest.showPage(false);
            ArrivalAlarm.applyLockScreenFlags(latest, true);
        }
        from.startActivity(new Intent(from, MainActivity.class).putExtra(EXTRA_TALK, true)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
    }

    /** Before Android 8.1 the app can't show over the lock, so there it's opened after unlocking. */
    private static boolean locked(Context ctx) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1
            && ((KeyguardManager) ctx.getSystemService(Context.KEYGUARD_SERVICE)).isKeyguardLocked();
    }

    private void talkIfAsked(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(EXTRA_TALK, false)) return;
        intent.removeExtra(EXTRA_TALK);
        talking = locked(this);
        if (talking) {
            showPage(false);
            ArrivalAlarm.applyLockScreenFlags(this, true);
        }
        PluginHandle handle = bridge.getPlugin("RidePermissions");
        if (handle != null) ((RidePermissionsPlugin) handle.getInstance()).talkAsked(talking);
    }

    /** Hidden until the page has covered the map: it still shows what was open before the phone was locked. */
    void showPage(boolean show) {
        if (bridge != null) bridge.getWebView().setAlpha(show ? 1f : 0f);
    }

    /** Behind the lock again. Returns whether the phone is locked (so the app is no longer in sight). */
    boolean endTalk() {
        talking = false;
        if (!ArrivalAlarm.isRinging()) ArrivalAlarm.applyLockScreenFlags(this, false);
        boolean locked = locked(this);
        if (!locked) showPage(true);
        return locked;
    }

    @Override
    public void onStop() {
        super.onStop();
        showPage(true);
        if (talking) endTalk(); // screen off or left: next time the lock screen comes first
    }

    /**
     * Swiped away during a ride or wake-up trip: the page runs it (sharing, alerts, voice), so keep
     * the page going without a screen. The tracking service's notification keeps the process alive.
     */
    @Override
    public void onDestroy() {
        if (latest == this && isTracking(this)) {
            keptBridge = bridge;
            bridge = null; // so super leaves it alone
        }
        super.onDestroy();
        if (keptBridge == null) {
            if (latest == this) latest = null;
            unbindAll();
        }
    }

    @Override
    public void onDetachedFromWindow() {
        if (bridge != null) super.onDetachedFromWindow(); // it destroys the page
    }

    private void stopKeptPage() {
        if (keptBridge == null) return;
        keptBridge.onDestroy();
        keptBridge.onDetachedFromWindow();
        keptBridge = null;
        unbindAll();
    }

    @SuppressWarnings("deprecation") // still returns the app's own services
    static boolean isTracking(Context ctx) {
        ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
        for (ActivityManager.RunningServiceInfo s : am.getRunningServices(Integer.MAX_VALUE)) {
            if (s.foreground && s.service.getPackageName().equals(ctx.getPackageName())) return true;
        }
        return false;
    }

    // Services bound by a screen are unbound with it, and the tracking service stops when unbound.
    // Bind through the app instead, and unbind when the page really ends.
    @Override
    public boolean bindService(Intent service, ServiceConnection conn, int flags) {
        connections.add(conn);
        return getApplicationContext().bindService(service, conn, flags);
    }

    @Override
    public void unbindService(ServiceConnection conn) {
        if (connections.remove(conn)) getApplicationContext().unbindService(conn);
        else super.unbindService(conn);
    }

    private void unbindAll() {
        for (ServiceConnection conn : connections) getApplicationContext().unbindService(conn);
        connections.clear();
    }

    /**
     * The app paints behind a transparent status bar and navigation bar (dark icons on our
     * light screens) instead of a black strip. The web layout pads itself with the bar sizes;
     * the keyboard still pushes content up, as it did before.
     */
    private void drawEdgeToEdge() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(true);
        bars.setAppearanceLightNavigationBars(true);

        View webView = getBridge().getWebView();
        View host = (View) webView.getParent();
        float density = getResources().getDisplayMetrics().density;
        ViewCompat.setOnApplyWindowInsetsListener(host, (v, insets) -> {
            Insets sys = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            insetTop = sys.top / density;
            insetBottom = sys.bottom / density;
            v.setPadding(0, 0, 0, ime.bottom); // keyboard open: shrink the page above it
            return insets;
        });
    }

    private void showOverLockIfRinging(Intent intent) {
        if (intent != null && intent.getBooleanExtra(ArrivalAlarm.EXTRA_ALARM, false) && ArrivalAlarm.isRinging()) {
            ArrivalAlarm.applyLockScreenFlags(this, true);
        }
    }
}
