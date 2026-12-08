import CoreLocation
import Foundation
import WatchKit
import WidgetKit

/// "When something is in the way" (SPEC.md 4).
enum Problem: Equatable {
  case signIn, permission, locationOff, noFix, noConnection, outside, throttled, sosOff, busy, cancelFailed, failed
}

enum Screen: Equatable {
  case loading
  case home
  case locating
  case confirm
  case whichCar
  case sending
  /// The running request; which one is drawn follows `state.screenState`.
  case live
  case cancelAsk
  case cancelling
  case ended(cancelled: Bool)
  case problem(Problem)

  var isAsking: Bool {
    switch self {
    case .locating, .confirm, .whichCar: return true
    default: return false
    }
  }

  var showsRequest: Bool { self == .live || self == .cancelAsk }
}

/// A confirmed place on its way to the server. The id is made once, when
/// the customer confirms, and reused on every retry on either route.
struct PendingRequest: Equatable {
  var clientRequestId: String
  var fix: Fix
  var vehicleId: String?
  /// The customer chose "Skip" or has no cars.
  var skipVehicle = false

  static func newId(now: Date = Date()) -> String {
    let hex = (0..<12).map { _ in String(Int.random(in: 0..<16), radix: 16) }.joined()
    return "watch-\(Int64(now.timeIntervalSince1970 * 1000))-\(hex)"
  }

  /// `POST /api/sos` body (API.md 2).
  func body() -> [String: Any] {
    var body: [String: Any] = [
      "latitude": fix.latitude,
      "longitude": fix.longitude,
      "accuracy_m": fix.accuracy,
      "fix_time": ISO8601DateFormatter().string(from: fix.time),
      "location_source": "gps",
      "created_via": "apple_watch",
      "client_request_id": clientRequestId,
    ]
    if let vehicleId {
      body["customer_vehicle_id"] = vehicleId
    } else if skipVehicle {
      body["skip_vehicle"] = true
    }
    return body
  }
}

/// The screen a server refusal leads to (API.md 2). Nil for 409: read the
/// status and show that request.
func problem(forStatus status: Int, code: String) -> Problem? {
  switch (status, code) {
  case (409, _): return nil
  case (422, "OUTSIDE_COVERAGE"), (422, "SERVICE_NOT_AVAILABLE_IN_AREA"), (422, "COUNTRY_INACTIVE"): return .outside
  case (422, "SOS_LOCATION_REQUIRED"): return .noFix
  case (429, _): return .throttled
  case (503, _): return .sosOff
  case (401, _), (403, _): return .signIn
  default: return .failed
  }
}

@MainActor
final class WatchViewModel: ObservableObject {
  static let shared = WatchViewModel()

  @Published private(set) var screen: Screen = .loading
  @Published private(set) var state: WatchState?
  @Published private(set) var fix: Fix?
  @Published private(set) var placeName: String?
  @Published private(set) var lang: Lang
  /// The notice after "Open on phone": true reached, false not reached.
  @Published private(set) var notice: Bool?
  /// Minutes first seen on this drive, for the edge ring.
  @Published private(set) var firstEta: Int?
  /// The last status read did not reach the server on either route.
  @Published private(set) var offline = false

  private let store = SessionStore.shared
  private let api = Api()
  private let locator = Locator()
  private let sonar = Sonar()
  private let live = LiveEvents()
  private var liveLinked = false
  private var liveRead: Task<Void, Never>?
  private var liveReadAgain = false
  private var lastLiveRead = Date.distantPast

  private var pending: PendingRequest?
  private enum Retry { case send, cancel, chooseCar }
  private var retry: Retry?
  private var firstEtaJob: String?
  private var pollTask: Task<Void, Never>?
  private var active = false
  private var lastGlance: Glance?
  private var lastWidgetReload = Date.distantPast
  /// The stage last shown, so each change is felt once.
  private var lastStage: String?
  private var holdTicks: Task<Void, Never>?

  private static let announcedKey = "watch.announced_job"

  private var previewing = false

