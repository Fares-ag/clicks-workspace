import Flutter
import Foundation
import UIKit

/// The app's end of the car features (channel `sanad/car`).
///
/// 1. Dart hands over the sign-in, cars, API address, language and support
///    phone; they go to the App Group and the shared Keychain, where Siri,
///    the car widget and the control read them.
/// 2. Dart reports the in-app SOS stage; the Live Activity follows it.
/// 3. `sanad://sos` (lock-screen widget) and the control open the SOS screen.
final class CarBridge: NSObject, FlutterPlugin, FlutterSceneLifeCycleDelegate {
  static let shared = CarBridge()
  static let channelName = "sanad/car"

  private var channel: FlutterMethodChannel?
  private var pendingSource: String?

  static func register(with registrar: FlutterPluginRegistrar) {
    let channel = FlutterMethodChannel(name: channelName, binaryMessenger: registrar.messenger())
    shared.channel = channel
    registrar.addMethodCallDelegate(shared, channel: channel)
    registrar.addSceneDelegate(shared)
    SOSLiveActivities.resume()
  }

  func handle(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    let args = call.arguments as? [String: Any] ?? [:]
    switch call.method {
    case "setState":
      setState(args)
      result(nil)
    case "clear":
      // Taken before the Keychain forgets it: the server is told to forget
      // this phone's activities and start token with it.
      let session = SanadAPI.currentSession()
      SharedKeychain.saveToken(nil)
      SharedStore.clearAccount()
      SOSLiveActivities.signOut(session)
      SOSEngine.reloadWidgets()
      result(nil)
    case "activity":
      activity(args)
      result(nil)
    case "takePendingLink":
      result(takePending())
    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private func setState(_ args: [String: Any]) {
    let token = args["token"] as? String ?? ""
    SharedKeychain.saveToken(token.isEmpty ? nil : token)
    SharedStore.signedIn = !token.isEmpty
    SharedStore.tokenExpired = false
    if let base = args["base_url"] as? String, !base.isEmpty { SharedStore.baseURL = base }
    if let language = args["language"] as? String, !language.isEmpty { SharedStore.language = language }
    if let phone = args["support_phone"] as? String, !phone.isEmpty { SharedStore.supportPhone = phone }
    if let list = args["cars"] as? [[String: Any]] {
      SharedStore.cars = list.compactMap { map in
        guard let id = map["id"] as? String, !id.isEmpty else { return nil }
        return CarInfo(
          id: id,
          name: map["name"] as? String ?? "",
          plate: map["plate"] as? String ?? "",
          isDefault: map["default"] as? Bool ?? false
        )
      }
    }
    SOSEngine.reloadWidgets()
    // The start token may have arrived before sign-in, or belong to another account.
    if !token.isEmpty {
      Task { await SOSLiveActivities.registerStartToken() }
    }
  }

  /// `{stage, first_name?, eta_epoch?, sos_id?, job_id?, plate?, no_gps?}`;
  /// stage "none" means nothing is open.
  private func activity(_ args: [String: Any]) {
    let raw = args["stage"] as? String ?? "none"
    guard let stage = SOSStage(rawValue: raw) else {
      SOSEngine.record(nil)
      return
    }
    let snap = StatusSnapshot(
      stage: stage,
      firstName: (args["first_name"] as? String).flatMap { $0.isEmpty ? nil : $0 },
      etaEpoch: (args["eta_epoch"] as? NSNumber)?.doubleValue,
      sosId: args["sos_id"] as? String,
      jobId: args["job_id"] as? String,
      noGps: args["no_gps"] as? Bool ?? false
    )
    SOSEngine.record(snap)
    let plate = args["plate"] as? String ?? SharedStore.defaultCar?.plate ?? ""
    SOSLiveActivities.show(snap, plate: plate)
  }

  // MARK: Opening the SOS screen

  /// The source of a waiting request to open the SOS screen, once.
  private func takePending() -> String? {
    if let source = pendingSource {
      pendingSource = nil
      SharedStore.pendingOpenSOS = nil
      return source
    }
    if let at = SharedStore.pendingOpenSOS {
      SharedStore.pendingOpenSOS = nil
      if -at.timeIntervalSinceNow < 120 { return "control" }
    }
    return nil
  }

  private func open(source: String) {
    pendingSource = source
    channel?.invokeMethod("openSos", arguments: ["source": source])
  }

  private func handle(urls: Set<UIOpenURLContext>) -> Bool {
    for context in urls {
      let url = context.url
      guard url.scheme == "sanad", url.host == "sos" else { continue }
      let source = URLComponents(url: url, resolvingAgainstBaseURL: false)?
        .queryItems?.first { $0.name == "source" }?.value ?? "lock_widget"
      open(source: source)
      return true
    }
    return false
  }

  func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions?) -> Bool {
    guard let urls = connectionOptions?.urlContexts, !urls.isEmpty else { return false }
    return handle(urls: urls)
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) -> Bool {
    handle(urls: URLContexts)
  }

  func sceneDidBecomeActive(_ scene: UIScene) {
    if let at = SharedStore.pendingOpenSOS, -at.timeIntervalSinceNow < 120, pendingSource == nil {
      open(source: "control")
    }
  }
}
