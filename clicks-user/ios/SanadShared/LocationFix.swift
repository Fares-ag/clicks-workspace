import CoreLocation
import Foundation

/// One fresh position for an SOS sent from Siri, a widget or a control.
/// Same rules as the app's SosCubit: a fix under two minutes old and within
/// 200 m, or nothing. A stale position is never sent; the server then marks
/// the SOS location unknown and dispatch calls the customer.
final class LocationFix: NSObject, CLLocationManagerDelegate {
  struct Fix {
    let latitude: Double
    let longitude: Double
    let accuracy: Double
    let time: Date
  }

  static let maxAge: TimeInterval = 120
  static let maxAccuracy: CLLocationAccuracy = 200

  private let manager = CLLocationManager()
  private var continuation: CheckedContinuation<Fix?, Never>?
  private var timer: Timer?
  private var best: Fix?
  private var session: AnyObject?

  static func current(timeout: TimeInterval = 8) async -> Fix? {
    let finder = LocationFix()
    return await finder.find(timeout: timeout)
  }

  private func find(timeout: TimeInterval) async -> Fix? {
    await withCheckedContinuation { (cont: CheckedContinuation<Fix?, Never>) in
      DispatchQueue.main.async {
        self.start(cont, timeout: timeout)
      }
    }
  }

  private func start(_ cont: CheckedContinuation<Fix?, Never>, timeout: TimeInterval) {
    continuation = cont
    manager.delegate = self
    manager.desiredAccuracy = kCLLocationAccuracyBest

    let status = manager.authorizationStatus
    guard CLLocationManager.locationServicesEnabled(),
          status == .authorizedWhenInUse || status == .authorizedAlways
    else {
      finish(nil)
      return
    }

    if let last = manager.location, let fix = Self.usable(last) {
      best = fix
      if fix.accuracy <= 50 {
        finish(fix)
        return
      }
    }

    if #available(iOS 18.0, *) {
      session = CLServiceSession(authorization: .whenInUse)
    }
    manager.startUpdatingLocation()
    timer = Timer.scheduledTimer(withTimeInterval: timeout, repeats: false) { [weak self] _ in
      self?.finish(self?.best)
    }
  }

  private static func usable(_ loc: CLLocation) -> Fix? {
    guard loc.horizontalAccuracy >= 0,
          loc.horizontalAccuracy <= maxAccuracy,
          -loc.timestamp.timeIntervalSinceNow <= maxAge,
          CLLocationCoordinate2DIsValid(loc.coordinate)
    else {
      return nil
    }
    return Fix(
      latitude: loc.coordinate.latitude,
      longitude: loc.coordinate.longitude,
      accuracy: loc.horizontalAccuracy,
      time: loc.timestamp
    )
  }

  func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
    for loc in locations {
      guard let fix = Self.usable(loc) else { continue }
      if best == nil || fix.accuracy < best!.accuracy { best = fix }
    }
    if let best, best.accuracy <= 50 { finish(best) }
  }

  func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
    if (error as? CLError)?.code == .denied { finish(best) }
  }

  private func finish(_ fix: Fix?) {
    guard let cont = continuation else { return }
    continuation = nil
    timer?.invalidate()
    timer = nil
    manager.stopUpdatingLocation()
    manager.delegate = nil
    if #available(iOS 18.0, *) {
      (session as? CLServiceSession)?.invalidate()
    }
    session = nil
    cont.resume(returning: fix)
  }
}
