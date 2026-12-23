package com.thodari.app;

import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;

import java.util.HashSet;
import java.util.Set;

public class MainActivity extends BridgeActivity {
    /** System bar sizes in CSS pixels, read by the web app (RidePermissions.getSystemInsets). */
    static volatile float insetTop = 0f;
    static volatile float insetBottom = 0f;

    /** The latest app screen; after a swipe-away mid-ride, the one whose page is still running. */
    private static MainActivity latest;
    private Bridge keptBridge;
    private final Set<ServiceConnection> connections = new HashSet<>();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // This page takes the ride over: never two of them sharing at once
        if (latest != null) latest.stopKeptPage();
        latest = this;
        registerPlugin(RidePermissionsPlugin.class);
        registerPlugin(LiveSocketPlugin.class);
        super.onCreate(savedInstanceState);
        ArrivalAlarm.attach(this);
        drawEdgeToEdge();
        showOverLockIfRinging(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        showOverLockIfRinging(intent);
    }

    /**
     * Swiped away during a ride or wake-up trip: the page runs it (sharing, alerts, voice), so keep
     * the page going without a screen. The tracking service's notification keeps the process alive.
     */
    @Override
    public void onDestroy() {
        if (latest == this && isTracking()) {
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
    private boolean isTracking() {
        ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
        for (ActivityManager.RunningServiceInfo s : am.getRunningServices(Integer.MAX_VALUE)) {
            if (s.foreground && s.service.getPackageName().equals(getPackageName())) return true;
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
