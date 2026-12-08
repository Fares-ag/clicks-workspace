import AppIntents
import SwiftUI
import WidgetKit

/// What the tile shows at one moment.
struct SOSEntry: TimelineEntry {
  enum Mode {
    case setUp
    case openApp
    case ready
    /// The send button carries this state's request id and deadline.
    case armed(SharedStore.Armed)
    case status(StatusSnapshot)
    case failed
  }

  let date: Date
  let mode: Mode
  let car: CarInfo?
  let supportPhone: String
  let language: String
}

enum SOSTimeline {
  /// How long a finished request stays on the tile before Ready returns.
  static let showFinishedFor: TimeInterval = 5 * 60

  static func entries(carId: String?, refresh: Bool) async -> ([SOSEntry], TimelineReloadPolicy) {
    let now = Date()
    let car = SharedStore.car(id: carId)
    func entry(_ date: Date, _ mode: SOSEntry.Mode) -> SOSEntry {
      SOSEntry(date: date, mode: mode, car: car, supportPhone: SharedStore.supportPhone, language: SharedStore.language)
    }

    // The second tap has to be on screen inside the five seconds. Asking the
    // server first can take longer than that, so an armed button is drawn
    // from what is already saved.
    if let armed = SharedStore.armedNow(now), SharedStore.signedIn, !SharedStore.tokenExpired {
      return ([entry(now, .armed(armed)), entry(armed.until, .ready)], .after(armed.until))
    }

    if refresh, SharedStore.signedIn, !SharedStore.tokenExpired {
      let (snap, result) = await SanadAPI.status()
      if case .answered(200, _) = result { SOSEngine.store(snap) }
    }

    if !SharedStore.signedIn || SharedKeychain.loadToken() == nil {
      return ([entry(now, .setUp)], .never)
    }
    if SharedStore.tokenExpired {
      return ([entry(now, .openApp)], .after(now.addingTimeInterval(30 * 60)))
    }

    if let status = SharedStore.status {
      if !status.stage.isOver {
        var list = [entry(now, .status(status))]
        if status.stage == .onTheWay, let eta = status.eta, eta > now {
          var t = now.addingTimeInterval(60)
          while t < eta && list.count < 30 {
            list.append(entry(t, .status(status)))
            t.addTimeInterval(60)
          }
        }
        return (list, .after(now.addingTimeInterval(2 * 60)))
      }
      let until = status.updatedAt.addingTimeInterval(showFinishedFor)
      if until > now {
        return ([entry(now, .status(status)), entry(until, car == nil ? .setUp : .ready)], .after(until))
      }
    }

    if car == nil { return ([entry(now, .setUp)], .never) }

    if let failed = SharedStore.lastFailure, -failed.timeIntervalSinceNow < 60 {
      let until = failed.addingTimeInterval(60)
      return ([entry(now, .failed), entry(until, .ready)], .after(until))
    }

    if let armed = SharedStore.armedNow(now) {
      return ([entry(now, .armed(armed)), entry(armed.until, .ready)], .after(armed.until))
    }
    return ([entry(now, .ready)], .never)
  }

  static func placeholder() -> SOSEntry {
    SOSEntry(
      date: Date(),
      mode: .ready,
      car: CarInfo(id: "", name: "Land Cruiser", plate: "123456", isDefault: true),
      supportPhone: "",
      language: SharedStore.language
    )
  }
}

// MARK: Interactive widget (iOS 17+): CarPlay on iOS 26 and the Home Screen

@available(iOS 17.0, *)
struct SOSProvider: AppIntentTimelineProvider {
  func placeholder(in context: Context) -> SOSEntry { SOSTimeline.placeholder() }

  func snapshot(for configuration: SelectCarIntent, in context: Context) async -> SOSEntry {
    if context.isPreview { return SOSTimeline.placeholder() }
    return await SOSTimeline.entries(carId: configuration.car?.id, refresh: false).0.first ?? SOSTimeline.placeholder()
  }

  func timeline(for configuration: SelectCarIntent, in context: Context) async -> Timeline<SOSEntry> {
    let (list, policy) = await SOSTimeline.entries(carId: configuration.car?.id, refresh: true)
    return Timeline(entries: list, policy: policy)
  }
}

@available(iOS 17.0, *)
struct SOSWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "SanadSOS", intent: SelectCarIntent.self, provider: SOSProvider()) { entry in
      SOSWidgetView(entry: entry, interactive: true)
    }
    .configurationDisplayName("Sanad SOS")
    .description("Roadside help with two taps. Tap once, then tap again within five seconds to send.")
    .supportedFamilies([.systemSmall])
    .contentMarginsDisabled()
    // systemSmall is the size CarPlay offers on iOS 26. It is included unless
    // .carPlay is passed to disfavoredLocations, which this widget never does.
  }
}

// MARK: iOS 16: status only, a tap opens the app

struct SOSLegacyProvider: TimelineProvider {
  func placeholder(in context: Context) -> SOSEntry { SOSTimeline.placeholder() }

