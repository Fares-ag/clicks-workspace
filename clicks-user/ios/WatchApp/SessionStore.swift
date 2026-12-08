import Foundation
import WatchConnectivity

/// The sign-in handed over by the phone app (API.md 5.1), kept in the
/// watch's Keychain so the watch works with the phone left behind. Also the
/// pipe for the relay route (API.md 5.2).
final class SessionStore: NSObject, WCSessionDelegate {
  static let shared = SessionStore()

  /// Called on the main queue whenever the stored sign-in changes.
  var onChange: ((WatchSession) -> Void)?

  private let lock = NSLock()
  private var stored: WatchSession

  override init() {
    stored = Self.debugSession() ?? SessionKeychain.load()
    super.init()
  }

  var session: WatchSession {
    lock.lock()
    defer { lock.unlock() }
    return stored
  }

  var phoneReachable: Bool {
    WCSession.isSupported() && WCSession.default.activationState == .activated && WCSession.default.isReachable
  }

  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  /// A renewed token from `POST /api/customers/token/refresh`.
  func storeRenewedToken(_ token: String) {
    var next = session
    next.token = token
    update(next)
  }

  /// Asks the phone for its sign-in now (Try again on "Sign in on your phone").
  func askPhone() async {
    guard phoneReachable else { return }
    if let reply = await send(["type": "session"], timeout: 10) {
      apply(reply)
    }
  }

  /// Sends one message to the phone app and waits for its answer. Nil when
  /// the phone is not reachable, answers with an error, or takes longer
  /// than [timeout].
  func send(_ message: [String: Any], timeout: TimeInterval = 25) async -> [String: Any]? {
    guard phoneReachable else { return nil }
    return await withCheckedContinuation { continuation in
      let once = Once()
      DispatchQueue.global().asyncAfter(deadline: .now() + timeout) {
        if once.claim() { continuation.resume(returning: nil) }
      }
      WCSession.default.sendMessage(message, replyHandler: { reply in
        if once.claim() { continuation.resume(returning: reply) }
      }, errorHandler: { _ in
        if once.claim() { continuation.resume(returning: nil) }
      })
    }
  }

  private func apply(_ context: [String: Any]) {
    guard Self.debugSession() == nil else { return }
    guard context["token"] != nil || context["language"] != nil else { return }
    update(WatchSession(
      token: context["token"] as? String ?? "",
      baseURL: context["base_url"] as? String ?? "",
      language: context["language"] as? String ?? ""
    ))
  }

  private func update(_ next: WatchSession) {
    lock.lock()
    let changed = next != stored
    stored = next
    lock.unlock()
    guard changed else { return }
    SessionKeychain.save(next)
    DispatchQueue.main.async { self.onChange?(next) }
  }

  /// Debug builds only: `-sanadToken <t> -sanadBaseURL http://localhost:5055
  /// [-sanadLanguage ar]` as launch arguments, to run against the demo server.
  private static func debugSession() -> WatchSession? {
    #if DEBUG
    let args = UserDefaults.standard
    guard let token = args.string(forKey: "sanadToken"), !token.isEmpty,
          let base = args.string(forKey: "sanadBaseURL"), !base.isEmpty
    else {
      return nil
    }
    return WatchSession(token: token, baseURL: base, language: args.string(forKey: "sanadLanguage") ?? "")
    #else
    return nil
    #endif
  }

  // MARK: - WCSessionDelegate

  func session(
    _ session: WCSession,
    activationDidCompleteWith activationState: WCSessionActivationState,
    error: Error?
  ) {
    guard activationState == .activated else { return }
    let context = session.receivedApplicationContext
    if !context.isEmpty { apply(context) }
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    apply(applicationContext)
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    if session.isReachable, !self.session.isSignedIn {
      Task { await askPhone() }
    }
  }
}

/// Resumes a continuation exactly once across racing callbacks.
private final class Once: @unchecked Sendable {
  private let lock = NSLock()
  private var done = false

  func claim() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    if done { return false }
    done = true
    return true
  }
}
