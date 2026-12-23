package com.thodari.app;

import android.os.Handler;
import android.os.Looper;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

/**
 * The ride's live connection. Native because Android freezes the web page (its own WebSocket and
 * timers) a minute after the app leaves the screen; events sent from here still get through.
 * "tick" stands in for the frozen timers for as long as the ride wants a connection.
 */
@CapacitorPlugin(name = "LiveSocket")
public class LiveSocketPlugin extends Plugin {
    private static final long TICK_MS = 10_000;

    private final OkHttpClient client = new OkHttpClient();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            notifyListeners("tick", new JSObject());
            handler.postDelayed(this, TICK_MS);
        }
    };
    private WebSocket socket;

    /** Events carry the caller's `id`, so late ones from a replaced connection can be ignored. */
    @PluginMethod
    public void open(PluginCall call) {
        String url = call.getString("url");
        int id = call.getInt("id", 0);
        if (url == null) { call.reject("Missing url"); return; }
        handler.post(() -> {
            if (socket != null) socket.cancel();
            socket = client.newWebSocket(new Request.Builder().url(url).build(), new WebSocketListener() {
                @Override public void onOpen(WebSocket ws, Response response) { emit("open", id, null); }
                @Override public void onMessage(WebSocket ws, String text) { emit("message", id, text); }
                @Override public void onClosing(WebSocket ws, int code, String reason) { ws.close(1000, null); emit("close", id, null); }
                @Override public void onFailure(WebSocket ws, Throwable t, Response response) { emit("close", id, null); }
            });
            handler.removeCallbacks(tick);
            handler.postDelayed(tick, TICK_MS);
            call.resolve();
        });
    }

    @PluginMethod
    public void send(PluginCall call) {
        String text = call.getString("text", "");
        handler.post(() -> {
            if (socket != null) socket.send(text);
            call.resolve();
        });
    }

    /** Drops the connection. `done`: the ride is over, so stop ticking too. */
    @PluginMethod
    public void close(PluginCall call) {
        boolean done = Boolean.TRUE.equals(call.getBoolean("done", false));
        handler.post(() -> {
            if (socket != null) socket.close(1000, null);
            socket = null;
            if (done) handler.removeCallbacks(tick);
            call.resolve();
        });
    }

    @Override
    protected void handleOnDestroy() {
        handler.removeCallbacks(tick);
        if (socket != null) socket.cancel();
    }

    private void emit(String event, int id, String data) {
        JSObject o = new JSObject();
        o.put("id", id);
        if (data != null) o.put("data", data);
        notifyListeners(event, o);
    }
}