  private init() {
    lang = Lang(code: SessionStore.shared.session.language)
    store.onChange = { [weak self] session in self?.sessionChanged(session) }
    store.activate()
    live.onEvent = { [weak self] name in self?.heard(name) }
    live.onLink = { [weak self] up in self?.liveLinked = up }
    #if DEBUG
    startPreviewIfAsked()
    #endif
    if !previewing { showLastKnown() }
  }

  /// Draws something useful at once instead of a black screen while the
  /// first status read is on its way: the request the widget last saw, or
  /// the SOS button.
  private func showLastKnown() {
    guard store.session.isSignedIn else { return }
    let glance = GlanceStore.load()
    if glance.isRunning() {
      let name = glance.technicianFirstName
      state = WatchState(
        state: glance.state,
        technician: name.isEmpty ? nil : Technician(name: name, firstName: name, phone: nil),
        etaMinutes: glance.etaMinutes,
        canCancel: false, canRequest: false, vehicles: []
      )
      lastStage = state?.screenState
      screen = .live
    } else {
      screen = .home
    }
  }

  #if DEBUG
  /// Debug builds only: `-sanadPreview <screen> [-sanadLanguage ar]` draws
  /// one screen from sample data, with no server calls, to compare against
  /// `design/screens-en|ar/`.
  private func startPreviewIfAsked() {
    let args = UserDefaults.standard
    guard let name = args.string(forKey: "sanadPreview") else { return }
    previewing = true
    if let code = args.string(forKey: "sanadLanguage") { lang = Lang(code: code) }
    let tech = Technician(name: lang.arabic ? "أحمد المنصوري" : "Ahmed Al-Mansouri", firstName: lang.arabic ? "أحمد" : "Ahmed", phone: "+97466342291")
    var s = WatchState(
      state: name, sosId: "6750b2000000000000000000", technician: tech, etaMinutes: 12,
      feeAmount: 100, feeCurrency: "QAR", canCancel: true, canRequest: false, supportPhone: "70090118",
      vehicles: [
        Vehicle(id: "1", name: "Nissan Patrol", plate: "519270"),
        Vehicle(id: "2", name: "Toyota Land Cruiser", plate: "384721"),
      ]
    )
    firstEta = 20
    let sample = Fix(CLLocation(
      coordinate: CLLocationCoordinate2D(latitude: 25.2843, longitude: 51.4950),
      altitude: 0, horizontalAccuracy: 5, verticalAccuracy: 5, timestamp: Date()
    ))
    switch name {
    case "home": screen = .home
    case "locating": screen = .locating
    case "confirm": fix = sample; placeName = lang.arabic ? "شارع جوعان، الدوحة" : "Jawaan Street, Doha"; screen = .confirm
    case "which_car": screen = .whichCar
    case "which_car_one":
      s.vehicles = [Vehicle(id: "1", name: "Nissan Patrol", plate: "519270")]
      screen = .whichCar
    case "sending": screen = .sending
    case "cancel_ask": screen = .cancelAsk
    case "cancelling": screen = .cancelling
    case "offline": screen = .live; offline = true
    case "complete": screen = .ended(cancelled: false)
    case "cancelled": screen = .ended(cancelled: true)
    case "en_route_nomin": s.state = "en_route"; s.etaMinutes = nil; screen = .live
    case "notice": screen = .home; notice = false
    case "sign_in": screen = .problem(.signIn)
    case "outside": screen = .problem(.outside)
    case "location_off": screen = .problem(.locationOff)
    case "allow_location": screen = .problem(.permission)
    case "no_connection": screen = .problem(.noConnection)
    default: screen = .live
    }
    state = s
  }
  #endif

  // MARK: - Lifecycle

  func becameActive() {
    guard !previewing else { return }
    active = true
    startPolling(readNow: true)
    if store.session.isSignedIn { live.start() }
    updateSonar()
  }

  /// The fallback to live events: every 5 s while a request is on screen
  /// (15 s while live events are flowing), else every 30 s.
  private func startPolling(readNow: Bool) {
    pollTask?.cancel()
    pollTask = Task { [weak self] in
      var read = readNow
      while !Task.isCancelled {
        guard let self else { return }
        if read { await self.refresh() }
        read = true
        let every: UInt64 = self.screen.showsRequest ? (self.liveLinked ? 15 : 5) : 30
        try? await Task.sleep(nanoseconds: every * 1_000_000_000)
      }
    }
  }

