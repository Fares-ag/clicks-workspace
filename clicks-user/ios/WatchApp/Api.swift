import Foundation

// MARK: - The status answer (API.md 1)

struct Technician: Equatable {
  var name: String
  var firstName: String
  var phone: String?
}

struct Vehicle: Equatable, Identifiable {
  var id: String
  var name: String
  var plate: String
}

struct WatchState: Equatable {
  static let knownStates: Set<String> = [
    "idle", "finding", "fee_due", "assigned", "en_route", "arrived", "in_progress", "on_hold", "payment_due",
  ]

  var state: String
  var sosId: String?
  var jobId: String?
  var technician: Technician?
  var etaMinutes: Int?
  var feeAmount: Double?
  var feeCurrency: String?
  var canCancel: Bool
  var canRequest: Bool
  var supportPhone: String?
  var vehicles: [Vehicle]
  var lastFinishedJobId: String?
  var lastFinishedOutcome: String?

  /// Job words that mean the request is over, should the server pass one
  /// through instead of `idle`.
  static let finishedStates: Set<String> = [
    "completed", "complete", "done", "finished", "closed", "paid", "rated",
    "cancelled", "canceled", "rejected", "expired", "failed",
  ]

  /// The screen word: `payment_due` and finished jobs are idle; anything
  /// else unknown is in progress.
  var screenState: String {
    let word = state.lowercased()
    if word == "payment_due" || Self.finishedStates.contains(word) { return "idle" }
    return Self.knownStates.contains(word) ? word : "in_progress"
  }

  var isRunning: Bool { screenState != "idle" }

  /// The request just finished and the server said so in `state` rather
  /// than `last_finished`.
  var finishedInState: Bool { Self.finishedStates.contains(state.lowercased()) }

  var finishedCancelled: Bool {
    let outcome = (lastFinishedOutcome ?? (finishedInState ? state : "")).lowercased()
    return ["cancelled", "canceled", "rejected", "expired", "failed"].contains(outcome)
  }

  static func parse(_ data: Data) -> WatchState? {
    guard let map = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let state = map["state"] as? String
    else {
      return nil
    }
    func str(_ any: Any?) -> String? {
      guard let s = any as? String, !s.isEmpty else { return nil }
      return s
    }
    var tech: Technician?
    if let t = map["technician"] as? [String: Any] {
      let name = str(t["name"]) ?? ""
      tech = Technician(
        name: name,
        firstName: str(t["first_name"]) ?? name.split(separator: " ").first.map(String.init) ?? "",
        phone: str(t["phone"])
      )
    }
    let fee = map["fee"] as? [String: Any]
    let last = map["last_finished"] as? [String: Any]
    let vehicles = (map["vehicles"] as? [[String: Any]] ?? []).compactMap { v -> Vehicle? in
      guard let id = str(v["id"]) else { return nil }
      return Vehicle(id: id, name: str(v["name"]) ?? "", plate: str(v["plate"]) ?? "")
    }
    return WatchState(
      state: state,
      sosId: str(map["sos_id"]),
      jobId: str(map["job_id"]),
      technician: tech,
      etaMinutes: (map["eta_minutes"] as? NSNumber)?.intValue,
      feeAmount: (fee?["amount"] as? NSNumber)?.doubleValue,
      feeCurrency: str(fee?["currency"]),
      canCancel: map["can_cancel"] as? Bool ?? false,
      canRequest: map["can_request"] as? Bool ?? false,
      supportPhone: str(map["support_phone"]),
      vehicles: vehicles,
      lastFinishedJobId: str(last?["job_id"]),
      lastFinishedOutcome: str(last?["outcome"])
    )
  }
}

/// The refusal code in `{ ok: false, code, message }`.
func refusalCode(_ data: Data) -> String {
  let map = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  return map?["code"] as? String ?? ""
}

// MARK: - The two routes (SPEC.md 2)

enum ApiResult {
  /// The server answered (on either route), with any status.
  case answered(Int, Data)
  /// Neither route reached the server.
  case unreachable
  /// No usable sign-in on the watch or on the phone.
  case signedOut
}

