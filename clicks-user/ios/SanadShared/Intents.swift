import AppIntents
import Foundation
#if canImport(WidgetKit)
import WidgetKit
#endif

// MARK: Car

@available(iOS 16.0, *)
struct CarEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Car"
  static var defaultQuery = CarQuery()

  var id: String
  var name: String
  var plate: String

  init(_ car: CarInfo) {
    id = car.id
    name = car.name
    plate = car.plate
  }

  var line: String { CarInfo(id: id, name: name, plate: plate, isDefault: false).line }

  var displayRepresentation: DisplayRepresentation {
    DisplayRepresentation(title: "\(name)", subtitle: "\(plate)")
  }
}

@available(iOS 16.0, *)
struct CarQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [CarEntity] {
    SharedStore.cars.filter { identifiers.contains($0.id) }.map(CarEntity.init)
  }

  func suggestedEntities() async throws -> [CarEntity] {
    SharedStore.cars.map(CarEntity.init)
  }

  func defaultResult() async -> CarEntity? {
    SharedStore.defaultCar.map(CarEntity.init)
  }
}

// MARK: Problem

@available(iOS 16.0, *)
enum SOSIssue: String, AppEnum {
  case flatTyre = "flat_tyre"
  case battery
  case outOfFuel = "out_of_fuel"
  case accident
  case notSure = "not_sure"

  static var typeDisplayRepresentation: TypeDisplayRepresentation = "Problem"
  static var caseDisplayRepresentations: [SOSIssue: DisplayRepresentation] = [
    .flatTyre: "Flat tyre",
    .battery: "Battery",
    .outOfFuel: "Out of fuel",
    .accident: "Accident",
    .notSure: "Not sure",
  ]
}

// MARK: Widget configuration

@available(iOS 17.0, *)
struct SelectCarIntent: WidgetConfigurationIntent {
  static var title: LocalizedStringResource = "Choose car"
  static var description = IntentDescription("The car the SOS button sends for.")

  @Parameter(title: "Car")
  var car: CarEntity?

  init() {}
}

// MARK: Two taps on the widget

/// First tap: arms the button for five seconds.
@available(iOS 17.0, *)
struct ArmSOSIntent: AppIntent {
  static var title: LocalizedStringResource = "Get SOS ready"
  static var isDiscoverable: Bool = false

  @Parameter(title: "Car")
  var carId: String

  init() { carId = "" }
  init(carId: String) { self.carId = carId }

  func perform() async throws -> some IntentResult {
    SharedStore.armed = SharedStore.Armed(
      until: Date().addingTimeInterval(5),
      requestId: SharedStore.newRequestId(prefix: "car"),
      carId: carId.isEmpty ? nil : carId
    )
    SOSEngine.reloadWidgets()
    return .result()
  }
}

/// Second tap: sends, only while armed. A LiveActivityIntent so it runs in
/// the app's process, which may start the Live Activity.
///
/// The armed button carries its own request id and deadline. This runs in
/// the app, which may first have to launch (eating into the five seconds),
/// and the armed state saved in the App Group was written by the widget's
/// process, so it may not be current here yet. Neither may turn a second
/// tap made in time into nothing.
@available(iOS 17.0, *)
struct SendSOSFromWidgetIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Send SOS from the widget"
  static var isDiscoverable: Bool = false

  /// Time allowed past the deadline for the app to launch and run this.
  /// The send button is only drawn while armed, so this does not widen
  /// what the driver can tap.
  static let launchGrace: TimeInterval = 10

  @Parameter(title: "Car")
  var carId: String

  @Parameter(title: "Request")
  var requestId: String

  /// When the armed button stops taking the second tap (Unix seconds).
  @Parameter(title: "Armed until")
  var armedUntil: Double

  init() {
    carId = ""
    requestId = ""
    armedUntil = 0
  }

  init(carId: String, requestId: String, armedUntil: Date) {
    self.carId = carId
    self.requestId = requestId
    self.armedUntil = armedUntil.timeIntervalSince1970
  }

  /// The request id this tap sends, or nil when the tap came too late. A
  /// button drawn by an older version has no deadline of its own and falls
  /// back to the saved state.
  static func requestToSend(
    requestId: String,
    armedUntil: Double,
    saved: SharedStore.Armed?,
    now: Date = Date()
  ) -> String? {
    let id: String
    let deadline: Date
    if !requestId.isEmpty, armedUntil > 0 {
      id = requestId
      deadline = Date(timeIntervalSince1970: armedUntil)
    } else if let saved {
      id = saved.requestId
      deadline = saved.until
    } else {
      return nil
    }
    return now <= deadline.addingTimeInterval(launchGrace) ? id : nil
  }

  func perform() async throws -> some IntentResult {
    let saved = SharedStore.armed
    SharedStore.armed = nil
    guard let id = Self.requestToSend(requestId: requestId, armedUntil: armedUntil, saved: saved) else {
      SOSEngine.reloadWidgets()
      return .result()
    }
    let outcome = await SOSEngine.send(
      carId: carId.isEmpty ? saved?.carId : carId,
      issue: nil,
      source: .carplayWidget,
      requestId: id
    )
    if case .failed = outcome { SharedStore.lastFailure = Date() }
    SOSEngine.reloadWidgets()
    return .result()
  }
}

