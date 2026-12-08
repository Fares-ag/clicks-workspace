import MapKit
import SwiftUI

struct WatchRootView: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.scenePhase) private var scenePhase

  var body: some View {
    NavigationStack {
      GeometryReader { geo in
        ZStack {
          Color.black.ignoresSafeArea()
          screen
          if let reached = vm.notice {
            NoticeScreen(reached: reached)
          }
        }
        .environment(\.units, Units(content: geo.size, safe: geo.safeAreaInsets))
        .environment(\.layoutDirection, vm.lang.arabic ? .rightToLeft : .leftToRight)
      }
      // The bottom inset only keeps clear of the display's rounded corners;
      // centred buttons fit there, and the screens need the height.
      .ignoresSafeArea(.container, edges: .bottom)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { header }
      }
    }
    .environment(\.lang, vm.lang)
    .environment(\.locale, vm.lang.locale)
    // The toolbar keeps the watch's own direction so the brand never lands
    // on the clock; only the screens below it follow the app language.
    .gesture(backSwipe)
    .userActivity("com.roya.clicksUser.request", isActive: vm.offersHandoff) { activity in
      activity.title = vm.lang.s("app_name")
      activity.isEligibleForHandoff = true
    }
    // Wrist down (inactive) keeps the radar, sonar and status reads going;
    // only leaving the app stops them.
    .onChange(of: scenePhase, initial: true) { _, phase in
      switch phase {
      case .active: vm.becameActive()
      case .background: vm.becameInactive()
      default: break
      }
    }
  }

  /// Top-leading, level with the clock: the brand, or on the confirm screen
  /// the "Fix on phone" chip.
  @ViewBuilder private var header: some View {
    if vm.notice != nil || vm.screen == .loading {
      EmptyView()
    } else if vm.screen == .confirm {
      MapChip(text: vm.lang.s("fix_on_phone")) { vm.openOnPhone() }
    } else if vm.offline {
      OfflineLine()
    } else {
      BrandLine()
    }
  }

  @ViewBuilder private var screen: some View {
    // One radar for every searching step, so the sweep never restarts.
    if let radar {
      radar
    } else {
      step
    }
  }

  private var radar: RadarScreen? {
    let l = vm.lang
    switch vm.screen {
    case .locating:
      return RadarScreen(mark: .gps, title: l.s("locating_title"), body: l.s("locating_body"))
    case .sending:
      return RadarScreen(mark: .dot, title: l.s("sending"), body: nil)
    case .cancelling:
      return RadarScreen(mark: .dot, title: l.s("cancelling"), body: nil)
    case .live where (vm.state?.screenState ?? "finding") == "finding":
      return RadarScreen(mark: .dot, title: l.s("finding_title"), body: nil, cancel: vm.state?.canCancel == true)
    default:
      return nil
    }
  }

  @ViewBuilder private var step: some View {
    switch vm.screen {
    case .loading:
      Color.black
    case .home:
      HomeScreen()
    case .confirm:
      ConfirmScreen()
    case .whichCar:
      WhichCarScreen()
    case .live:
      LiveScreen()
    case .cancelAsk:
      CancelAskScreen()
    case .locating, .sending, .cancelling:
      EmptyView()
    case .ended(let cancelled):
      EndedScreen(cancelled: cancelled)
    case .problem(let problem):
      ProblemScreen(problem: problem)
    }
  }

  /// A swipe from the leading edge leaves any step of asking (never a sent
  /// request).
  private var backSwipe: some Gesture {
    DragGesture(minimumDistance: 20)
      .onEnded { drag in
        let fromEdge = vm.lang.arabic ? drag.startLocation.x > 150 : drag.startLocation.x < 30
        let distance = vm.lang.arabic ? -drag.translation.width : drag.translation.width
        if fromEdge, distance > 50, abs(drag.translation.height) < 60 { vm.goHome() }
      }
  }
}

// MARK: - Home and holding

