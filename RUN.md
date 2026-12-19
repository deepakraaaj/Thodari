# GroupTrace Mobile App Build & Run Guide

## Prerequisites

Before building the mobile app, ensure you have:

1. **Android SDK** installed (via Android Studio)
2. **ADB (Android Debug Bridge)** available at: `/home/deepakrajb/Android/Sdk/platform-tools/adb`
3. **Java 17** installed: `/usr/lib/jvm/java-17-openjdk-amd64`
4. **Node.js & npm** for building web assets
5. **Android device** with USB Debugging enabled

## Setup (One-time only)

### 1. Enable USB Debugging on Device

On your Android phone:
- Go to **Settings** → **About Phone** → tap **Build Number** 7 times
- Go to **Settings** → **Developer Options** → enable **USB Debugging**
- Go to **Settings** → **Location** → enable **Location Services** (set to High Accuracy)

### 2. Add Android & iOS Native Platforms

```bash
cd /home/deepakrajb/Desktop/Learning\ Projects/GroupTrace

# Add Android native project
npx cap add android

# Add iOS native project  
npx cap add ios
```

This is done once and creates the `android/` and `ios/` folders.

## Building & Running

### Full Build & Deploy (Recommended)

Use this command to build everything and deploy to device:

```bash
#!/bin/bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64

cd /home/deepakrajb/Desktop/Learning\ Projects/GroupTrace

# 1. Build web assets
npm run build

# 2. Sync web assets to native projects
npx cap sync

# 3. Build APK for Android
cd android && ./gradlew clean assembleDebug && cd ..

# 4. Install on connected device
sudo /home/deepakrajb/Android/Sdk/platform-tools/adb install -r \
  /home/deepakrajb/Desktop/Learning\ Projects/GroupTrace/android/app/build/outputs/apk/debug/app-debug.apk
```

### Step-by-Step Commands

**Step 1: Build web assets**
```bash
cd /home/deepakrajb/Desktop/Learning\ Projects/GroupTrace
npm run build
```

**Step 2: Sync to native projects**
```bash
npx cap sync
```

**Step 3: Build APK**
```bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
cd /home/deepakrajb/Desktop/Learning\ Projects/GroupTrace/android
./gradlew clean assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

**Step 4: Connect device via USB & Install**
```bash
# Verify device is connected
sudo /home/deepakrajb/Android/Sdk/platform-tools/adb devices

# Install APK
sudo /home/deepakrajb/Android/Sdk/platform-tools/adb install -r \
  /home/deepakrajb/Desktop/Learning\ Projects/GroupTrace/android/app/build/outputs/apk/debug/app-debug.apk
```

## Troubleshooting

### Issue: "adb: insufficient permissions for device"

**Solution:**
```bash
sudo /home/deepakrajb/Android/Sdk/platform-tools/adb kill-server
sudo /home/deepakrajb/Android/Sdk/platform-tools/adb devices
```

On your phone, accept the "Allow USB Debugging?" prompt when it appears.

### Issue: "Location services are not enabled"

**Solution:**
- On Android phone: **Settings** → **Location** → turn **ON**
- Set location mode to "High Accuracy"
- Restart the app

### Issue: Black screen when app opens

**Solution:**
1. Enable Location Services on device (see above)
2. Check logcat for errors:
   ```bash
   sudo /home/deepakrajb/Android/Sdk/platform-tools/adb logcat -s "Capacitor" | grep -iE "error|exception"
   ```
3. If you see map initialization errors, the MapView component has detailed logging. Check the console output.

### Issue: Gradle build fails

**Ensure Java 17 is used:**
```bash
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
echo $JAVA_HOME  # Verify it's set
```

**Clear gradle cache if stuck:**
```bash
rm -rf ~/.gradle/caches && rm -rf ~/.gradle/wrapper
```

## Viewing App Logs

While app is running, view realtime logs:

```bash
# All Capacitor & Chromium logs
sudo /home/deepakrajb/Android/Sdk/platform-tools/adb logcat -s "Capacitor" "chromium"

# Only errors
sudo /home/deepakrajb/Android/Sdk/platform-tools/adb logcat -s "Capacitor" "chromium" | grep -iE "error|exception"

# JavaScript errors
sudo /home/deepakrajb/Android/Sdk/platform-tools/adb logcat | grep "JavaScript Error"
```

## File Locations

- **Web build output:** `dist/`
- **Android native project:** `android/`
- **iOS native project:** `ios/`
- **APK output:** `android/app/build/outputs/apk/debug/app-debug.apk`
- **Gradle wrapper config:** `android/gradle/wrapper/gradle-wrapper.properties`
- **Capacitor config:** `capacitor.config.ts`

## Key Configuration Files

### vite.config.ts
- Build configuration for web assets
- Must have `base: './'` for native WebView asset loading

### capacitor.config.ts
- Capacitor native configuration
- Defines which Capacitor plugins are used (Geolocation, Haptics, etc.)
- Sets webDir to `dist/`

### AndroidManifest.xml
- Android permissions: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `INTERNET`
- Location permissions are required for geolocation to work

### Info.plist (iOS)
- Location permission strings:
  - `NSLocationWhenInUseUsageDescription`
  - `NSLocationAlwaysAndWhenInUseUsageDescription`

## Development Workflow

1. **Make code changes** to React components
2. **Run `npm run build`** to rebuild web assets
3. **Run `npx cap sync`** to copy updated assets to native projects
4. **Run `./gradlew assembleDebug`** to rebuild APK
5. **Install on device** with `adb install -r`
6. **Test on device**

## Tips

- **First build takes longer** (downloading gradle, dependencies, etc.)
- **Subsequent builds are faster** (gradle daemon, cached dependencies)
- **Keep device connected** while developing
- **Check browser console** on web version first before testing on mobile
- **Location accuracy on web** will show ~240km until GPS lock achieved; on real GPS it's <100m

## Next Steps

After getting the APK working:
- Test on multiple devices
- Configure signing keys for Play Store release
- Set up CI/CD for automated builds
- Optimize bundle size if needed