// MARK: Siri and Shortcuts

@available(iOS 16.0, *)
struct SendSOSIntent: AppIntent {
  static var title: LocalizedStringResource = "Send Sanad SOS"
  static var description = IntentDescription("Asks Sanad for roadside help at your current location.")

  @Parameter(title: "Car")
  var car: CarEntity?

  @Parameter(title: "Problem")
  var issue: SOSIssue?

  init() {}

  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard SharedStore.signedIn, SharedKeychain.loadToken() != nil else {
      return .result(dialog: "Open Sanad on your iPhone to set up SOS.")
    }
    let cars = SharedStore.cars
    guard !cars.isEmpty else {
      return .result(dialog: "Open Sanad on your iPhone and add your car.")
    }

    if let open = await SOSEngine.openRequest() {
      return .result(dialog: Self.statusDialog(open))
    }

    var chosen = car
    if chosen == nil {
      if cars.count > 1 {
        chosen = try await $car.requestValue("Which car?")
      } else {
        chosen = CarEntity(cars[0])
      }
    }
    guard let chosen else {
      return .result(dialog: "Open Sanad on your iPhone and add your car.")
    }

    let question: IntentDialog = "Send a Sanad SOS for your \(chosen.line) at your current location?"
    if #available(iOS 26.0, *) {
      try await requestConfirmation(actionName: .send, dialog: question)
    } else if #available(iOS 18.0, *) {
      try await requestConfirmation(actionName: .continue, dialog: question)
    } else {
      try await requestConfirmation(result: .result(dialog: question), confirmationActionName: .continue)
    }

    let problem: SOSIssue
    if let issue {
      problem = issue
    } else {
      problem = try await $issue.requestValue("What's wrong?")
    }

    let outcome = await SOSEngine.send(
      carId: chosen.id,
      issue: problem.rawValue,
      source: .siri,
      requestId: SharedStore.newRequestId(prefix: "siri")
    )
    switch outcome {
    case .sent(let snap):
      if snap.noGps {
        return .result(dialog: "Done. Sanad has your SOS but not your location, so Sanad will call you. Turn on your hazard lights and stay somewhere safe.")
      }
      return .result(dialog: "Done. Sanad has your SOS. Turn on your hazard lights and stay somewhere safe.")
    case .alreadyOpen(let snap):
      return .result(dialog: Self.statusDialog(snap))
    case .signedOut:
      return .result(dialog: "Open Sanad on your iPhone to set up SOS.")
    case .noCar:
      return .result(dialog: "Open Sanad on your iPhone and add your car.")
    case .failed:
      let phone = SharedStore.supportPhone
      if phone.isEmpty {
        return .result(dialog: "Sorry, the SOS didn't go through. Open Sanad on your iPhone.")
      }
      return .result(dialog: "Sorry, the SOS didn't go through. Call Sanad on \(phone).")
    }
  }

  static func statusDialog(_ s: StatusSnapshot) -> IntentDialog {
    let name = s.firstName ?? ""
    switch s.stage {
    case .onTheWay:
      if let eta = s.eta, !name.isEmpty {
        let minutes = max(1, Int((eta.timeIntervalSinceNow / 60).rounded()))
        return "\(name) is on the way, about \(minutes) minutes away."
      }
      return name.isEmpty ? "Your technician is on the way." : "\(name) is on the way."
    case .arrived:
      return name.isEmpty ? "Your technician has arrived." : "\(name) has arrived."
    case .actionNeeded:
      return "Your SOS is open. Finish on your iPhone when you're parked."
    case .finding, .done, .cancelled, .closed:
      return "You already have an SOS open. Sanad is finding a technician."
    }
  }
}

