import Foundation

/// A saved car as the Flutter app hands it over (`sanad/car` setState).
struct CarInfo: Codable, Equatable, Hashable {
  var id: String
  var name: String
  var plate: String
  var isDefault: Bool

  /// "Land Cruiser · 123456"
  var line: String {
    [name, plate].filter { !$0.isEmpty }.joined(separator: " · ")
  }
}

/// The words the car screens choose by. Mirrors the server's
/// services/liveActivityPush STAGES.
enum SOSStage: String, Codable {
  case finding, onTheWay, arrived, done, cancelled, closed, actionNeeded

  var isOver: Bool { self == .done || self == .cancelled || self == .closed }
}

/// What the widget and Siri know about the customer's request.
struct StatusSnapshot: Codable, Equatable {
  var stage: SOSStage
  var firstName: String?
  var etaEpoch: Double?
  var sosId: String?
  var jobId: String?
  var noGps: Bool = false
  var updatedAt: Date = Date()
  /// The technician's truck, from the Live Activity.
  var vehicle: String?
  /// When the search for a technician began (Unix seconds); only while finding.
  var searchEpoch: Double?

  var eta: Date? { etaEpoch.map { Date(timeIntervalSince1970: $0) } }
  var searchStart: Date? {
    stage == .finding ? searchEpoch.map { Date(timeIntervalSince1970: $0) } : nil
  }
}

/// The App Group both the app and the SanadWidgets extension read. Never
/// holds the sign-in token: that is in [SharedKeychain].
enum SharedStore {
  static let groupId = "group.com.roya.clicksUser"
  static let defaults = UserDefaults(suiteName: groupId) ?? .standard

  private enum Key {
    static let signedIn = "car.signedIn"
    static let cars = "car.cars"
    static let baseURL = "car.baseURL"
    static let language = "car.language"
    static let supportPhone = "car.supportPhone"
    static let armedUntil = "car.armedUntil"
    static let armedRequestId = "car.armedRequestId"
    static let armedCarId = "car.armedCarId"
    static let status = "car.status"
    static let tokenExpired = "car.tokenExpired"
    static let pendingOpenSOS = "car.pendingOpenSOS"
  }

  static var signedIn: Bool {
    get { defaults.bool(forKey: Key.signedIn) }
    set { defaults.set(newValue, forKey: Key.signedIn) }
  }

  static var cars: [CarInfo] {
    get {
      guard let data = defaults.data(forKey: Key.cars) else { return [] }
      return (try? JSONDecoder().decode([CarInfo].self, from: data)) ?? []
    }
    set { defaults.set(try? JSONEncoder().encode(newValue), forKey: Key.cars) }
  }

  static var defaultCar: CarInfo? { cars.first(where: \.isDefault) ?? cars.first }

  static func car(id: String?) -> CarInfo? {
    guard let id, !id.isEmpty else { return defaultCar }
    return cars.first { $0.id == id } ?? defaultCar
  }

  static var baseURL: String {
    get { defaults.string(forKey: Key.baseURL) ?? "" }
    set { defaults.set(newValue, forKey: Key.baseURL) }
  }

  /// "en" or "ar": the language the customer chose in the app.
  static var language: String {
    get { defaults.string(forKey: Key.language) ?? "en" }
    set { defaults.set(newValue, forKey: Key.language) }
  }

  static var supportPhone: String {
    get { defaults.string(forKey: Key.supportPhone) ?? "" }
    set { defaults.set(newValue, forKey: Key.supportPhone) }
  }

  /// Set when a renewal was refused: the widget then says "Open Sanad".
  static var tokenExpired: Bool {
    get { defaults.bool(forKey: Key.tokenExpired) }
    set { defaults.set(newValue, forKey: Key.tokenExpired) }
  }

  // MARK: Two taps

  struct Armed {
    var until: Date
    var requestId: String
    var carId: String?
  }

  static var armed: Armed? {
    get {
      let until = defaults.double(forKey: Key.armedUntil)
      guard until > 0, let id = defaults.string(forKey: Key.armedRequestId) else { return nil }
      return Armed(until: Date(timeIntervalSince1970: until), requestId: id, carId: defaults.string(forKey: Key.armedCarId))
    }
    set {
      if let newValue {
        defaults.set(newValue.until.timeIntervalSince1970, forKey: Key.armedUntil)
        defaults.set(newValue.requestId, forKey: Key.armedRequestId)
        defaults.set(newValue.carId, forKey: Key.armedCarId)
      } else {
        defaults.removeObject(forKey: Key.armedUntil)
        defaults.removeObject(forKey: Key.armedRequestId)
        defaults.removeObject(forKey: Key.armedCarId)
      }
    }
  }

  /// Still inside the five seconds after the first tap.
  static func armedNow(_ now: Date = Date()) -> Armed? {
    guard let armed, armed.until > now else { return nil }
    return armed
  }

  // MARK: Status

  static var status: StatusSnapshot? {
    get {
      guard let data = defaults.data(forKey: Key.status) else { return nil }
      return try? JSONDecoder().decode(StatusSnapshot.self, from: data)
    }
    set {
      if let newValue {
        defaults.set(try? JSONEncoder().encode(newValue), forKey: Key.status)
      } else {
        defaults.removeObject(forKey: Key.status)
      }
    }
  }

  /// The control and the lock-screen widget ask the app to open the SOS
  /// screen; the app takes the request when it next becomes active.
  static var pendingOpenSOS: Date? {
    get {
      let t = defaults.double(forKey: Key.pendingOpenSOS)
      return t > 0 ? Date(timeIntervalSince1970: t) : nil
    }
    set {
      if let newValue {
        defaults.set(newValue.timeIntervalSince1970, forKey: Key.pendingOpenSOS)
      } else {
        defaults.removeObject(forKey: Key.pendingOpenSOS)
      }
    }
  }

  /// When a send from the widget failed; the tile says so for a minute.
  static var lastFailure: Date? {
    get {
      let t = defaults.double(forKey: "car.lastFailure")
      return t > 0 ? Date(timeIntervalSince1970: t) : nil
    }
    set { defaults.set(newValue?.timeIntervalSince1970 ?? 0, forKey: "car.lastFailure") }
  }

  /// Everything the app wrote, on sign-out.
  static func clearAccount() {
    lastFailure = nil
    signedIn = false
    cars = []
    armed = nil
    status = nil
    tokenExpired = false
    pendingOpenSOS = nil
  }

  static func newRequestId(prefix: String) -> String {
    let hex = (0..<12).map { _ in String(format: "%02x", UInt8.random(in: 0...255)) }.joined()
    return "\(prefix)-\(Int64(Date().timeIntervalSince1970 * 1000))-\(hex)"
  }
}