private struct HomeScreen: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.units) private var units
  @State private var progress: CGFloat = 0
  @State private var held = false

  var body: some View {
    let label = units.type(10.5) * 1.6
    let d = min(units.size.width * 0.56, (units.size.height - label - units(6)) / 1.34)
    ZStack {
      ScreenGlow(centerY: 0.5, strength: 0.5)
      VStack(spacing: units(4)) {
        Spacer(minLength: 0)
        SosButton(diameter: d, progress: progress, held: held)
          .contentShape(Circle())
          .onLongPressGesture(minimumDuration: 1.4, maximumDistance: 30) {
            held = false
            progress = 0
            vm.holdCompleted()
          } onPressingChanged: { pressing in
            if pressing {
              vm.holdStarted()
              withAnimation(.easeOut(duration: 0.28)) { held = true }
              withAnimation(.linear(duration: 1.4)) { progress = 1 }
            } else {
              vm.holdEnded()
              withAnimation(.easeOut(duration: 0.18)) { held = false }
              withAnimation(.linear(duration: 0.18)) { progress = 0 }
            }
          }
          .accessibilityElement(children: .ignore)
          .accessibilityLabel("SOS")
          .accessibilityHint(vm.lang.s("hold_for_help"))
          .accessibilityAddTraits(.isButton)
          .accessibilityAction { vm.holdCompleted() }
        Words(
          text: vm.lang.s(held ? "keep_holding" : "hold_for_help"),
          size: 10.5, weight: .medium, color: Palette.wordsSoft
        )
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity)
    }
  }
}

// MARK: - Locating, sending, finding

private struct RadarScreen: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.units) private var units
  let mark: Radar.Mark
  let title: String
  let body_: String?
  var cancel: Bool = false

  init(mark: Radar.Mark, title: String, body: String?, cancel: Bool = false) {
    self.mark = mark
    self.title = title
    body_ = body
    self.cancel = cancel
  }

  var body: some View {
    let below = units.type(12) * 1.4 + (cancel ? units.tap : units.type(9.5) * 1.4) + units(10)
    let size = min(units.size.width * 0.66, units.size.height - below)
    VStack(spacing: units(3)) {
      Spacer(minLength: 0)
      Radar(mark: mark, size: size)
      Words(text: title, size: 12, weight: .semibold)
        .padding(.top, units(4))
      if let body_ {
        Words(text: body_, size: 9.5, weight: .regular, color: Palette.wordsQuiet)
      }
      if cancel {
        Pill(text: vm.lang.s("cancel")) { vm.askCancel() }
          .padding(.top, units(3))
      }
      Spacer(minLength: 0)
    }
    .padding(.horizontal, units(8))
    .frame(maxWidth: .infinity)
  }
}

// MARK: - Confirm place

private struct ConfirmScreen: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.units) private var units

  var body: some View {
    let pointY = units.safeTop + units.size.height * 0.24
    VStack(spacing: units(2)) {
      Spacer(minLength: 0)
      Words(text: vm.placeName ?? vm.lang.s("your_location"), size: 13, weight: .semibold)
      if let fix = vm.fix {
        Words(
          text: vm.lang.f("accurate_to", vm.lang.num(Int(fix.accuracy.rounded()))),
          size: 9.5, weight: .regular, color: Palette.wordsQuiet
        )
      }
      BottomButton(text: vm.lang.s("send_help_here"), icon: .check) { vm.sendHere() }
        .padding(.top, units(5))
        // Keeps the capsule's ends clear of the display's rounded corners.
        .padding(.horizontal, units(6))
        .padding(.bottom, units(8))
    }
    .padding(.horizontal, units(6))
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background {
      ZStack {
        if let fix = vm.fix {
          PlaceMap(fix: fix, pointY: pointY, screen: units.screen)
        }
        LinearGradient(
          stops: [
            .init(color: .clear, location: 0.40),
            .init(color: .black.opacity(0.9), location: 0.62),
            .init(color: .black, location: 0.72),
          ],
          startPoint: .top, endPoint: .bottom
        )
        PinMark(pointY: pointY, screen: units.screen)
      }
      .frame(width: units.screen.width, height: units.screen.height)
      .position(x: units.size.width / 2, y: units.screen.height / 2 - units.safeTop)
      .allowsHitTesting(false)
    }
  }
}

