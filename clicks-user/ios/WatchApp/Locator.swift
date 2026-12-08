import CoreLocation
import Foundation

struct Fix: Equatable {
  var latitude: Double
  var longitude: Double
  var accuracy: Double
  var time: Date

  init(_ location: CLLocation) {
    latitude = location.coordinate.latitude
    longitude = location.coordinate.longitude
    accuracy = location.horizontalAccuracy
    time = location.timestamp
  }

  var coordinate: CLLocationCoordinate2D { CLLocationCoordinate2D(latitude: latitude, longitude: longitude) }

  /// The phone app's rule (SPEC.md 3.2): within 200 m and at most 2 minutes old.
  func isTrusted(at now: Date = Date()) -> Bool {
    accuracy > 0 && accuracy <= 200 && now.timeIntervalSince(time) <= 120
  }
}

/// The watch's own location (SPEC.md 3.2).
@MainActor
final class Locator: NSObject, CLLocationManagerDelegate {
  private let manager = CLLocationManager()
  private var fixWaiters: [CheckedContinuation<CLLocation?, Never>] = []
  private var authWaiters: [CheckedContinuation<CLAuthorizationStatus, Never>] = []
  private var fixRequest = 0
  private var updating = false
  private var best: CLLocation?

  /// Good enough to stop waiting at once.
  private static let sharpMeters: CLLocationAccuracy = 50
  /// After this long, any trusted reading will do.
  private static let settleAfter: TimeInterval = 4

  override init() {
    super.init()
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyBest
  }

  var authorization: CLAuthorizationStatus { manager.authorizationStatus }

  private var authorized: Bool {
    manager.authorizationStatus == .authorizedWhenInUse || manager.authorizationStatus == .authorizedAlways
  }

  /// Starts the GPS while the SOS button is held, so a fix is usually ready
  /// by the time the hold completes.
  func warmUp() {
    guard authorized, !updating else { return }
    updating = true
    best = nil
    manager.startUpdatingLocation()
  }

  /// Stops the GPS unless a reading is still being waited for.
  func coolDown() {
    guard updating, fixWaiters.isEmpty else { return }
    updating = false
    manager.stopUpdatingLocation()
  }

  /// Location switched off for the whole watch.
  func servicesEnabled() async -> Bool {
    await Task.detached { CLLocationManager.locationServicesEnabled() }.value
  }

  /// Raises the system prompt and waits for the answer.
  func requestPermission() async -> CLAuthorizationStatus {
    guard manager.authorizationStatus == .notDetermined else { return manager.authorizationStatus }
    return await withCheckedContinuation { continuation in
      authWaiters.append(continuation)
      manager.requestWhenInUseAuthorization()
    }
  }

  /// A sharp reading as soon as there is one; after a few seconds any trusted
  /// reading; at [timeout] the best seen, or the last known one.
  func currentFix(timeout: TimeInterval = 12) async -> Fix? {
    if let known = manager.location, Self.isSharp(known, maxAge: 15) {
      coolDown()
      return Fix(known)
    }
    fixRequest += 1
    let request = fixRequest
    let fresh: CLLocation? = await withCheckedContinuation { continuation in
      fixWaiters.append(continuation)
      if !updating {
        updating = true
        best = nil
        manager.startUpdatingLocation()
      }
      Task { @MainActor [weak self] in
        try? await Task.sleep(nanoseconds: UInt64(Self.settleAfter * 1_000_000_000))
        guard let self, self.fixRequest == request, let best = self.best, Fix(best).isTrusted() else { return }
        self.finishFix(best)
      }
      Task { @MainActor [weak self] in
        try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
        guard let self, self.fixRequest == request else { return }
        self.finishFix(self.best)
      }
    }
    coolDown()
    if let fresh { return Fix(fresh) }
    return manager.location.map(Fix.init)
  }

  private static func isSharp(_ location: CLLocation, maxAge: TimeInterval) -> Bool {
    location.horizontalAccuracy > 0
      && location.horizontalAccuracy <= sharpMeters
      && Date().timeIntervalSince(location.timestamp) <= maxAge
  }

  /// Area, then city, in the app's language. Nil when it cannot be named.
  func placeName(for fix: Fix, lang: Lang) async -> String? {
    let location = CLLocation(latitude: fix.latitude, longitude: fix.longitude)
    guard let mark = try? await CLGeocoder().reverseGeocodeLocation(location, preferredLocale: lang.locale).first
    else {
      return nil
    }
    let parts = [mark.subLocality, mark.locality].compactMap { $0?.isEmpty == false ? $0 : nil }
    var unique: [String] = []
    for part in parts where !unique.contains(part) { unique.append(part) }
    return unique.isEmpty ? nil : unique.joined(separator: lang.arabic ? "، " : ", ")
  }

  private func finishFix(_ location: CLLocation?) {
    fixRequest += 1
    let waiters = fixWaiters
    fixWaiters.removeAll()
    waiters.forEach { $0.resume(returning: location) }
  }

  private func heard(_ locations: [CLLocation]) {
    for location in locations where location.horizontalAccuracy > 0 {
      if best == nil || location.horizontalAccuracy <= best!.horizontalAccuracy { best = location }
    }
    if !fixWaiters.isEmpty, let best, Self.isSharp(best, maxAge: 15) { finishFix(best) }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    Task { @MainActor in self.heard(locations) }
  }

  nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    // "Unknown for now" while the GPS settles; keep waiting.
    if (error as? CLError)?.code == .locationUnknown { return }
    Task { @MainActor in self.finishFix(self.best) }
  }

  nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
    let status = manager.authorizationStatus
    guard status != .notDetermined else { return }
    Task { @MainActor in
      let waiters = self.authWaiters
      self.authWaiters.removeAll()
      waiters.forEach { $0.resume(returning: status) }
    }
  }
}
