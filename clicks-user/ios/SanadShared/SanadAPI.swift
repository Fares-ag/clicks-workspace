import Foundation

/// The customer API, called from Siri, the car widget and the app's native
/// side with the token in [SharedKeychain].
enum SanadAPI {
  enum Result {
    case answered(Int, [String: Any])
    case unreachable
    case signedOut
  }

  static let clientHeader = "ios_car"

  private static let session: URLSession = {
    let config = URLSessionConfiguration.default
    config.timeoutIntervalForRequest = 15
    config.timeoutIntervalForResource = 25
    config.waitsForConnectivity = false
    return URLSession(configuration: config)
  }()

  private static var base: String {
    let b = SharedStore.baseURL
    return b.hasSuffix("/") ? String(b.dropLast()) : b
  }

  /// A sign-in captured before signing out, for the requests that tidy up
  /// after it (the Keychain no longer has the token by then).
  struct Session {
    fileprivate let token: String
    fileprivate let base: String
  }

  static func currentSession() -> Session? {
    guard SharedStore.signedIn, !base.isEmpty, let token = SharedKeychain.loadToken() else { return nil }
    return Session(token: token, base: base)
  }

  /// One try with a captured sign-in: no renewal, nothing saved.
  @discardableResult
  static func call(_ method: String, _ path: String, as session: Session) async -> Int? {
    await send(method, path, body: nil, token: session.token, base: session.base)?.0
  }

  /// One renewal on 401; a second refusal marks the sign-in expired.
  static func call(_ method: String, _ path: String, body: [String: Any]? = nil) async -> Result {
    guard SharedStore.signedIn, !base.isEmpty, let token = SharedKeychain.loadToken() else {
      return .signedOut
    }
    guard let first = await send(method, path, body: body, token: token) else { return .unreachable }
    if first.0 != 401 {
      SharedStore.tokenExpired = false
      return .answered(first.0, first.1)
    }
    guard let renewed = await renew(token) else {
      SharedStore.tokenExpired = true
      return .signedOut
    }
    guard let second = await send(method, path, body: body, token: renewed) else { return .unreachable }
    if second.0 == 401 {
      SharedStore.tokenExpired = true
      return .signedOut
    }
    SharedStore.tokenExpired = false
    return .answered(second.0, second.1)
  }

  private static func send(
    _ method: String,
    _ path: String,
    body: [String: Any]?,
    token: String,
    base: String = SanadAPI.base
  ) async -> (Int, [String: Any])? {
    guard let url = URL(string: base + path) else { return nil }
    var req = URLRequest(url: url)
    req.httpMethod = method
    req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    req.setValue("application/json", forHTTPHeaderField: "Accept")
    req.setValue(clientHeader, forHTTPHeaderField: "X-Sanad-Client")
    if let body {
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.httpBody = try? JSONSerialization.data(withJSONObject: body)
    }
    do {
      let (data, response) = try await session.data(for: req)
      guard let http = response as? HTTPURLResponse else { return nil }
      let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
      return (http.statusCode, json)
    } catch {
      return nil
    }
  }

  /// `POST /api/customers/token/refresh`. The app keeps its own token; both
  /// stay valid.
  private static func renew(_ token: String) async -> String? {
    guard let (status, json) = await send("POST", "/api/customers/token/refresh", body: nil, token: token),
          status == 200,
          let fresh = json["token"] as? String, !fresh.isEmpty
    else {
      return nil
    }
    SharedKeychain.saveToken(fresh)
    return fresh
  }

  // MARK: Status

  /// The customer's open request, or nil when nothing is running.
  static func status() async -> (StatusSnapshot?, Result) {
    let result = await call("GET", "/api/jobs/customer/session")
    guard case .answered(200, let json) = result else { return (nil, result) }
    if let phone = json["support_phone"] as? String, !phone.isEmpty {
      SharedStore.supportPhone = phone
    }
    return (snapshot(fromSession: json), result)
  }

  static func snapshot(fromSession json: [String: Any]) -> StatusSnapshot? {
    if let job = json["live_job"] as? [String: Any] {
      let jobId = job["_id"] as? String
      let status = (job["job_status"] as? String ?? "").lowercased()
      let tech = job["assignedTechnician"] as? [String: Any]
      let firstName = (tech?["firstName"] as? String)?.split(separator: " ").first.map(String.init)
      let fee = (job["inspection_fee"] as? [String: Any])?["status"] as? String
      var snap = StatusSnapshot(stage: .finding, firstName: firstName, etaEpoch: nil, sosId: nil, jobId: jobId)
      if fee == "due" || fee == "expired" {
        snap.stage = .actionNeeded
      } else {
        switch status {
        case "pending": snap.stage = tech == nil ? .finding : .onTheWay
        case "assigned", "accepted", "en_route": snap.stage = .onTheWay
        default: snap.stage = .arrived
        }
      }
      return snap
    }
    if let sos = json["active_sos"] as? [String: Any] {
      return StatusSnapshot(
        stage: .finding,
        firstName: nil,
        etaEpoch: nil,
        sosId: sos["_id"] as? String,
        jobId: nil,
        noGps: sos["location_unknown"] as? Bool ?? false
      )
    }
    return nil
  }

