# Building the Apple Watch app

You are building the Apple Watch version of an app that already exists for Wear OS. Read [SPEC.md](SPEC.md) first (what it does), [DESIGN.md](DESIGN.md) (exactly how each screen looks) and [API.md](API.md) (what it talks to). This page is only about what is different on Apple's side.

The goal is the same behaviour and the same look. Where this page and SPEC.md disagree, SPEC.md wins.

## What already exists

| Piece | State | Where |
|---|---|---|
| Server (create an SOS over HTTP, watch status) | Built and tested | branch `feat/watch-sos-server`, `clicks-api/` |
| Flutter side of the phone link | Built; it already calls the channel on iOS | `clicks-user/lib/core/services/watch_bridge.dart` |
| Android phone side | Built | `clicks-user/android/app/src/main/kotlin/com/roya/clicks_user/WatchBridge.kt`, `WatchRelayService.kt` |
| Wear OS watch app | Built; the reference to copy | `clicks-user/wear/` |
| iPhone native side of the link | **To build** | `clicks-user/ios/Runner/` |
| watchOS app | **To build** | new target in `clicks-user/ios/Runner.xcworkspace` |

The iPhone app is the Flutter app in `clicks-user/ios`. Bundle id `com.roya.clicksUser`, team `TVSQU4RKRZ`, minimum iOS 16.6.

## Part 1: the iPhone side (small)

Implement the method channel `sanad/watch` in `ios/Runner/AppDelegate.swift`. The Dart code calls it already; on iOS today the call finds nothing and is ignored.

```swift
// In application(_:didFinishLaunchingWithOptions:), after GeneratedPluginRegistrant.register
let controller = window?.rootViewController as! FlutterViewController
let channel = FlutterMethodChannel(name: "sanad/watch", binaryMessenger: controller.binaryMessenger)
channel.setMethodCallHandler { call, result in
  switch call.method {
  case "setSession":
    let args = call.arguments as? [String: Any] ?? [:]
    WatchLink.shared.setSession(
      token: args["token"] as? String ?? "",
      baseURL: args["base_url"] as? String ?? "",
      language: args["language"] as? String ?? "en")
    result(nil)
  case "clearSession":
    WatchLink.shared.setSession(token: "", baseURL: "", language: "en")
    result(nil)
  default:
    result(FlutterMethodNotImplemented)
  }
}
```

`WatchLink` (new file) owns a `WCSession` and does three things:

1. **Passes the sign-in to the watch** with `updateApplicationContext(["token": ..., "base_url": ..., "language": ..., "updated_at": ...])`. Application context is the right tool: it keeps only the newest value and delivers it when the watch next wakes. Also keep the three values in the phone's Keychain for the relay.
2. **Answers relay requests** in `session(_:didReceiveMessage:replyHandler:)`. The message is the JSON of API.md section 5.2. Check the method and path against the allow-list (three entries), send the request with `URLSession` and the stored token, and reply with `{ id, status, body }`. `sendMessage` from the watch wakes the iPhone app in the background, so this works with the app closed. Use a background task (`beginBackgroundTask`) round the network call.
3. **Activates the session** at launch (`WCSession.default.delegate = self; activate()`), only when `WCSession.isSupported()`.

**Open on phone:** there is no way for a watch to bring an iPhone app to the front. On Apple Watch the button instead shows "Continue on your iPhone" and uses Handoff (`NSUserActivity` with type `com.roya.clicksUser.request`, made current while a request is on screen), so the app's icon appears on the iPhone's app switcher. The phone app needs no change beyond declaring the activity type in `Info.plist` (`NSUserActivityTypes`); it already shows the live request whenever it resumes. Use the wording "Continue on your iPhone" for the notice screen on Apple Watch only.

## Part 2: the watch app

A watchOS app target (SwiftUI, watchOS 10 or later), in the same Xcode workspace, embedded in the iPhone app.