  func becameInactive() {
    active = false
    pollTask?.cancel()
    pollTask = nil
    live.stop()
    liveLinked = false
    updateSonar()
  }

  /// A server event: read the status now. Technician positions come every
  /// few seconds, so they are read at most every 4 s; an event that lands
  /// during a read gets one more read after it.
  private func heard(_ event: String) {
    guard active else { return }
    if event == "locationUpdate", Date().timeIntervalSince(lastLiveRead) < 4 { return }
    if liveRead != nil {
      liveReadAgain = true
      return
    }
    liveRead = Task { [weak self] in
      guard let self else { return }
      repeat {
        self.liveReadAgain = false
        self.lastLiveRead = Date()
        await self.refresh()
      } while self.liveReadAgain
      self.liveRead = nil
    }
  }

  private func sessionChanged(_ session: WatchSession) {
    guard !previewing else { return }
    lang = Lang(code: session.language)
    live.stop()
    liveLinked = false
    if active, session.isSignedIn { live.start() }
    if session.token.isEmpty {
      pending = nil
      state = nil
      saveGlance(nil)
      set(.problem(.signIn))
    } else {
      Task { await refresh() }
    }
  }

  // MARK: - Reading the status

  func refresh() async {
    let result = await api.call("GET", "/api/watch/state")
    // A read cut short by a polling restart says nothing about the network.
    if Task.isCancelled { return }
    if case .unreachable = result { setOffline(true) } else { setOffline(false) }
    switch result {
    case .answered(200, let data):
      if let s = WatchState.parse(data) { apply(s) }
    case .answered(401, _), .answered(403, _), .signedOut:
      saveGlance(nil)
      if !screen.isAsking, screen != .sending, screen != .cancelling { set(.problem(.signIn)) }
    case .answered, .unreachable:
      if screen == .loading || screen == .problem(.signIn) && store.session.isSignedIn { set(.home) }
    }
  }

  private func setOffline(_ value: Bool) {
    if offline != value { offline = value }
  }

  private func apply(_ s: WatchState) {
    if state != s {
      state = s
      updateSonar()
    }
    saveGlance(s)
    if s.isRunning {
      if s.screenState == "en_route", let eta = s.etaMinutes, firstEtaJob != s.jobId || firstEta == nil {
        firstEta = eta
        firstEtaJob = s.jobId
      }
      if screen == .sending || screen == .cancelling { return }
      announce(s.screenState)
      if screen == .cancelAsk, s.screenState == "finding", s.canCancel { return }
      pending = nil
      set(.live)
      return
    }
    lastStage = nil
    if screen.showsRequest {
      let announced = UserDefaults.standard.string(forKey: Self.announcedKey)
      let finishedJob = s.lastFinishedJobId ?? (s.finishedInState ? (s.jobId ?? s.sosId ?? "unknown") : nil)
      if let job = finishedJob, job != announced {
        UserDefaults.standard.set(job, forKey: Self.announcedKey)
        let cancelled = s.finishedCancelled
        WKInterfaceDevice.current().play(cancelled ? .failure : .success)
        set(.ended(cancelled: cancelled))
      } else {
        set(.home)
      }
    } else if screen == .loading || screen == .problem(.signIn) {
      set(.home)
    }
  }

  /// A tap on the wrist when the request moves on, so the customer need not
  /// keep looking. Silent on the first status read after opening.
  private func announce(_ stage: String) {
    defer { lastStage = stage }
    guard let lastStage, lastStage != stage else { return }
    let device = WKInterfaceDevice.current()
    switch stage {
    case "assigned", "fee_due": device.play(.notification)
    case "en_route": device.play(.directionUp)
    case "arrived":
      device.play(.notification)
      Task {
        try? await Task.sleep(nanoseconds: 450_000_000)
        device.play(.success)
      }
    case "on_hold": device.play(.retry)
    default: device.play(.click)
    }
  }

