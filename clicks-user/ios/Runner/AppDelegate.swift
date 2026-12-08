import Flutter
import UIKit
import GoogleMaps

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    // Google Maps – key read from Info.plist GOOGLE_MAPS_API_KEY
    if let mapsKey = Bundle.main.object(forInfoDictionaryKey: "GOOGLE_MAPS_API_KEY") as? String,
       !mapsKey.isEmpty,
       !mapsKey.hasPrefix("$(") {
      GMSServices.provideAPIKey(mapsKey)
    }

    // Register with APNs at launch. Waiting until Dart asks is too late:
    // a killed iPhone never receives the push that should wake the app.
    // This does not show the permission prompt.
    application.registerForRemoteNotifications()

    // A watch relay request can wake the app in the background, before
    // Flutter starts; the link must already be listening.
    WatchLink.shared.activate()

    // So can a Live Activity the server started (push-to-start): its update
    // token has to reach the server from here. Also hands over this phone's
    // start token.
    SOSLiveActivities.observe()

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    WatchLink.shared.attach(messenger: engineBridge.applicationRegistrar.messenger())
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "SanadCarBridge") {
      CarBridge.register(with: registrar)
    }
  }
}
