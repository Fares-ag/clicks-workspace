import Foundation
#if canImport(WidgetKit)
import WidgetKit
#endif

/// Sends an SOS for Siri, Shortcuts, the car widget and the control: checks
/// for an open request first, takes one fresh position (or none), sends the
/// same body the app sends, then starts the Live Activity and refreshes the
/// widgets.
enum SOSEngine {
  enum Source: String {
    case carplayWidget = "carplay_widget"
    case siri
    case control
  }

  enum Outcome {
    case sent(StatusSnapshot)
    case alreadyOpen(StatusSnapshot)
    case signedOut
    case noCar
    case failed
  }

  /// The customer's open request, refreshed from the server when it can be.
  static func openRequest() async -> StatusSnapshot? {
    let (snap, result) = await SanadAPI.status()
    if case .answered(200, _) = result {
      record(snap)
      guard let snap else { return nil }
      return SharedStore.status ?? snap
    }
    return SharedStore.status.flatMap { $0.stage.isOver ? nil : $0 }
  }

  /// The open request as fully as the phone knows it, for "where's my
  /// technician?": the server's stage, with the minutes and the truck the
  /// Live Activity shows (the server's pushes keep it current).
  static func whereIsHelp() async -> StatusSnapshot? {
    guard var snap = await openRequest() else { return nil }
    if let shown = SOSLiveActivities.shown(sosId: snap.sosId, jobId: snap.jobId), shown.stage == snap.stage {
      if snap.firstName == nil { snap.firstName = shown.firstName }
      if snap.etaEpoch == nil { snap.etaEpoch = shown.etaEpoch }
      if snap.vehicle == nil { snap.vehicle = shown.vehicle }
    }
    return snap
  }

  static func send(carId: String?, issue: String?, source: Source, requestId: String) async -> Outcome {
    guard SharedStore.signedIn, SharedKeychain.loadToken() != nil else { return .signedOut }
    guard let car = SharedStore.car(id: carId) else { return .noCar }

    let (open, check) = await SanadAPI.status()
    switch check {
    case .signedOut:
      reloadWidgets()
      return .signedOut
    case .answered(200, _):
      if let open {
        record(open)
        SOSLiveActivities.show(open, plate: car.plate)
        return .alreadyOpen(open)
      }
    default:
      break
    }

    let fix = await LocationFix.current(timeout: 8)
    var body: [String: Any] = [
      "client_request_id": requestId,
      "customer_vehicle_id": car.id,
      "skip_vehicle": false,
      "source": source.rawValue,
    ]
    if let issue, !issue.isEmpty { body["issue"] = issue }
    if let fix {
      body["latitude"] = fix.latitude
      body["longitude"] = fix.longitude
      body["accuracy_m"] = fix.accuracy
      body["fix_time"] = isoFormatter.string(from: fix.time)
      body["location_source"] = "gps"
    } else {
      body["location_unknown"] = true
    }

    let result = await SanadAPI.createSOS(body)
    switch result {
    case .signedOut:
      reloadWidgets()
      return .signedOut
    case .unreachable:
      return .failed
    case .answered(let status, let json):
      if (200..<300).contains(status), let sosId = (json["sos_id"] as? String) ?? ((json["sos"] as? [String: Any])?["_id"] as? String) {
        let snap = StatusSnapshot(stage: .finding, firstName: nil, etaEpoch: nil, sosId: sosId, jobId: nil, noGps: fix == nil)
        record(snap)
        SOSLiveActivities.show(snap, plate: car.plate)
        return .sent(snap)
      }
      // Refused (for example one already open from another device): show what is running.
      if let open = await openRequest() {
        SOSLiveActivities.show(open, plate: car.plate)
        return .alreadyOpen(open)
      }
      return .failed
    }
  }

  static func record(_ snap: StatusSnapshot?) {
    store(snap)
    reloadWidgets()
  }

  /// Saves the status without asking WidgetKit to reload (for a timeline).
  static func store(_ snap: StatusSnapshot?) {
    if let snap {
      var next = merged(snap, over: SharedStore.status)
      // The search clock starts the first time this request is seen finding.
      if next.stage == .finding {
        if next.searchEpoch == nil { next.searchEpoch = Date().timeIntervalSince1970 }
      } else {
        next.searchEpoch = nil
      }
      SharedStore.status = next
    } else if let old = SharedStore.status, !old.stage.isOver {
      SharedStore.status = nil
    }
  }

  /// The server's session answer has no ETA, truck or "no GPS": for the same
  /// request at the same stage, keep the ones already known.
  static func merged(_ new: StatusSnapshot, over old: StatusSnapshot?) -> StatusSnapshot {
    guard let old else { return new }
    let ids = Set([old.sosId, old.jobId].compactMap { $0 }.filter { !$0.isEmpty })
    // A search just sent has no id yet: the next "finding" is the same request.
    let same = [new.sosId, new.jobId].contains(where: { $0.map(ids.contains) ?? false })
      || (ids.isEmpty && old.stage == .finding && new.stage == .finding)
    guard same else { return new }
    var next = new
    next.noGps = next.noGps || old.noGps
    if next.stage == old.stage {
      if next.searchEpoch == nil { next.searchEpoch = old.searchEpoch }
      if next.firstName == nil { next.firstName = old.firstName }
      if next.etaEpoch == nil, next.stage == .onTheWay { next.etaEpoch = old.etaEpoch }
      if next.vehicle == nil { next.vehicle = old.vehicle }
    }
    return next
  }

  static func reloadWidgets() {
    #if canImport(WidgetKit)
    WidgetCenter.shared.reloadAllTimelines()
    #endif
  }

  private static let isoFormatter: ISO8601DateFormatter = {
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f
  }()
}