final class Api {
  private let store: SessionStore
  private let urlSession: URLSession

  init(store: SessionStore = .shared) {
    self.store = store
    let config = URLSessionConfiguration.default
    config.timeoutIntervalForRequest = 15
    config.timeoutIntervalForResource = 20
    config.waitsForConnectivity = false
    urlSession = URLSession(configuration: config)
  }

  /// Direct first; through the phone only when the direct call did not reach
  /// the server or the sign-in was refused after one renewal. A refusal
  /// from the server is an answer and is never retried through the phone.
  func call(_ method: String, _ path: String, body: [String: Any]? = nil) async -> ApiResult {
    var refused = false
    let session = store.session
    if session.isSignedIn {
      if let (status, data) = await direct(method, path, body: body, session: session) {
        if status != 401 { return .answered(status, data) }
        refused = true
        if let renewed = await renew(session) {
          if let (status2, data2) = await direct(method, path, body: body, session: renewed), status2 != 401 {
            return .answered(status2, data2)
          }
        }
      }
    }

    switch await relay(method, path, body: body) {
    case .some((let status, let data)):
      switch status {
      case 0: return refused ? .signedOut : .unreachable
      case -1, 401: return .signedOut
      default: return .answered(status, data)
      }
    case .none:
      return (refused || !session.isSignedIn) ? .signedOut : .unreachable
    }
  }

  private func request(_ method: String, _ path: String, body: [String: Any]?, session: WatchSession) -> URLRequest? {
    guard let url = URL(string: session.baseURL + path) else { return nil }
    var req = URLRequest(url: url)
    req.httpMethod = method
    req.setValue("Bearer \(session.token)", forHTTPHeaderField: "Authorization")
    req.setValue("application/json", forHTTPHeaderField: "Accept")
    req.setValue("apple_watch", forHTTPHeaderField: "X-Sanad-Client")
    if let body {
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.httpBody = try? JSONSerialization.data(withJSONObject: body)
    }
    return req
  }

  /// Nil when the server was not reached.
  private func direct(_ method: String, _ path: String, body: [String: Any]?, session: WatchSession) async -> (Int, Data)? {
    guard let req = request(method, path, body: body, session: session) else { return nil }
    do {
      let (data, response) = try await urlSession.data(for: req)
      guard let http = response as? HTTPURLResponse else { return nil }
      return (http.statusCode, data)
    } catch {
      return nil
    }
  }

  /// `POST /api/customers/token/refresh` (API.md 4). The new sign-in, or nil.
  private func renew(_ session: WatchSession) async -> WatchSession? {
    guard let (status, data) = await direct("POST", "/api/customers/token/refresh", body: nil, session: session),
          status == 200,
          let map = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let token = map["token"] as? String, !token.isEmpty
    else {
      return nil
    }
    store.storeRenewedToken(token)
    var next = session
    next.token = token
    return next
  }

  /// `(status, body)` from the phone, or nil when the phone was not reached.
  private func relay(_ method: String, _ path: String, body: [String: Any]?) async -> (Int, Data)? {
    var message: [String: Any] = ["id": UUID().uuidString, "method": method, "path": path]
    if let body { message["body"] = body }
    guard let reply = await store.send(message, timeout: 25),
          let status = (reply["status"] as? NSNumber)?.intValue
    else {
      return nil
    }
    return (status, Data((reply["body"] as? String ?? "").utf8))
  }
}

// MARK: - Live events

/// The server's `/customer` Socket.IO namespace, the one the phone app
/// listens on, read over Engine.IO v4 HTTP long-polling: watchOS allows
/// WebSockets only to audio-streaming and calling apps, but a held-open
/// HTTP request still brings each event the moment it is sent. Every event
/// means "read the status now"; the status read stays the one source of
/// truth.
final class LiveEvents {
  /// Called with the event name.
  var onEvent: (@MainActor (String) -> Void)?
  /// Called when the namespace connects (true) or the link drops (false).
  var onLink: (@MainActor (Bool) -> Void)?

  private let store: SessionStore
  private let urlSession: URLSession
  private var loop: Task<Void, Never>?

