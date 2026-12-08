import SwiftUI

/// The car look: dark, big type, one action per screen.
enum SOSTheme {
  static let red = Color(red: 0xD9 / 255, green: 0x2D / 255, blue: 0x20 / 255)
  static let amber = Color(red: 0xF5 / 255, green: 0xA5 / 255, blue: 0x24 / 255)
  static let blue = Color(red: 0x4C / 255, green: 0x9E / 255, blue: 0xFF / 255)
  static let green = Color(red: 0x34 / 255, green: 0xC7 / 255, blue: 0x59 / 255)
  static let background = Color(red: 0.07, green: 0.07, blue: 0.08)
  static let secondaryText = Color.white.opacity(0.72)
  /// How long the search ring takes to fill: the usual wait for a technician.
  static let searchWindow: TimeInterval = 3 * 60

  static func color(_ stage: SOSStage) -> Color {
    switch stage {
    case .finding, .actionNeeded: return amber
    case .onTheWay: return blue
    case .arrived, .done: return green
    case .cancelled, .closed: return secondaryText
    }
  }
}

extension View {
  /// The customer's app language decides the words, digits and direction.
  func carLanguage(_ strings: CarStrings) -> some View {
    environment(\.layoutDirection, strings.layoutRightToLeft ? .rightToLeft : .leftToRight)
      .environment(\.locale, strings.locale)
  }

  @ViewBuilder
  func sosBackground() -> some View {
    if #available(iOS 17.0, *) {
      containerBackground(SOSTheme.background, for: .widget)
    } else {
      background(SOSTheme.background)
    }
  }
}

/// A dot plus words: the stage is never shown by colour alone.
struct StatusLines: View {
  let snapshot: StatusSnapshot
  let strings: CarStrings
  var now: Date = Date()
  var compact = false
  /// The Live Activity went stale: no update reached it past its stale date.
  var stale = false

  var body: some View {
    VStack(alignment: .leading, spacing: compact ? 2 : 4) {
      HStack(spacing: 6) {
        marker
        Text(headline)
          .font(.system(size: compact ? 15 : 17, weight: .bold))
          .foregroundColor(.white)
          .lineLimit(2)
          .minimumScaleFactor(0.7)
      }
      detail
        .font(.system(size: compact ? 12 : 14, weight: .medium).monospacedDigit())
        .foregroundColor(SOSTheme.secondaryText)
        .lineLimit(compact ? 2 : 3)
        .minimumScaleFactor(0.7)
    }
  }

  /// When the search began, while it is still running and the card is current.
  private var searchStart: Date? { stale ? nil : snapshot.searchStart }

  /// While finding: a ring that fills over the usual search time. The system
  /// draws it moving, with no update from the app or the server. Otherwise
  /// the stage's dot.
  @ViewBuilder
  private var marker: some View {
    if let start = searchStart {
      ProgressView(
        timerInterval: start...start.addingTimeInterval(SOSTheme.searchWindow),
        countsDown: false,
        label: { EmptyView() },
        currentValueLabel: { EmptyView() }
      )
      .progressViewStyle(.circular)
      .tint(SOSTheme.amber)
      .frame(width: compact ? 18 : 20, height: compact ? 18 : 20)
      .accessibilityHidden(true)
    } else {
      Circle()
        .fill(SOSTheme.color(snapshot.stage))
        .frame(width: compact ? 8 : 10, height: compact ? 8 : 10)
    }
  }

  /// While finding: "Searching · 0:42", a clock the system keeps ticking.
  private var detail: Text {
    if stale { return Text(strings.openWhenParked) }
    if let start = searchStart, !snapshot.noGps {
      return Text("\(strings.searching) · \(start, style: .timer)")
    }
    return Text(strings.detail(snapshot))
  }

  private var headline: String {
    if stale { return strings.notUpdating }
    let text = strings.headline(snapshot)
    if snapshot.stage == .onTheWay, let minutes = minutesAway {
      return "\(text) · \(strings.minutes(minutes))"
    }
    return text
  }

  private var minutesAway: Int? {
    guard let eta = snapshot.eta else { return nil }
    return max(1, Int((eta.timeIntervalSince(now) / 60).rounded(.up)))
  }
}