/// The red pin with its accuracy circle, its tip on the confirmed point.
private struct PinMark: View {
  @Environment(\.units) private var units
  let pointY: CGFloat
  let screen: CGSize

  var body: some View {
    let pin = units(32)
    ZStack {
      Circle()
        .fill(Palette.redBright.opacity(0.2))
        .overlay(Circle().stroke(Palette.redBright.opacity(0.55), lineWidth: 1))
        .frame(width: units(56), height: units(56))
        .position(x: screen.width / 2, y: pointY)
      ZStack {
        IconView(icon: .pin, size: pin, color: Palette.mapPin)
          .shadow(color: .black.opacity(0.5), radius: 3, y: 2)
        Circle().fill(.white).frame(width: pin * 0.24, height: pin * 0.24)
          .offset(y: -pin * (12 - 9) / 24)
      }
      // The pin's tip is at 22/24 of the icon's height.
      .position(x: screen.width / 2, y: pointY - pin * (22.0 / 24 - 0.5))
    }
    .frame(width: screen.width, height: screen.height)
    .allowsHitTesting(false)
  }
}

/// Apple's dark map, flat, no points of interest, not interactive. The
/// confirmed point sits at [pointY], above the middle.
private struct PlaceMap: View {
  let fix: Fix
  let pointY: CGFloat
  let screen: CGSize

  var body: some View {
    let height = 2 * max(pointY, screen.height - pointY)
    Map(
      initialPosition: .camera(MapCamera(centerCoordinate: fix.coordinate, distance: 700)),
      interactionModes: []
    )
    .mapStyle(.standard(elevation: .flat, pointsOfInterest: .excludingAll))
    .environment(\.colorScheme, .dark)
    .allowsHitTesting(false)
    .frame(width: screen.width, height: height)
    .position(x: screen.width / 2, y: pointY)
    .frame(width: screen.width, height: screen.height)
    .clipped()
  }
}

// MARK: - Which car?

private struct WhichCarScreen: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.units) private var units

  var body: some View {
    ScrollView {
      VStack(spacing: units(6)) {
        Words(text: vm.lang.s("which_car"), size: 12, weight: .semibold)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, units(4))
          .padding(.bottom, units(2))
        ForEach(vm.state?.vehicles ?? []) { car in
          Button { vm.choose(car) } label: { CarRow(car: car) }
            .buttonStyle(PressStyle())
        }
        Button { vm.skipCar() } label: { SkipCarRow() }
          .buttonStyle(PressStyle())
          .padding(.top, units(2))
      }
      .padding(.horizontal, units(4))
      .padding(.bottom, units(10))
    }
    .scrollIndicators(.hidden)
  }
}

private struct CarRow: View {
  @Environment(\.units) private var units
  let car: Vehicle

  var body: some View {
    HStack(spacing: units(8)) {
      IconView(icon: .car, size: units(16), color: Palette.accent)
        .frame(width: units(28), height: units(28))
        .background(Circle().fill(Palette.darkButton))
      VStack(alignment: .leading, spacing: 1) {
        Words(text: car.name, size: 10.5, weight: .semibold, alignment: .leading)
        Words(text: car.plate, size: 9, weight: .regular, color: Palette.wordsQuiet, latin: true, alignment: .leading)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .padding(.horizontal, units(10))
    .frame(minHeight: units.tap + units(8))
    .background(RoundedRectangle(cornerRadius: units(18), style: .continuous).fill(Palette.listRow))
  }
}

/// Send without a car when none is right or the customer is unsure.
private struct SkipCarRow: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.units) private var units

