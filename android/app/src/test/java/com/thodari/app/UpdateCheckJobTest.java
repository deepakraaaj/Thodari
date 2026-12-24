package com.thodari.app;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class UpdateCheckJobTest {
    @Test
    public void isNewer() {
        assertTrue(UpdateCheckJob.isNewer("0.2.4", "0.2.3"));
        assertTrue(UpdateCheckJob.isNewer("0.10.0", "0.9.9"));
        assertTrue(UpdateCheckJob.isNewer("1.0", "0.9.9"));
        for (String v : new String[] { "0.2.3", "0.2.2", "0.2", "", "beta" }) assertFalse(v, UpdateCheckJob.isNewer(v, "0.2.3"));
    }
}
