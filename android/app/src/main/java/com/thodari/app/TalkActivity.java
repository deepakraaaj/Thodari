package com.thodari.app;

import android.app.Activity;
import android.os.Bundle;

/**
 * The "Talk" notification opens this, not MainActivity: Android asks for the PIN first unless the
 * screen it opens is declared showWhenLocked, and the app itself must not be. Hands over at once.
 */
public class TalkActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        MainActivity.openTalk(this);
        finish();
    }
}
