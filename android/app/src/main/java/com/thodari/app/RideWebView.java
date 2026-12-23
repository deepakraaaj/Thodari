package com.thodari.app;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.AttributeSet;

import com.getcapacitor.CapacitorWebView;

/**
 * Used in place of Capacitor's in bridge_layout_main.xml. Capacitor hands every native event to the
 * page with post(), which Android holds back while a view is in no window: after a swipe-away the
 * page would stop hearing about locations, voice and friends.
 */
public class RideWebView extends CapacitorWebView {
    public RideWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    @Override
    public boolean post(Runnable action) {
        return new Handler(Looper.getMainLooper()).post(action);
    }
}