| Wear OS (reference) | Apple Watch |
|---|---|
| `data/SessionStore.kt` (Data Layer item) | `WCSession` `receivedApplicationContext` / `didReceiveApplicationContext`; store in the watch's Keychain |
| `data/Api.kt` direct route (`HttpURLConnection`) | `URLSession` with the default configuration. watchOS routes it through the iPhone, Wi-Fi or mobile data by itself. |
| `data/Api.kt` relay route (messages) | `WCSession.sendMessage(_:replyHandler:errorHandler:)` when `isReachable`; treat an error or 25 s without a reply as "not reached" |
| `data/Locator.kt` (fused location) | `CLLocationManager.requestLocation()` with `desiredAccuracy = kCLLocationAccuracyBest`; 12 s limit; then `location` (last known). `NSLocationWhenInUseUsageDescription` in the watch app's Info.plist. |
| `Locator.placeName` (Geocoder) | `CLGeocoder.reverseGeocodeLocation(_:preferredLocale:)`: `subLocality`, then `locality` |
| `WatchViewModel.kt` | An `@Observable` model with the same screen states and the same rules. Port it line by line: the names can stay the same. |
| `ui/Screens.kt`, `ui/Parts.kt` | SwiftUI views. Positions are in 192-point units from the top: multiply by `screenWidth / 192`. |
| Map (Google Maps lite, dark style) | `Map` from MapKit, non-interactive, `.mapStyle(.standard(elevation: .flat, pointsOfInterest: .excludingAll))`, dark appearance forced. Apple's dark map is close enough; do not try to recolour it. |
| `ui/Sonar.kt` (`SoundPool`) | `AVAudioPlayer` with `assets/sonar_ping.wav`, audio session category `.ambient` (so it obeys the silent setting). One play every 2.6 s. When silent mode is on or there is no sound route: `WKInterfaceDevice.current().play(.click)` per sweep instead. |
| Hold haptic | `WKInterfaceDevice.current().play(.success)` when the hold completes |
| Call | `openURL(URL(string: "tel:\(number)")!)`: watchOS places the call from the watch, or through the iPhone |
| Tile (`tile/SosTileService.kt`) | A WidgetKit widget for the Smart Stack and a complication: SOS disc when idle (tap opens the app), status and minutes when running. Share the last status with the widget through an App Group. |
| Language follows the phone app | Set the SwiftUI environment `locale` and `layoutDirection` from the session's `language`; load strings from the `en` / `ar` bundles explicitly rather than by the system language. |
| Debug sign-in by launch arguments | A debug-only launch argument for token and base URL, to run in the simulator against the demo server |

### Things that differ on purpose

- **`created_via`:** send `"apple_watch"`. Header `X-Sanad-Client: apple_watch`.
- **Hold gesture:** `LongPressGesture(minimumDuration: 1.4)` with `onPressingChanged` driving the ring. Keep the ring and the wording change; do not use a plain tap.
- **Open on phone:** Handoff, as described above.
- **Background:** the status is read while the app is on screen. With the app closed, the phone's push alerts (which the watch mirrors) tell the customer about each change. Do not use an extended runtime session to keep the app alive.
- **Fonts:** bundle Poppins (the four weights in `clicks-user/wear/app/src/main/res/font/`) in the watch target. Arabic uses the system face.

### Wording

`assets/strings-en.xml` and `assets/strings-ar.xml` hold every line. Convert them to a String Catalog; keep the keys. `%1$s` becomes `%@`. Use Arabic digits in Arabic (`Locale(identifier: "ar@numbers=arab")` for number formatting).

### App Store notes

- The watch app is delivered inside the iPhone app; one review covers both.
- Location on the watch needs its own purpose text. Suggested: "Sanad uses your location to send help to where you are." Arabic: "يستخدم سند موقعك لإرسال المساعدة إلى مكانك."
- Review will press SOS. Give the review team a test account whose requests go to a test market, or tell them in the review notes that a request pages a real dispatcher and must be cancelled at once. This is an open decision for the owner; ask before submitting.

## How to check your work

1. Run `node scripts/watch-demo-server.js` in `clicks-api` (API.md, section 6).
2. Start the watch app in the simulator with the demo token and `http://localhost:5055`.
3. Walk the thirteen checks in SPEC.md, section 8, moving the request along with the `__demo/step/...` addresses.
4. Put each of your screens beside its picture in `design/screens-en/` and `design/screens-ar/`, and check its measurements against DESIGN.md. They should be hard to tell apart.

## Order of work

1. iPhone: `WatchLink` and the channel. Check the watch receives the sign-in.
2. Watch: the model and the direct route against the demo server, with plain screens.
3. Watch: the hold button, locating, confirm, send. One request end to end.
4. Watch: the following screens and the ending.
5. Watch: the problem screens.
6. Watch: the relay route.
7. Watch: the sonar ping, haptics, Arabic.
8. Watch: the look, matched screen by screen to DESIGN.md.
9. Widget.