  func getSnapshot(in context: Context, completion: @escaping (SOSEntry) -> Void) {
    completion(SOSTimeline.placeholder())
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<SOSEntry>) -> Void) {
    Task {
      let (list, policy) = await SOSTimeline.entries(carId: nil, refresh: true)
      completion(Timeline(entries: list, policy: policy))
    }
  }
}

/// Listed only on iOS 16, where widgets cannot run intents.
struct SOSLegacyWidget: Widget {
  private static var families: [WidgetFamily] {
    if #available(iOS 17.0, *) { return [] }
    return [.systemSmall]
  }

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SanadSOSLegacy", provider: SOSLegacyProvider()) { entry in
      SOSWidgetView(entry: entry, interactive: false)
        .widgetURL(URL(string: "sanad://sos?source=widget"))
    }
    .configurationDisplayName("Sanad SOS")
    .description("Opens Sanad's SOS screen.")
    .supportedFamilies(Self.families)
  }
}

// MARK: Views

struct SOSWidgetView: View {
  let entry: SOSEntry
  let interactive: Bool

  private var strings: CarStrings { CarStrings(language: entry.language) }

  var body: some View {
    content
      .padding(12)
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      .sosBackground()
      .carLanguage(strings)
  }

  @ViewBuilder
  private var content: some View {
    switch entry.mode {
    case .setUp:
      message(strings.setUp, strings.setUpDetail, dot: SOSTheme.secondaryText)
    case .openApp:
      message(strings.openSanad, strings.brand, dot: SOSTheme.amber)
    case .failed:
      message(
        strings.notSent,
        entry.supportPhone.isEmpty ? strings.openSanad : strings.callSupport(entry.supportPhone),
        dot: SOSTheme.red
      )
    case .status(let snap):
      VStack(alignment: .leading, spacing: 6) {
        StatusLines(snapshot: snap, strings: strings, now: entry.date)
        Spacer(minLength: 0)
        // Not when the status lines already end with it (no truck known yet).
        if snap.stage == .finding || snap.stage == .onTheWay, strings.detail(snap) != strings.safety {
          Text(strings.safety)
            .font(.system(size: 12, weight: .medium))
            .foregroundColor(SOSTheme.secondaryText)
            .lineLimit(2)
            .minimumScaleFactor(0.7)
        }
      }
    case .ready:
      sosButton(armed: nil)
    case .armed(let armed):
      sosButton(armed: armed)
    }
  }

  private func message(_ title: String, _ detail: String, dot: Color) -> some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 6) {
        Circle().fill(dot).frame(width: 10, height: 10)
        Text(title)
          .font(.system(size: 17, weight: .bold))
          .foregroundColor(.white)
          .lineLimit(2)
          .minimumScaleFactor(0.7)
      }
      Text(detail)
        .font(.system(size: 13, weight: .medium))
        .foregroundColor(SOSTheme.secondaryText)
        .lineLimit(4)
        .minimumScaleFactor(0.7)
      Spacer(minLength: 0)
    }
  }

  @ViewBuilder
  private func sosButton(armed: SharedStore.Armed?) -> some View {
    let carId = armed?.carId ?? entry.car?.id ?? ""
    VStack(spacing: 6) {
      if #available(iOS 17.0, *), interactive {
        if let armed {
          Button(intent: SendSOSFromWidgetIntent(
            carId: carId,
            requestId: armed.requestId,
            armedUntil: armed.until
          )) { circle(armed: true) }
            .buttonStyle(.plain)
        } else {
          Button(intent: ArmSOSIntent(carId: carId)) { circle(armed: false) }
            .buttonStyle(.plain)
        }
      } else {
        circle(armed: false)
      }
      if let armed {
        Text(strings.tapAgain)
          .font(.system(size: 12, weight: .bold))
          .foregroundColor(.white)
          .multilineTextAlignment(.center)
          .lineLimit(2)
          .minimumScaleFactor(0.7)
        Text(timerInterval: entry.date...max(entry.date, armed.until), countsDown: true)
          .font(.system(size: 12, weight: .semibold).monospacedDigit())
          .foregroundColor(SOSTheme.amber)
          .multilineTextAlignment(.center)
      } else {
        Text(strings.roadsideHelp)
          .font(.system(size: 13, weight: .bold))
          .foregroundColor(.white)
          .lineLimit(1)
          .minimumScaleFactor(0.7)
        Text(strings.digits(entry.car?.line ?? ""))
          .font(.system(size: 11, weight: .medium))
          .foregroundColor(SOSTheme.secondaryText)
          .lineLimit(1)
          .minimumScaleFactor(0.6)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  private func circle(armed: Bool) -> some View {
    ZStack {
      Circle()
        .fill(SOSTheme.red)
      if armed {
        Circle()
          .stroke(Color.white, lineWidth: 4)
          .padding(3)
      }
      Text(strings.sos)
        .font(.system(size: armed ? 26 : 30, weight: .heavy))
        .foregroundColor(.white)
    }
    .frame(width: armed ? 64 : 78, height: armed ? 64 : 78)
    .accessibilityLabel(armed ? strings.tapAgain : "\(strings.sos), \(strings.roadsideHelp)")
  }
}