  private static let namespace = "/customer"
  private static let separator: Character = "\u{1e}"

  init(store: SessionStore = .shared) {
    self.store = store
    let config = URLSessionConfiguration.default
    // A poll is held open until the server has something or pings (25 s).
    config.timeoutIntervalForRequest = 70
    config.timeoutIntervalForResource = 80
    config.waitsForConnectivity = false
    urlSession = URLSession(configuration: config)
  }

  func start() {
    guard loop == nil else { return }
    loop = Task.detached(priority: .utility) { [weak self] in
      var wait: UInt64 = 2
      while !Task.isCancelled {
        guard let self else { return }
        let connected = await self.connectAndListen()
        await self.link(false)
        if Task.isCancelled { return }
        wait = connected ? 2 : min(wait * 2, 30)
        try? await Task.sleep(nanoseconds: wait * 1_000_000_000)
      }
    }
  }

  func stop() {
    loop?.cancel()
    loop = nil
  }

  /// One Engine.IO session. True if the namespace connected at some point.
  private func connectAndListen() async -> Bool {
    let session = store.session
    guard session.isSignedIn else { return false }
    let root = session.baseURL + "/socket.io/?EIO=4&transport=polling"
    guard let opening = await poll(root)?.first, opening.hasPrefix("0"),
          let info = Self.object(opening.dropFirst()),
          let sid = (info["sid"] as? String)?.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)
    else {
      return false
    }
    let url = root + "&sid=" + sid
    let auth = (try? JSONSerialization.data(withJSONObject: ["token": session.token]))
      .flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    guard await send(url, "40\(Self.namespace),\(auth)") else { return false }

    let ns = Self.namespace
    var connected = false
    while !Task.isCancelled {
      guard let packets = await poll(url) else { return connected }
      for packet in packets {
        if packet == "2" {
          _ = await send(url, "3")
        } else if packet.hasPrefix("1") || packet.hasPrefix("41\(ns)") || packet.hasPrefix("44\(ns)") {
          // Closed, left, or the sign-in was refused (a status read renews it).
          return connected
        } else if packet.hasPrefix("40\(ns)") {
          connected = true
          _ = await send(url, "42\(ns),[\"register\"]")
          await link(true)
        } else if packet.hasPrefix("42\(ns),"), let name = Self.eventName(packet.dropFirst(ns.count + 3)) {
          await deliver(name)
        }
      }
    }
    return connected
  }

  /// The packets of one poll, or nil when it failed.
  private func poll(_ url: String) async -> [String]? {
    guard let u = URL(string: url) else { return nil }
    var req = URLRequest(url: u)
    req.setValue("apple_watch", forHTTPHeaderField: "X-Sanad-Client")
    guard let (data, response) = try? await urlSession.data(for: req),
          (response as? HTTPURLResponse)?.statusCode == 200,
          let body = String(data: data, encoding: .utf8)
    else {
      return nil
    }
    return body.split(separator: Self.separator).map(String.init)
  }

  private func send(_ url: String, _ packet: String) async -> Bool {
    guard let u = URL(string: url) else { return false }
    var req = URLRequest(url: u)
    req.httpMethod = "POST"
    req.setValue("text/plain;charset=UTF-8", forHTTPHeaderField: "Content-Type")
    req.setValue("apple_watch", forHTTPHeaderField: "X-Sanad-Client")
    req.httpBody = Data(packet.utf8)
    guard let (_, response) = try? await urlSession.data(for: req) else { return false }
    return (response as? HTTPURLResponse)?.statusCode == 200
  }

  private func deliver(_ name: String) async {
    await MainActor.run { self.onEvent?(name) }
  }

  private func link(_ up: Bool) async {
    await MainActor.run { self.onLink?(up) }
  }

  private static func object(_ text: Substring) -> [String: Any]? {
    (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any]
  }

  /// `["technicianArrived", {...}]`, after an optional ack id.
  private static func eventName(_ text: Substring) -> String? {
    let body = text.drop(while: \.isNumber)
    let array = (try? JSONSerialization.jsonObject(with: Data(body.utf8))) as? [Any]
    return array?.first as? String
  }
}
