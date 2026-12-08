#if canImport(ActivityKit)
import ActivityKit
#endif
import Foundation

/// Starts, updates and ends the SOS Live Activity, and gives the server each
/// activity's push token (`POST /api/live-activities`) so it can move the
/// activity on while the app is closed. The app's own process starts them
/// (SendSOSIntent, a LiveActivityIntent, and the Flutter bridge run there).
///
/// On iOS 18 the server can also start one (push-to-start) for a job the
/// app did not open, such as a hotline call: the phone's start token goes to
/// `POST /api/live-activities/start-token`, and iOS wakes the app in the
/// background with the new activity, whose token is registered like any
/// other.
enum SOSLiveActivities {
  /// Seconds a finished activity stays on screen.
  static let dismissAfter: TimeInterval = 5 * 60

  /// The sonar ping played once when a request goes out (in the app bundle;
  /// iOS plays its default sound if the file is missing).
  static let searchSound = "sos-ping.caf"

  /// Which APNs host this build's push tokens work on. The signing profile
  /// decides that, not the build type: a profile or release build run from
  /// Xcode is still signed for development and gets sandbox tokens. An App
  /// Store or TestFlight build carries no profile and is production.
  static let apnsEnvironment: String = {
    if let url = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision"),
       let data = try? Data(contentsOf: url),
       let text = String(data: data, encoding: .isoLatin1),
       let key = text.range(of: "<key>aps-environment</key>") {
      return text[key.upperBound...].prefix(80).contains("development") ? "development" : "production"
    }
    #if DEBUG || targetEnvironment(simulator)
    return "development"
    #else
    return "production"
    #endif
  }()

  /// The widget extension draws SOS Live Activities from iOS 18, the
  /// release with the small family CarPlay uses.
  static func show(_ snap: StatusSnapshot, plate: String) {
    #if canImport(ActivityKit)
    guard #available(iOS 18.0, *) else { return }
    var state = SanadActivityAttributes.ContentState(
      stage: snap.stage.rawValue,
      firstName: snap.firstName,
      etaEpoch: snap.etaEpoch,
      vehicle: snap.vehicle
    )
    // Matched by id only: the server may have started one for another request.
    let current = Activity<SanadActivityAttributes>.activities.first {
      $0.activityState == .active && isSameRequest($0.attributes, sosId: snap.sosId, jobId: snap.jobId)
    }
    // The search clock: the one already on screen, else the saved one, else now.
    var searchIsNew = false
    if snap.stage == .finding {
      let onScreen = current.flatMap { $0.content.state.sosStage == .finding ? $0.content.state.searchEpoch : nil }
      let saved = SharedStore.status.flatMap { $0.stage == .finding ? $0.searchEpoch : nil }
      let epoch = onScreen ?? snap.searchEpoch ?? saved ?? Date().timeIntervalSince1970
      state.searchEpoch = epoch
      searchIsNew = Date().timeIntervalSince1970 - epoch < 15
    }

    if let current {
      // The truck comes only from the server: keep it while the technician is coming.
      if state.vehicle == nil, snap.stage == .onTheWay || snap.stage == .arrived {
        state.vehicle = current.content.state.vehicle
      }
      // The app only knows the minutes once it sees the technician move; until
      // then keep the server's, for the same technician and while still ahead.
      let shown = current.content.state
      if state.etaEpoch == nil, snap.stage == .onTheWay, shown.sosStage == .onTheWay,
         state.firstName == nil || state.firstName == shown.firstName,
         let eta = shown.etaEpoch, eta > Date().timeIntervalSince1970 {
        state.etaEpoch = eta
      }
      Task {
        if snap.stage.isOver {
          await current.end(
            ActivityContent(state: state, staleDate: nil),
            dismissalPolicy: .after(Date().addingTimeInterval(dismissAfter))
          )
          await forget(current.id)
        } else if current.content.state != state {
          await current.update(ActivityContent(state: state, staleDate: nil))
        }
      }
      return
    }
    guard !snap.stage.isOver, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
    do {
      let activity = try Activity.request(
        attributes: SanadActivityAttributes(
          sosId: snap.sosId ?? snap.jobId ?? "",
          plate: plate,
          jobId: snap.jobId
        ),
        content: ActivityContent(state: state, staleDate: nil),
        pushType: .token
      )
      watchToken(activity)
      // A request just sent: one ping, so a driver who is not looking knows it went out.
      if searchIsNew {
        let strings = CarStrings()
        let alert = AlertConfiguration(
          title: LocalizedStringResource(stringLiteral: strings.sosSent),
          body: LocalizedStringResource(stringLiteral: strings.finding),
          sound: .named(searchSound)
        )
        Task { await activity.update(ActivityContent(state: state, staleDate: nil), alertConfiguration: alert) }
      }
    } catch {
      // Live Activities off for Sanad, or too many running: the widget still shows the status.
    }
    #endif
  }

