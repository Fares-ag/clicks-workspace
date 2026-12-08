import Flutter
import Foundation
import UIKit
import WatchConnectivity

/// The iPhone end of the link with the watch (APPLE-WATCH.md, part 1).
///
/// 1. Hands the sign-in to the watch through application context.
/// 2. Relays the three allowed calls when the watch cannot reach the server.
/// 3. Activates WatchConnectivity at launch, so a relay request that wakes
///    the app in the background is answered before Flutter has started.
final class WatchLink: NSObject, WCSessionDelegate {
  static let shared = WatchLink()

  static let channelName = "sanad/watch"

  private let lock = NSLock()
  private var session = SessionKeychain.load()

  func activate() {
    guard WCSession.isSupported() else { return }
    let wc = WCSession.default
    wc.delegate = self
    wc.activate()
  }

  func attach(messenger: FlutterBinaryMessenger) {
    let channel = FlutterMethodChannel(name: Self.channelName, binaryMessenger: messenger)
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self else {
        result(nil)
        return
      }
      switch call.method {
      case "setSession":
        let args = call.arguments as? [String: Any] ?? [:]
        self.setSession(
          token: args["token"] as? String ?? "",
          baseURL: args["base_url"] as? String ?? "",
          language: args["language"] as? String ?? "en"
        )
        result(nil)
      case "clearSession":
        self.setSession(token: "", baseURL: "", language: self.currentSession().language)
        result(nil)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
  }

  func setSession(token: String, baseURL: String, language: String) {
    let next = WatchSession(
      token: token,
      baseURL: baseURL.hasSuffix("/") ? String(baseURL.dropLast()) : baseURL,
      language: language.isEmpty ? "en" : language
    )
    lock.lock()
    let changed = next != session
    session = next
    lock.unlock()
    if changed { SessionKeychain.save(next) }
    pushContext()
  }

  private func currentSession() -> WatchSession {
    lock.lock()
    defer { lock.unlock() }
    return session
  }

  private func contextPayload() -> [String: Any] {
    let s = currentSession()
    return [
      "token": s.token,
      "base_url": s.baseURL,
      "language": s.language,
      "updated_at": Int64(Date().timeIntervalSince1970 * 1000),
    ]
  }

  private func pushContext() {
    guard WCSession.isSupported() else { return }
    let wc = WCSession.default
    guard wc.activationState == .activated, wc.isPaired, wc.isWatchAppInstalled else { return }
    do {
      try wc.updateApplicationContext(contextPayload())
    } catch {
      NSLog("WatchLink context update failed: \(error.localizedDescription)")
    }
  }

  // MARK: - Relay (API.md 5.2)

  /// The only calls a watch may make through the phone.
  static func relayAllowed(method: String, path: String) -> Bool {
    switch (method.uppercased(), path) {
    case ("GET", "/api/watch/state"), ("POST", "/api/sos"):
      return true
    case ("POST", _):
      return path.range(of: "^/api/sos/[0-9a-fA-F]{24}/cancel$", options: .regularExpression) != nil
    default:
      return false
    }
  }

  private func relay(_ message: [String: Any], reply: @escaping ([String: Any]) -> Void) {
    let id = message["id"] as? String ?? ""
    let method = (message["method"] as? String ?? "GET").uppercased()
    let path = message["path"] as? String ?? ""

    func answer(_ status: Int, _ body: String = "") {
      reply(["id": id, "status": status, "body": body])
    }

    guard Self.relayAllowed(method: method, path: path) else { return answer(-2) }
    let s = currentSession()
    guard s.isSignedIn, let url = URL(string: s.baseURL + path) else { return answer(-1) }

    var request = URLRequest(url: url, timeoutInterval: 20)
    request.httpMethod = method
    request.setValue("Bearer \(s.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    request.setValue("apple_watch", forHTTPHeaderField: "X-Sanad-Client")
    if method == "POST" {
      let body = message["body"] as? [String: Any] ?? [:]
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try? JSONSerialization.data(withJSONObject: body)
    }

    var task = UIBackgroundTaskIdentifier.invalid
    task = UIApplication.shared.beginBackgroundTask(withName: "sanad.watch.relay") {
      UIApplication.shared.endBackgroundTask(task)
      task = .invalid
    }
    URLSession.shared.dataTask(with: request) { data, response, error in
      defer {
        if task != .invalid {
          UIApplication.shared.endBackgroundTask(task)
          task = .invalid
        }
      }
      guard error == nil, let http = response as? HTTPURLResponse else { return answer(0) }
      answer(http.statusCode, data.flatMap { String(data: $0, encoding: .utf8) } ?? "")
    }.resume()
  }

  // MARK: - WCSessionDelegate

  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    if activationState == .activated { pushContext() }
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    session.activate()
  }

  func sessionWatchStateDidChange(_ session: WCSession) {
    pushContext()
  }

  func session(
    _ session: WCSession,
    didReceiveMessage message: [String: Any],
    replyHandler: @escaping ([String: Any]) -> Void
  ) {
    if message["type"] as? String == "session" {
      replyHandler(contextPayload())
    } else {
      relay(message, reply: replyHandler)
    }
  }
}