  var body: some View {
    Words(text: vm.lang.s("skip_vehicle"), size: 10.5, weight: .semibold, color: Palette.accent)
      .frame(maxWidth: .infinity)
      .frame(minHeight: units.tap)
      .background(
        RoundedRectangle(cornerRadius: units(18), style: .continuous)
          .stroke(Palette.accent.opacity(0.45), lineWidth: 1)
      )
  }
}

// MARK: - The running request

private struct LiveScreen: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.openURL) private var openURL
  @Environment(\.units) private var units

  var body: some View {
    let s = vm.state
    let first = s?.technician?.firstName ?? ""
    switch s?.screenState ?? "finding" {
    case "finding":
      RadarScreen(mark: .dot, title: vm.lang.s("finding_title"), body: nil, cancel: s?.canCancel == true)
    case "fee_due":
      MessageLayout(icon: .card, title: vm.lang.s("pay_title"), body_: vm.lang.f("pay_body", feeText)) {
        Pill(text: vm.lang.s("open_on_phone"), icon: .phone, red: true) { vm.openOnPhone() }
      }
    case "assigned":
      StatusLayout(glow: 0.42, title: s?.technician?.name ?? vm.lang.s("your_technician"),
                   line: vm.lang.s("your_technician"), call: call, open: vm.openOnPhone) {
        StatusDisc(red: true, diameter: units.disc) {
          Words(text: Self.initials(s?.technician?.name ?? ""), size: 15, weight: .semibold, latin: true)
        }
      }
    case "en_route":
      OnTheWay(
        minutes: s?.etaMinutes, firstMinutes: vm.firstEta,
        line: first.isEmpty ? vm.lang.s("coming") : vm.lang.f("coming_named", first),
        call: call
      )
    case "arrived":
      StatusLayout(glow: 0.42, ring: 1, title: first.isEmpty ? vm.lang.s("arrived") : vm.lang.f("arrived_named", first),
                   titleSize: 13.5, line: vm.lang.s("at_your_location"), call: call, open: vm.openOnPhone) {
        StatusDisc(red: true, diameter: units.disc) { IconView(icon: .pin, size: units.discIcon) }
      }
    case "on_hold":
      StatusLayout(glow: 0.30, title: vm.lang.s("on_hold_title"), line: vm.lang.s("on_hold_body"), lines: 2,
                   call: call, open: vm.openOnPhone) {
        StatusDisc(red: false, diameter: units.disc) { IconView(icon: .pause, size: units.discIcon, color: Palette.accent) }
      }
    default:
      StatusLayout(glow: 0.42, title: vm.lang.s("in_progress_title"),
                   line: first.isEmpty ? vm.lang.s("working") : vm.lang.f("working_named", first), lines: 2,
                   call: call, open: vm.openOnPhone) {
        StatusDisc(red: true, diameter: units.disc) { IconView(icon: .wrench, size: units.discIcon) }
      }
    }
  }

  private var feeText: String {
    let amount = vm.state?.feeAmount ?? 0
    let digits = amount == amount.rounded() ? vm.lang.num(Int(amount)) : String(format: "%.2f", amount)
    return "\(vm.state?.feeCurrency ?? "QAR") \(digits)"
  }

  private func call() {
    guard let number = vm.callNumber, let url = URL(string: "tel:\(number.filter { !$0.isWhitespace })") else { return }
    openURL(url)
  }

  /// First letters of the first two names, skipping "Al".
  static func initials(_ name: String) -> String {
    let words = name
      .split(whereSeparator: { $0 == " " })
      .map { word -> Substring in
        for prefix in ["Al-", "al-", "El-", "el-", "ال"] where word.hasPrefix(prefix) && word.count > prefix.count {
          return word.dropFirst(prefix.count)
        }
        return word
      }
      .filter { !["al", "el"].contains($0.lowercased()) }
    return words.prefix(2).compactMap { $0.first.map { String($0).uppercased() } }.joined()
  }
}

