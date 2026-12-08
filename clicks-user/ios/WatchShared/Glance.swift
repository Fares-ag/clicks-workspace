import Foundation

/// What the app last heard, for the widget (SPEC.md 5).
struct Glance: Codable, Equatable {
  /// The server's `state` word; `idle` when nothing runs.
  var state: String
  var etaMinutes: Int?
  var technicianFirstName: String
  var language: String
  var updatedAt: Date

  static let idle = Glance(state: "idle", etaMinutes: nil, technicianFirstName: "", language: "", updatedAt: .distantPast)

  static let staleAfter: TimeInterval = 3 * 60

  /// Running, and heard about within the last three minutes.
  func isRunning(at now: Date = Date()) -> Bool {
    state != "idle" && state != "payment_due" && now.timeIntervalSince(updatedAt) < Self.staleAfter
  }
}

enum GlanceStore {
  static let suiteName = "group.com.roya.clicksUser"
  private static let key = "watch.glance.v2"

  private static var defaults: UserDefaults {
    UserDefaults(suiteName: suiteName) ?? .standard
  }

  static func save(_ glance: Glance) {
    if let data = try? JSONEncoder().encode(glance) {
      defaults.set(data, forKey: key)
    }
  }

  static func load() -> Glance {
    guard let data = defaults.data(forKey: key),
          let glance = try? JSONDecoder().decode(Glance.self, from: data)
    else {
      return .idle
    }
    return glance
  }
}