  /// What an active activity for this request shows; the server's pushes
  /// keep it current while the app is closed. With no ids to match, the only
  /// active one.
  static func shown(sosId: String?, jobId: String?) -> StatusSnapshot? {
    #if canImport(ActivityKit)
    guard #available(iOS 16.2, *) else { return nil }
    let active = Activity<SanadActivityAttributes>.activities.filter { $0.activityState == .active }
    let hasIds = !(sosId ?? "").isEmpty || !(jobId ?? "").isEmpty
    let match = (hasIds ? active.first { isSameRequest($0.attributes, sosId: sosId, jobId: jobId) } : nil)
      ?? (active.count == 1 ? active.first : nil)
    guard let match else { return nil }
    let state = match.content.state
    return StatusSnapshot(
      stage: state.sosStage,
      firstName: state.firstName,
      etaEpoch: state.etaEpoch,
      sosId: match.attributes.sosId,
      jobId: match.attributes.jobId,
      vehicle: state.vehicle,
      searchEpoch: state.searchEpoch
    )
    #else
    return nil
    #endif
  }

  /// At app launch, including when iOS wakes the app in the background for
  /// an activity the server started. Registers every activity's token, and
  /// this phone's start token.
  static func observe() {
    #if canImport(ActivityKit)
    guard #available(iOS 18.0, *) else { return }
    let first = locked { () -> Bool in
      defer { observing = true }
      return !observing
    }
    guard first else { return }
    resume()
    Task {
      for await activity in Activity<SanadActivityAttributes>.activityUpdates {
        adopt(activity)
      }
    }
    Task {
      for await data in Activity<SanadActivityAttributes>.pushToStartTokenUpdates {
        let token = hex(data)
        locked { startToken = token }
        await registerStartToken()
      }
    }
    #endif
  }

  /// Gives the server this phone's start token, once per token and sign-in.
  /// Also called on sign-in, since the token can arrive before it.
  static func registerStartToken() async {
    #if canImport(ActivityKit)
    let (token, sent) = locked { (startToken, startTokenSent) }
    guard let token, SharedStore.signedIn, let auth = SharedKeychain.loadToken() else { return }
    let key = "\(token)|\(auth)".hashValue
    guard key != sent else { return }
    let result = await SanadAPI.call(
      "POST",
      "/api/live-activities/start-token",
      body: ["push_token": token, "apns_environment": apnsEnvironment]
    )
    if case .answered(200, _) = result {
      locked { startTokenSent = key }
    }
    #endif
  }

  /// Signing out: ends every activity, and has the server forget them and
  /// this phone's start token, so the next person to sign in on this phone
  /// never sees this customer's jobs. Uses the sign-in being removed.
  static func signOut(_ session: SanadAPI.Session?) {
    #if canImport(ActivityKit)
    guard #available(iOS 16.2, *) else { return }
    let start = locked { () -> String? in
      startTokenSent = nil
      return startToken
    }
    let activities = Activity<SanadActivityAttributes>.activities
    Task {
      for activity in activities {
        await activity.end(nil, dismissalPolicy: .immediate)
        unwatch(activity.id)
        if let session {
          await SanadAPI.call("DELETE", "/api/live-activities/\(activity.id)", as: session)
        }
      }
      if let start, let session {
        await SanadAPI.call("DELETE", "/api/live-activities/start-token/\(start)", as: session)
      }
    }
    #endif
  }

