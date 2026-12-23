package com.thodari.app;

import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /** System bar sizes in CSS pixels, read by the web app (RidePermissions.getSystemInsets). */
    static volatile float insetTop = 0f;
    static volatile float insetBottom = 0f;

    @Override
    public void onCreate(Bundle savedInstanceState) {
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