  // MARK: - Asking for help

  /// The finger went down on SOS: start the GPS and tick while held.
  func holdStarted() {
    locator.warmUp()
    holdTicks?.cancel()
    holdTicks = Task {
      for _ in 0..<3 {
        try? await Task.sleep(nanoseconds: 380_000_000)
        if Task.isCancelled { return }
        WKInterfaceDevice.current().play(.click)
      }
    }
  }

  /// The finger came up, completed or not.
  func holdEnded() {
    holdTicks?.cancel()
    holdTicks = nil
    Task {
      try? await Task.sleep(nanoseconds: 800_000_000)
      if screen == .home { locator.coolDown() }
    }
  }

  func holdCompleted() {
    holdTicks?.cancel()
    holdTicks = nil
    WKInterfaceDevice.current().play(.start)
    pending = nil
    Task { await locate() }
  }

  private func locate() async {
    switch locator.authorization {
    case .notDetermined:
      return set(.problem(.permission))
    case .denied, .restricted:
      return set(.problem(.locationOff))
    default:
      break
    }
    guard await locator.servicesEnabled() else { return set(.problem(.locationOff)) }
    fix = nil
    placeName = nil
    set(.locating)
    Task { await refresh() }
    let reading = await locator.currentFix(timeout: 12)
    guard screen == .locating else { return }
    guard let reading, reading.isTrusted() else {
      WKInterfaceDevice.current().play(.failure)
      return set(.problem(.noFix))
    }
    fix = reading
    WKInterfaceDevice.current().play(.click)
    set(.confirm)
    let name = await locator.placeName(for: reading, lang: lang)
    if fix == reading { placeName = name }
  }

  func allowLocation() {
    Task {
      let status = await locator.requestPermission()
      if status == .authorizedWhenInUse || status == .authorizedAlways {
        await locate()
      } else {
        set(.problem(.locationOff))
      }
    }
  }

  /// "Send help here": the only step that commits a place.
  func sendHere() {
    guard let fix else { return }
    let id = (pending?.fix == fix ? pending?.clientRequestId : nil) ?? PendingRequest.newId()
    pending = PendingRequest(clientRequestId: id, fix: fix, vehicleId: nil)
    Task { await chooseCarOrSend() }
  }

  private func chooseCarOrSend() async {
    if state == nil {
      set(.sending)
      await refresh()
    }
    let cars = state?.vehicles ?? []
    if cars.isEmpty {
      pending?.vehicleId = nil
      pending?.skipVehicle = true
      await send()
    } else {
      set(.whichCar)
    }
  }

  func choose(_ car: Vehicle) {
    pending?.vehicleId = car.id
    pending?.skipVehicle = false
    Task { await send() }
  }

  func skipCar() {
    pending?.vehicleId = nil
    pending?.skipVehicle = true
    Task { await send() }
  }

  private func send() async {
    guard let request = pending else { return set(.home) }
    retry = nil
    set(.sending)
    switch await api.call("POST", "/api/sos", body: request.body()) {
    case .answered(let status, let data) where status == 200 || status == 201:
      pending = nil
      let sosId = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["sos_id"] as? String
      var finding = state ?? WatchState(
        state: "finding", canCancel: true, canRequest: false, vehicles: []
      )
      finding.state = "finding"
      finding.sosId = sosId ?? finding.sosId
      finding.jobId = nil
      finding.technician = nil
      finding.canCancel = true
      state = finding
      lastStage = "finding"
      WKInterfaceDevice.current().play(.success)
      set(.live)
      await refresh()
    case .answered(let status, let data):
      let code = refusalCode(data)
      if code == "SOS_VEHICLE_NOT_FOUND" {
        retry = .chooseCar
        return set(.problem(.failed))
      }
      if let shown = problem(forStatus: status, code: code) {
        if shown == .failed { retry = .send }
        return set(.problem(shown))
      }
      set(.problem(.busy))
      await refresh()
    case .unreachable:
      retry = .send
      set(.problem(.noConnection))
    case .signedOut:
      set(.problem(.signIn))
    }
  }

