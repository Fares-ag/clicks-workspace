# Sanad RSA for Wear OS

The customer's watch app: ask for help (SOS) with the watch's own location, then follow the request. What it does, and why, is in `docs/specs/watch-sos/SPEC.md` (branch `feat/watch-sos-server`). This page is how to build and run it.

It is a plain Android project (Kotlin, Compose), kept apart from the Flutter app's own Android build in `../android` so neither can break the other.

## Two rules that must not change

1. **Same application id as the phone app** (`com.roya.clicks_user`) **and the same signing key.** The watch and the phone can only talk when both match.
2. **Version codes count up from 1,000,001.** Google Play wants a number no other upload of this app has used, phone or watch.

## Build

```
cd clicks-user/wear
./gradlew :app:assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:testDebugUnitTest
./gradlew :app:bundleRelease          # needs ../android/key.properties (the upload key)
```

`local.properties` (not in git) needs `sdk.dir`. The Maps key is read from `../android/local.properties` (`GOOGLE_MAPS_API_KEY`) or the environment; without one the confirm screen keeps its drawn map.

## Run it with no phone

1. Start the demo server: `node scripts/watch-demo-server.js` in `clicks-api` (branch `feat/watch-sos-server`). It prints a token.
2. Start a Wear OS emulator, install the debug build, allow location, and give it a place:
   ```
   adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk
   adb -s emulator-5554 shell pm grant com.roya.clicks_user android.permission.ACCESS_FINE_LOCATION
   adb -s emulator-5554 emu geo fix 51.4950 25.2843
   ```
3. Open it signed in (debug builds only):
   ```
   adb -s emulator-5554 shell am start -n com.roya.clicks_user/com.roya.clicks_user.watch.MainActivity \
     --es debug_token TOKEN --es debug_base_url http://10.0.2.2:5055 --es debug_language en
   ```
4. Move the request along: `curl http://localhost:5055/__demo/step/assigned`, then `en_route`, `arrived`, `in_progress`, `completed`.

Always name the emulator (`-s emulator-5554`): a real phone is often plugged in to the same computer.

## Where things are

| | |
|---|---|
| `data/Api.kt` | The two routes to the server: direct, then through the phone |
| `data/SessionStore.kt` | The sign-in the phone hands over |
| `data/Locator.kt` | The watch's location and the place name |
| `WatchViewModel.kt` | The behaviour: which screen, and when |
| `ui/Screens.kt`, `ui/Parts.kt` | The screens and their parts |
| `ui/Sonar.kt`, `res/raw/sonar_ping.wav` | The ping while finding a technician (`tools/make_sonar_ping.py` makes the sound) |
| `tile/SosTileService.kt` | The tile |

The phone's half is in the Flutter app: `lib/core/services/watch_bridge.dart`, `android/app/src/main/kotlin/com/roya/clicks_user/WatchBridge.kt` and `WatchRelayService.kt`.

## Google Play

The watch build goes on the **same** listing as the phone app: Play Console → Sanad RSA → add the Wear OS form factor, then upload the watch bundle to a Wear OS track. It is not a second app.