/// Disc (or number), title, second line, then the two round buttons at the
/// foot of the display.
private struct StatusLayout<Head: View>: View {
  @Environment(\.units) private var units
  let glow: Double
  var ring: CGFloat?
  let title: String
  var titleSize: CGFloat = 12.5
  let line: String
  var lines = 1
  let call: () -> Void
  let open: () -> Void
  @ViewBuilder let head: () -> Head

  var body: some View {
    ZStack {
      ScreenGlow(centerY: 0.32, strength: glow)
      if let ring { DisplayRing(fill: ring) }
      VStack(spacing: 0) {
        Spacer(minLength: 0)
        head()
        Words(text: title, size: titleSize, weight: .semibold)
          .padding(.top, units(lines > 1 ? 6 : 9))
        Words(text: line, size: 9.5, weight: .regular, color: Palette.wordsQuiet, lines: lines)
          .layoutPriority(1)
          .padding(.top, units(2))
        Spacer(minLength: units(lines > 1 ? 4 : 8))
        RoundButtons(onCall: call, onOpen: open)
          .padding(.bottom, units(12))
      }
      .padding(.horizontal, units(12))
      .frame(maxWidth: .infinity)
    }
  }
}

// MARK: - On the way

private struct OnTheWay: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.units) private var units
  let minutes: Int?
  let firstMinutes: Int?
  let line: String
  let call: () -> Void

  var body: some View {
    ZStack {
      ScreenGlow(centerY: 0.32, strength: 0.42)
      DisplayRing(fill: ringFill)
      VStack(spacing: 0) {
        Spacer(minLength: 0)
        if let minutes {
          Words(text: vm.lang.s("on_the_way"), size: 10, weight: .medium, color: Palette.wordsSoft)
          HStack(alignment: .lastTextBaseline, spacing: units(4)) {
            Text(vm.lang.num(minutes))
              .font(.custom("Poppins-Bold", fixedSize: units.type(44)))
              .foregroundStyle(.white)
              .monospacedDigit()
              .contentTransition(.numericText(countsDown: true))
            Words(text: vm.lang.s("min"), size: 13, weight: .medium, color: Palette.wordsQuiet)
          }
          .padding(.top, -units(4))
          Words(text: line, size: 9.5, weight: .regular, color: Palette.wordsQuiet)
        } else {
          Words(text: vm.lang.s("on_the_way"), size: 16, weight: .semibold)
          Words(text: line, size: 9.5, weight: .regular, color: Palette.wordsQuiet)
            .padding(.top, units(4))
        }
        Spacer(minLength: units(8))
        RoundButtons(onCall: call, onOpen: vm.openOnPhone)
          .padding(.bottom, units(12))
      }
      .padding(.horizontal, units(14))
      .frame(maxWidth: .infinity)
      .animation(.easeInOut(duration: 0.3), value: minutes)
    }
  }

  /// 1 − minutes ÷ first minutes seen on this drive, kept within 6%...97%.
  private var ringFill: CGFloat {
    guard let minutes, let firstMinutes, firstMinutes > 0 else { return 0.06 }
    return min(0.97, max(0.06, 1 - CGFloat(minutes) / CGFloat(firstMinutes)))
  }
}

// MARK: - Cancel the request?

private struct CancelAskScreen: View {
  @EnvironmentObject private var vm: WatchViewModel

  var body: some View {
    MessageLayout(icon: .warn, title: vm.lang.s("cancel_title"), body_: vm.lang.s("cancel_body")) {
      Pill(text: vm.lang.s("no"), wide: true) { vm.keepRequest() }
      Pill(text: vm.lang.s("yes_cancel"), red: true, wide: true) { vm.confirmCancel() }
    }
  }
}

// MARK: - Complete, cancelled

private struct EndedScreen: View {
  @EnvironmentObject private var vm: WatchViewModel
  let cancelled: Bool