  /// The system back gesture leaves any step of asking. It never cancels a
  /// request that was sent.
  func goHome() {
    guard screen.isAsking || {
      if case .problem = screen { return true }
      return false
    }() else { return }
    pending = nil
    retry = nil
    set(.home)
    Task { await refresh() }
  }

  // MARK: - Cancel (only while can_cancel)

  func askCancel() {
    guard state?.canCancel == true else { return }
    set(.cancelAsk)
  }

  func keepRequest() { set(.live) }

  func confirmCancel() {
    Task { await cancel() }
  }

  private func cancel() async {
    guard let sosId = state?.sosId else { return set(.problem(.cancelFailed)) }
    retry = nil
    set(.cancelling)
    switch await api.call("POST", "/api/sos/\(sosId)/cancel", body: ["reason": "no_longer_needed"]) {
    case .answered(200, _):
      state = nil
      lastStage = nil
      saveGlance(nil)
      WKInterfaceDevice.current().play(.stop)
      set(.ended(cancelled: true))
    case .answered:
      set(.problem(.cancelFailed))
    case .unreachable:
      retry = .cancel
      set(.problem(.noConnection))
    case .signedOut:
      set(.problem(.signIn))
    }
  }

  // MARK: - Buttons

  /// The technician once assigned, otherwise Sanad's support line.
  var callNumber: String? { state?.technician?.phone ?? state?.supportPhone }

  var supportNumber: String? { state?.supportPhone }

  func openOnPhone() {
    let reached = store.phoneReachable
    notice = reached
    Task {
      try? await Task.sleep(nanoseconds: 2_200_000_000)
      if notice == reached { notice = nil }
    }
  }

  /// Handoff is offered while a request (or a place to fix) is on screen.
  var offersHandoff: Bool {
    switch screen {
    case .live, .cancelAsk, .confirm, .problem(.busy): return true
    default: return false
    }
  }

  func done() {
    switch screen {
    case .problem(.cancelFailed):
      set(.live)
      Task { await refresh() }
    default:
      set(.home)
      Task { await refresh() }
    }
  }

  func tryAgain() {
    guard case .problem(let p) = screen else { return }
    Task {
      switch p {
      case .signIn:
        await store.askPhone()
        await refresh()
      case .locationOff, .noFix:
        await locate()
      case .noConnection, .failed:
        switch retry {
        case .send: await send()
        case .cancel: await cancel()
        case .chooseCar:
          await refresh()
          pending?.vehicleId = nil
          pending?.skipVehicle = false
          await chooseCarOrSend()
        case .none:
          set(.home)
          await refresh()
        }
      default:
        break
      }
    }
  }

  // MARK: - Screen changes

  private func set(_ next: Screen) {
    guard next != screen else { return }
    let fasterOrSlower = next.showsRequest != screen.showsRequest
    screen = next
    if active, fasterOrSlower { startPolling(readNow: false) }
    updateSonar()
  }

  /// Searching for the customer's place or for a technician: the radar is
  /// up and the sonar keeps pinging, unbroken from one step to the next.
  var searching: Bool {
    switch screen {
    case .locating, .sending: return true
    case .live: return state?.screenState == "finding"
    default: return false
    }
  }

  private func updateSonar() {
    if active && searching {
      sonar.start()
    } else {
      sonar.stop()
    }
  }

  private func saveGlance(_ s: WatchState?) {
    let glance = Glance(
      state: s?.isRunning == true ? s!.screenState : "idle",
      etaMinutes: s?.screenState == "en_route" ? s?.etaMinutes : nil,
      technicianFirstName: s?.technician?.firstName ?? "",
      language: lang.code,
      updatedAt: Date()
    )
    GlanceStore.save(glance)
    var comparable = glance
    comparable.updatedAt = lastGlance?.updatedAt ?? glance.updatedAt
    let changed = comparable != lastGlance
    lastGlance = glance
    if changed || glance.isRunning() && Date().timeIntervalSince(lastWidgetReload) > 60 {
      lastWidgetReload = Date()
      WidgetCenter.shared.reloadAllTimelines()
    }
  }
}