  /// Picks up activities started earlier (by a push-woken intent, or by the
  /// server) so a token that changes while the app is running still reaches
  /// the server.
  static func resume() {
    #if canImport(ActivityKit)
    guard #available(iOS 16.2, *) else { return }
    for activity in Activity<SanadActivityAttributes>.activities where activity.activityState == .active {
      watchToken(activity)
    }
    #endif
  }

  #if canImport(ActivityKit)
  private static var watching = Set<String>()
  private static var ending = Set<String>()
  private static var observing = false
  private static var startToken: String?
  private static var startTokenSent: Int?
  private static let lock = NSLock()

  /// The lock, held only for `body`; safe to call from async code.
  private static func locked<T>(_ body: () -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return body()
  }

  private static func hex(_ data: Data) -> String {
    data.map { String(format: "%02x", $0) }.joined()
  }

  /// The SOS id and job id an activity is for (the SOS id may be the job id).
  @available(iOS 16.1, *)
  private static func ids(_ attributes: SanadActivityAttributes) -> Set<String> {
    Set([attributes.sosId, attributes.jobId ?? ""].filter { !$0.isEmpty })
  }

  /// With no ids on either side to compare, the activity is taken to be the request's.
  @available(iOS 16.1, *)
  static func isSameRequest(_ attributes: SanadActivityAttributes, sosId: String?, jobId: String?) -> Bool {
    let mine = ids(attributes)
    let theirs = Set([sosId ?? "", jobId ?? ""].filter { !$0.isEmpty })
    return mine.isEmpty || theirs.isEmpty || !mine.isDisjoint(with: theirs)
  }

  /// A new activity: the server started it, or the app did. When the app
  /// and the server both started one for the same request (the app's token
  /// had not reached the server yet), the newest stays, since only its
  /// token is sure to reach the server.
  @available(iOS 18.0, *)
  private static func adopt(_ activity: Activity<SanadActivityAttributes>) {
    let isEnding = locked { ending.contains(activity.id) }
    guard activity.activityState == .active, !isEnding else { return }
    let mine = ids(activity.attributes)
    for other in Activity<SanadActivityAttributes>.activities
    where other.id != activity.id && other.activityState == .active && !ids(other.attributes).isDisjoint(with: mine) {
      let fresh = locked { ending.insert(other.id).inserted }
      guard fresh else { continue }
      Task {
        await other.end(nil, dismissalPolicy: .immediate)
        await forget(other.id)
      }
    }
    watchToken(activity)
  }

  @available(iOS 16.2, *)
  private static func watchToken(_ activity: Activity<SanadActivityAttributes>) {
    let isNew = locked { watching.insert(activity.id).inserted }
    guard isNew else { return }
    let attributes = activity.attributes
    let jobId = attributes.jobId ?? ""
    Task {
      for await data in activity.pushTokenUpdates {
        var body: [String: Any] = [
          "activity_id": activity.id,
          "push_token": hex(data),
          "apns_environment": apnsEnvironment,
          "plate": attributes.plate,
        ]
        if !attributes.sosId.isEmpty, attributes.sosId != jobId { body["sos_id"] = attributes.sosId }
        if !jobId.isEmpty { body["job_id"] = jobId }
        _ = await SanadAPI.call("POST", "/api/live-activities", body: body)
      }
    }
  }

  private static func unwatch(_ activityId: String) {
    _ = locked { watching.remove(activityId) }
  }

  private static func forget(_ activityId: String) async {
    unwatch(activityId)
    _ = await SanadAPI.call("DELETE", "/api/live-activities/\(activityId)")
  }
  #endif
}