/// On iOS 17 and later Siri runs this in the app, which is what starts the
/// Live Activity the CarPlay Dashboard shows. iOS 16 keeps the plain intent.
@available(iOS 17.0, *)
extension SendSOSIntent: LiveActivityIntent {}

// MARK: Open the app's SOS screen

/// The control and the Action button: opens Sanad on its SOS screen with
/// the car and the location filled in, one tap from sending.
@available(iOS 16.0, *)
struct OpenSOSIntent: AppIntent {
  static var title: LocalizedStringResource = "Open Sanad SOS"
  static var description = IntentDescription("Opens Sanad ready to send an SOS.")
  static var openAppWhenRun: Bool = true

  init() {}

  func perform() async throws -> some IntentResult {
    SharedStore.pendingOpenSOS = Date()
    return .result()
  }
}

// MARK: Where is my technician

/// "Hey Siri, where's my Sanad technician?": who is coming, how many
/// minutes away and, once they are there, which truck to look for. Hands
/// free, so it works while driving and in CarPlay. Asks the server, and
/// takes the minutes and the truck from the Live Activity.
@available(iOS 16.0, *)
struct SOSStatusIntent: AppIntent {
  static var title: LocalizedStringResource = "Where's my Sanad technician?"
  static var description = IntentDescription("Tells you who is coming to help and how far away they are.")

  init() {}

  func perform() async throws -> some IntentResult & ProvidesDialog {
    guard SharedStore.signedIn, SharedKeychain.loadToken() != nil else {
      return .result(dialog: "Open Sanad on your iPhone to set up SOS.")
    }
    guard let snap = await SOSEngine.whereIsHelp() else {
      return .result(dialog: "You don't have a Sanad request open right now.")
    }
    return .result(dialog: Self.dialog(snap))
  }

  static func dialog(_ s: StatusSnapshot, now: Date = Date()) -> IntentDialog {
    let name = s.firstName ?? ""
    switch s.stage {
    case .finding:
      return s.noGps
        ? "Sanad is finding a technician and will call you for your location."
        : "Sanad is finding a technician for you. Keep your hazard lights on."
    case .onTheWay:
      // An ETA well in the past says nothing: they should be there any moment.
      guard let minutes = minutesAway(s, now: now) else {
        return name.isEmpty ? "Your technician is on the way." : "\(name) is on the way."
      }
      if minutes == 1 {
        return name.isEmpty ? "Your technician is about a minute away." : "\(name) is about a minute away."
      }
      return name.isEmpty
        ? "Your technician is about \(minutes) minutes away."
        : "\(name) is on the way, about \(minutes) minutes away."
    case .arrived:
      if let truck = truck(s.vehicle) {
        return name.isEmpty
          ? "Your technician has arrived. Look for the \(truck.name), plate \(truck.plate)."
          : "\(name) has arrived. Look for the \(truck.name), plate \(truck.plate)."
      }
      return name.isEmpty ? "Your technician has arrived." : "\(name) has arrived."
    case .actionNeeded:
      return "Your SOS is open. Finish on your iPhone when you're parked."
    case .done, .cancelled, .closed:
      return "You don't have a Sanad request open right now."
    }
  }

  static func minutesAway(_ s: StatusSnapshot, now: Date = Date()) -> Int? {
    guard let eta = s.eta, eta.timeIntervalSince(now) > -60 else { return nil }
    return max(1, Int((eta.timeIntervalSince(now) / 60).rounded(.up)))
  }

  /// "Toyota Hilux · 12345" (the server's form) as its name and plate.
  static func truck(_ vehicle: String?) -> (name: String, plate: String)? {
    let parts = (vehicle ?? "").components(separatedBy: " · ").map { $0.trimmingCharacters(in: .whitespaces) }
    guard parts.count == 2, !parts[0].isEmpty, !parts[1].isEmpty else { return nil }
    return (parts[0], parts[1])
  }
}