  var body: some View {
    MessageLayout(
      icon: cancelled ? .warn : .check,
      title: vm.lang.s(cancelled ? "cancelled_title" : "complete_title"),
      body_: vm.lang.s(cancelled ? "cancelled_body" : "complete_body"),
      red: !cancelled,
      glow: cancelled ? 0.20 : 0.42
    ) {
      Pill(text: vm.lang.s("done")) { vm.done() }
    }
  }
}

// MARK: - After "Open on phone"

private struct NoticeScreen: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.units) private var units
  let reached: Bool

  var body: some View {
    ZStack {
      Color.black.ignoresSafeArea()
      VStack(spacing: units(12)) {
        IconView(icon: reached ? .phone : .warn, size: units(30), color: Palette.accent)
          .frame(width: units(60), height: units(60))
          .background(Circle().fill(Palette.darkButton))
        Words(
          text: vm.lang.s(reached ? "continue_on_iphone" : "phone_not_reached"),
          size: 12.5, weight: .semibold, lines: 2
        )
      }
      .padding(.horizontal, units(12))
    }
  }
}

// MARK: - In the way

private struct ProblemScreen: View {
  @EnvironmentObject private var vm: WatchViewModel
  @Environment(\.openURL) private var openURL
  let problem: Problem

  var body: some View {
    let l = vm.lang
    switch problem {
    case .signIn:
      MessageLayout(icon: .phone, title: l.s("sign_in_title"), body_: l.s("sign_in_body")) {
        Pill(text: l.s("try_again")) { vm.tryAgain() }
      }
    case .permission:
      MessageLayout(icon: .gps, title: l.s("permission_title"), body_: l.s("permission_body")) {
        Pill(text: l.s("allow"), red: true) { vm.allowLocation() }
      }
    case .locationOff:
      MessageLayout(icon: .gps, title: l.s("location_off_title"), body_: l.s("location_off_body")) {
        Pill(text: l.s("try_again")) { vm.tryAgain() }
      }
    case .noFix:
      MessageLayout(icon: .gps, title: l.s("no_location_title"), body_: l.s("no_location_body")) {
        Pill(text: l.s("try_again")) { vm.tryAgain() }
      }
    case .noConnection:
      MessageLayout(icon: .warn, title: l.s("no_connection_title"), body_: l.s("no_connection_body")) {
        Pill(text: l.s("try_again")) { vm.tryAgain() }
      }
    case .outside:
      MessageLayout(icon: .pin, title: l.s("outside_title"), body_: l.s("outside_body")) {
        Pill(text: l.s("call_sanad"), icon: .call, red: true, action: callSanad)
      }
    case .throttled:
      MessageLayout(icon: .warn, title: l.s("throttled_title"), body_: l.s("throttled_body")) {
        Pill(text: l.s("call_sanad"), icon: .call, red: true, action: callSanad)
      }
    case .sosOff:
      MessageLayout(icon: .warn, title: l.s("sos_off_title"), body_: l.s("sos_off_body")) {
        Pill(text: l.s("call_sanad"), icon: .call, red: true, action: callSanad)
      }
    case .busy:
      MessageLayout(icon: .phone, title: l.s("busy_title"), body_: l.s("busy_body")) {
        Pill(text: l.s("open_on_phone"), icon: .phone, red: true) { vm.openOnPhone() }
      }
    case .cancelFailed:
      MessageLayout(icon: .warn, title: l.s("cancel_failed_title"), body_: l.s("cancel_failed_body")) {
        Pill(text: l.s("done")) { vm.done() }
      }
    case .failed:
      MessageLayout(icon: .warn, title: l.s("failed_title"), body_: l.s("failed_body")) {
        Pill(text: l.s("try_again")) { vm.tryAgain() }
      }
    }
  }

  private func callSanad() {
    guard let number = vm.supportNumber, let url = URL(string: "tel:\(number.filter { !$0.isWhitespace })") else { return }
    openURL(url)
  }
}