  // MARK: Send

  /// `POST /api/sos`; falls back to the `createSOS` socket event (the one
  /// the app itself uses) when the server has no HTTP route yet.
  static func createSOS(_ body: [String: Any]) async -> Result {
    let result = await call("POST", "/api/sos", body: body)
    if case .answered(404, let json) = result, json["code"] == nil {
      guard let token = SharedKeychain.loadToken() else { return .signedOut }
      if let ack = await SocketCreate.createSOS(base: base, token: token, payload: body) {
        let ok = ack["ok"] as? Bool ?? false
        return .answered(ok ? 201 : 422, ack)
      }
      return .unreachable
    }
    return result
  }
}

/// `createSOS` over the `/customer` Socket.IO namespace, read by Engine.IO
/// v4 HTTP long-polling, waiting for the server's acknowledgement.
enum SocketCreate {
  private static let namespace = "/customer"
  private static let separator: Character = "\u{1e}"

  private static let session: URLSession = {
    let config = URLSessionConfiguration.default
    config.timeoutIntervalForRequest = 30
    config.timeoutIntervalForResource = 40
    return URLSession(configuration: config)
  }()

  static func createSOS(base: String, token: String, payload: [String: Any], timeout: TimeInterval = 20) async -> [String: Any]? {
    let root = base + "/socket.io/?EIO=4&transport=polling"
    guard let opening = await poll(root)?.first, opening.hasPrefix("0"),
          let info = object(opening.dropFirst()),
          let sid = (info["sid"] as? String)?.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed)
    else {
      return nil
    }
    let url = root + "&sid=" + sid
    let auth = (try? JSONSerialization.data(withJSONObject: ["token": token]))
      .flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
    guard await send(url, "40\(namespace),\(auth)") else { return nil }

    let deadline = Date().addingTimeInterval(timeout)
    var emitted = false
    while Date() < deadline {
      guard let packets = await poll(url) else { return nil }
      for packet in packets {
        if packet == "2" {
          _ = await send(url, "3")
        } else if packet.hasPrefix("44\(namespace)") || packet.hasPrefix("1") {
          return nil
        } else if packet.hasPrefix("40\(namespace)"), !emitted {
          emitted = true
          let args = (try? JSONSerialization.data(withJSONObject: ["createSOS", payload]))
            .flatMap { String(data: $0, encoding: .utf8) } ?? "[]"
          guard await send(url, "42\(namespace),1\(args)") else { return nil }
        } else if packet.hasPrefix("43\(namespace),1") {
          let body = packet.dropFirst("43\(namespace),1".count)
          let array = (try? JSONSerialization.jsonObject(with: Data(body.utf8))) as? [Any]
          _ = await send(url, "41\(namespace),")
          return array?.first as? [String: Any] ?? [:]
        }
      }
    }
    return nil
  }

  private static func poll(_ url: String) async -> [String]? {
    guard let u = URL(string: url) else { return nil }
    var req = URLRequest(url: u)
    req.setValue(SanadAPI.clientHeader, forHTTPHeaderField: "X-Sanad-Client")
    guard let (data, response) = try? await session.data(for: req),
          (response as? HTTPURLResponse)?.statusCode == 200,
          let body = String(data: data, encoding: .utf8)
    else {
      return nil
    }
    return body.split(separator: separator).map(String.init)
  }

  private static func send(_ url: String, _ packet: String) async -> Bool {
    guard let u = URL(string: url) else { return false }
    var req = URLRequest(url: u)
    req.httpMethod = "POST"
    req.setValue("text/plain;charset=UTF-8", forHTTPHeaderField: "Content-Type")
    req.setValue(SanadAPI.clientHeader, forHTTPHeaderField: "X-Sanad-Client")
    req.httpBody = Data(packet.utf8)
    guard let (_, response) = try? await session.data(for: req) else { return false }
    return (response as? HTTPURLResponse)?.statusCode == 200
  }

  private static func object(_ text: Substring) -> [String: Any]? {
    (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any]
  }
}
