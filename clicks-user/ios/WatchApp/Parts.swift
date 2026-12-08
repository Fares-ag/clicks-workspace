import SwiftUI

// MARK: - Colours (DESIGN.md 2)

extension Color {
  init(hex: UInt32, opacity: Double = 1) {
    self.init(
      .sRGB,
      red: Double((hex >> 16) & 0xFF) / 255,
      green: Double((hex >> 8) & 0xFF) / 255,
      blue: Double(hex & 0xFF) / 255,
      opacity: opacity
    )
  }
}

enum Palette {
  static let sanadRed = Color(hex: 0x981F1F)
  static let redBright = Color(hex: 0xEF5A50)
  static let redMiddle = Color(hex: 0xC12A27)
  static let redDeep = Color(hex: 0x7D1616)
  static let accent = Color(hex: 0xFF8F85)
  static let darkButton = Color(hex: 0x33221F)
  static let onDarkButton = Color(hex: 0xFFDAD5)
  static let words = Color.white
  static let wordsSoft = Color(hex: 0xF3E6E3)
  static let wordsQuiet = Color(hex: 0xCFC3C0)
  static let ringTrack = Color(hex: 0x2A1F1E)
  static let listRow = Color(hex: 0x1F1A19)
  static let mapPin = Color(hex: 0xE5403A)
}

// MARK: - Scale

/// Sizes follow the watch's width so every case size keeps the same
/// proportions: one unit is width / 192, the spec's drawing scale. Type is
/// drawn 28% larger than the Wear OS sizes, which read too small on an
/// Apple Watch's denser display. Layouts use the content area under the
/// clock, not a square: Apple Watch screens are taller than wide.
struct Units {
  /// The content area (inside the safe area).
  let size: CGSize
  /// The whole display.
  let screen: CGSize
  let safeTop: CGFloat

  init(content: CGSize, safe: EdgeInsets) {
    size = content
    safeTop = safe.top
    screen = CGSize(width: content.width + safe.leading + safe.trailing, height: content.height + safe.top + safe.bottom)
  }

  var u: CGFloat { screen.width / 192 }

  func callAsFunction(_ value: CGFloat) -> CGFloat { value * u }

  /// Type size for a spec size.
  func type(_ value: CGFloat) -> CGFloat { value * u * 1.28 }

  /// Apple's smallest comfortable tap target.
  var tap: CGFloat { max(44, u * 42) }

  /// The display's corner radius, roughly, for shapes that follow its edge.
  var displayCorner: CGFloat { screen.width * 0.21 }
}

private struct UnitsKey: EnvironmentKey {
  static let defaultValue = Units(content: CGSize(width: 198, height: 208), safe: EdgeInsets(top: 34, leading: 0, bottom: 0, trailing: 0))
}

private struct LangKey: EnvironmentKey {
  static let defaultValue = Lang(code: "en")
}

extension EnvironmentValues {
  var units: Units {
    get { self[UnitsKey.self] }
    set { self[UnitsKey.self] = newValue }
  }

  var lang: Lang {
    get { self[LangKey.self] }
    set { self[LangKey.self] = newValue }
  }
}

// MARK: - Type (DESIGN.md 3)

enum Weight {
  case regular, medium, semibold, bold

  var poppins: String {
    switch self {
    case .regular: return "Poppins-Regular"
    case .medium: return "Poppins-Medium"
    case .semibold: return "Poppins-SemiBold"
    case .bold: return "Poppins-Bold"
    }
  }

  var system: Font.Weight {
    switch self {
    case .regular: return .regular
    case .medium: return .medium
    case .semibold: return .semibold
    case .bold: return .bold
    }
  }
}

/// Poppins for Latin, the system face for Arabic; never grown by the system
/// text-size setting (the layouts have no room).
struct Words: View {
  @Environment(\.units) private var units
  @Environment(\.lang) private var lang

  let text: String
  let size: CGFloat
  let weight: Weight
  var color: Color = Palette.words
  var lines: Int = 1
  /// Latin-only text ("SOS", digits, plates) stays Poppins in Arabic.
  var latin = false
  var alignment: TextAlignment = .center

  var body: some View {
    let points = units.type(size)
    let font: Font = lang.arabic && !latin
      ? .system(size: points * 1.04, weight: weight.system)
      : .custom(weight.poppins, fixedSize: points)
    Text(text)
      .font(font)
      .foregroundStyle(color)
      .lineLimit(lines)
      .lineSpacing(points * 0.12)
      .multilineTextAlignment(alignment)
      .minimumScaleFactor(0.85)
      .truncationMode(.tail)
  }
}

// MARK: - Icons

enum Icon: String {
  case call, phone, check, pin, gps, wrench, car, warn, card, pause
}

struct IconView: View {
  let icon: Icon
  /// Points.
  let size: CGFloat
  var color: Color = .white

  var body: some View {
    Image(icon.rawValue)
      .renderingMode(.template)
      .resizable()
      .scaledToFit()
      .foregroundStyle(color)
      .frame(width: size, height: size)
  }
}

// MARK: - Gradients

/// Red disc: lit from 32% left and 48% above the centre.
func redDiscGradient(middle: CGFloat = 0.42, radius: CGFloat) -> RadialGradient {
  RadialGradient(
    stops: [
      .init(color: Palette.redBright, location: 0),
      .init(color: Palette.redMiddle, location: middle),
      .init(color: Palette.redDeep, location: 1),
    ],
    center: UnitPoint(x: 0.5 - 0.32 * 0.5, y: 0.5 - 0.48 * 0.5),
    startRadius: 0,
    endRadius: radius * 1.5
  )
}

let redButtonGradient = LinearGradient(
  colors: [Color(hex: 0xC62F2B), Color(hex: 0x8A1B1B)],
  startPoint: .topLeading, endPoint: .bottomTrailing
)

let edgeButtonGradient = LinearGradient(
  colors: [Color(hex: 0xCF332E), Color(hex: 0x8A1B1B)],
  startPoint: .top, endPoint: .bottom
)

/// The soft red glow behind the main element, over the whole display.
struct ScreenGlow: View {
  let centerY: CGFloat
  let strength: Double

  var body: some View {
    GeometryReader { geo in
      RadialGradient(
        stops: [
          .init(color: Color(hex: 0xBE2824, opacity: strength), location: 0),
          .init(color: Color(hex: 0x981F1F, opacity: 0.4 * strength), location: 0.56),
          .init(color: .clear, location: 1),
        ],
        center: UnitPoint(x: 0.5, y: centerY),
        startRadius: 0,
        endRadius: 0.75 * max(geo.size.width, geo.size.height)
      )
    }
    .ignoresSafeArea()
    .allowsHitTesting(false)
  }
}

// MARK: - Brand line

/// Sits top-leading, level with the system clock, like a watchOS title.
struct BrandLine: View {
  @Environment(\.lang) private var lang

  var body: some View {
    HStack(spacing: 5) {
      Image("BrandIcon")
        .resizable()
        .frame(width: 18, height: 18)
        .clipShape(Circle())
      Text(lang.s("brand"))
        .font(lang.arabic ? .system(size: 15, weight: .semibold) : .custom("Poppins-SemiBold", fixedSize: 14))
        .foregroundStyle(Palette.wordsSoft)
        .lineLimit(1)
    }
  }
}

/// Takes the brand's place while neither the watch nor the phone reaches
/// the server; what is on screen may be out of date.
struct OfflineLine: View {
  @Environment(\.lang) private var lang

  var body: some View {
    HStack(spacing: 5) {
      Circle().fill(Color(hex: 0xF5A623)).frame(width: 7, height: 7)
      Text(lang.s("offline"))
        .font(lang.arabic ? .system(size: 14, weight: .semibold) : .custom("Poppins-SemiBold", fixedSize: 13))
        .foregroundStyle(Palette.wordsSoft)
        .lineLimit(1)
    }
  }
}

// MARK: - SOS button

struct SosButton: View {
  /// Disc diameter, points.
  let diameter: CGFloat
  /// 0...1 of the hold.
  let progress: CGFloat
  let held: Bool

  var body: some View {
    let r = diameter / 2
    ZStack {
      Circle()
        .fill(RadialGradient(
          colors: [Color(hex: 0xDC322C, opacity: 0.38), .clear],
          center: .center, startRadius: 0, endRadius: r * 1.52
        ))
        .frame(width: r * 3.04, height: r * 3.04)
      Circle().fill(Color(hex: 0xBE2824, opacity: held ? 0 : 0.14)).frame(width: r * 2.68, height: r * 2.68)
      Circle().fill(Color(hex: 0xBE2824, opacity: held ? 0 : 0.30)).frame(width: r * 2.31, height: r * 2.31)
      if held || progress > 0 {
        Circle()
          .stroke(Color.white.opacity(0.16), lineWidth: r * 0.1)
          .frame(width: r * 2.4, height: r * 2.4)
        Circle()
          .trim(from: 0, to: progress)
          .stroke(Color.white, style: StrokeStyle(lineWidth: r * 0.1, lineCap: .round))
          .rotationEffect(.degrees(-90))
          .frame(width: r * 2.4, height: r * 2.4)
      }
      ZStack {
        Circle().fill(redDiscGradient(radius: r))
        Circle()
          .stroke(
            LinearGradient(colors: [.white.opacity(0.35), .clear], startPoint: .top, endPoint: .center),
            lineWidth: 1
          )
        Text("SOS")
          .font(.custom("Poppins-Bold", fixedSize: diameter * 0.3))
          .foregroundStyle(.white)
          .shadow(color: Palette.redDeep.opacity(0.6), radius: 2, y: 1)
      }
      .frame(width: diameter, height: diameter)
      .shadow(color: Color(hex: 0x5A0E0E, opacity: 0.7), radius: 8, y: 4)
      .scaleEffect(held ? 0.93 : 1)
    }
    .frame(width: r * 2.68, height: r * 2.68)
  }
}

// MARK: - Radar

/// The sweep is drawn once and turned by the render server, so the view is
/// not rebuilt every frame.
struct Radar: View {
  enum Mark { case gps, dot }
  @State private var turning = false
  let mark: Mark
  /// Points.
  let size: CGFloat

  var body: some View {
    let r = size / 2
    ZStack {
      Circle()
        .fill(AngularGradient(
          stops: [
            .init(color: .clear, location: 0),
            .init(color: .clear, location: 0.68),
            .init(color: Color(hex: 0xEF5A50, opacity: 0.55), location: 1),
          ],
          center: .center
        ))
        .frame(width: r * 1.72, height: r * 1.72)
        .drawingGroup()
        .rotationEffect(.degrees(turning ? 270 : -90))
        .animation(
          turning ? .linear(duration: Sonar.period).repeatForever(autoreverses: false) : nil,
          value: turning
        )
      ForEach(Array([(0.25, 0.55), (0.54, 0.36), (0.84, 0.20)].enumerated()), id: \.offset) { _, ring in
        Circle()
          .stroke(Palette.accent.opacity(ring.1), lineWidth: max(1, r * 0.014))
          .frame(width: r * 2 * ring.0, height: r * 2 * ring.0)
      }
      Circle()
        .fill(RadialGradient(colors: [Palette.redBright, Palette.sanadRed], center: .center, startRadius: 0, endRadius: r * 0.18))
        .frame(width: r * 0.36, height: r * 0.36)
      switch mark {
      case .gps: IconView(icon: .gps, size: r * 0.24)
      case .dot: Circle().fill(.white).frame(width: r * 0.11, height: r * 0.11)
      }
    }
    .frame(width: size, height: size)
    .onAppear { turning = true }
    .onDisappear { turning = false }
  }
}

// MARK: - Status disc

struct StatusDisc<Content: View>: View {
  let red: Bool
  /// Points.
  let diameter: CGFloat
  @ViewBuilder let content: () -> Content

  var body: some View {
    let r = diameter / 2
    ZStack {
      if red {
        Circle()
          .fill(RadialGradient(colors: [Color(hex: 0xDC322C, opacity: 0.32), .clear], center: .center, startRadius: 0, endRadius: r * 1.5))
          .frame(width: r * 3, height: r * 3)
        Circle().fill(Color(hex: 0xBE2824, opacity: 0.22)).frame(width: r * 2.48, height: r * 2.48)
        Circle().fill(redDiscGradient(middle: 0.45, radius: r)).frame(width: r * 2, height: r * 2)
      } else {
        Circle().fill(Palette.darkButton).frame(width: r * 2, height: r * 2)
      }
      content()
    }
    .frame(width: r * 2, height: r * 2)
  }
}

extension Units {
  /// The disc at the head of a status or message screen.
  var disc: CGFloat { self(46) }
  var discIcon: CGFloat { self(23) }
}

// MARK: - Round buttons (Call, Open on phone)

struct RoundButtons: View {
  @Environment(\.units) private var units
  let onCall: () -> Void
  let onOpen: () -> Void

  var body: some View {
    let d = units.tap + 2
    // Call on the leading side: left in English, right in Arabic.
    HStack(spacing: units(14)) {
      Button(action: onCall) {
        IconView(icon: .call, size: d * 0.44)
          .frame(width: d, height: d)
          .background(Circle().fill(redButtonGradient))
      }
      .buttonStyle(PressStyle())
      Button(action: onOpen) {
        IconView(icon: .phone, size: d * 0.44, color: Palette.onDarkButton)
          .frame(width: d, height: d)
          .background(Circle().fill(Palette.darkButton))
      }
      .buttonStyle(PressStyle())
    }
  }
}

/// A slight press-in, since `.plain` buttons give no feedback.
struct PressStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed ? 0.94 : 1)
      .opacity(configuration.isPressed ? 0.85 : 1)
      .animation(.easeOut(duration: 0.12), value: configuration.isPressed)
  }
}

// MARK: - Pill button

struct Pill: View {
  @Environment(\.units) private var units
  let text: String
  var icon: Icon?
  var red = false
  /// Stretch to the available width (two pills side by side).
  var wide = false
  let action: () -> Void

  var body: some View {
    let ink = red ? Color.white : Palette.onDarkButton
    Button(action: action) {
      HStack(spacing: units(4.5)) {
        if let icon { IconView(icon: icon, size: units.type(12), color: ink) }
        Words(text: text, size: wide ? 10 : 10.5, weight: .semibold, color: ink)
      }
      .padding(.horizontal, units(wide ? 6 : 16))
      .frame(maxWidth: wide ? .infinity : nil)
      .frame(height: units.tap - 4)
      .background(
        Capsule().fill(red ? AnyShapeStyle(redButtonGradient) : AnyShapeStyle(Palette.darkButton))
      )
    }
    .buttonStyle(PressStyle())
  }
}

// MARK: - Bottom button

/// The main action, full width along the bottom of the display: Apple
/// Watch's version of the Wear OS edge button.
struct BottomButton: View {
  @Environment(\.units) private var units
  let text: String
  let icon: Icon
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: units(5)) {
        IconView(icon: icon, size: units.type(13))
        Words(text: text, size: 11, weight: .semibold)
      }
      .frame(maxWidth: .infinity)
      .frame(height: units.tap + 4)
      .background(Capsule().fill(edgeButtonGradient))
      .overlay(Capsule().stroke(.white.opacity(0.12), lineWidth: 1))
    }
    .buttonStyle(PressStyle())
  }
}

// MARK: - Display ring

/// The display's rounded rectangle, starting at 12 o'clock and running
/// clockwise, so a trimmed stroke fills like the Wear OS edge ring.
struct DisplayOutline: Shape {
  var corner: CGFloat

  func path(in r: CGRect) -> Path {
    let c = min(corner, r.width / 2, r.height / 2)
    var p = Path()
    p.move(to: CGPoint(x: r.midX, y: r.minY))
    p.addLine(to: CGPoint(x: r.maxX - c, y: r.minY))
    p.addArc(center: CGPoint(x: r.maxX - c, y: r.minY + c), radius: c, startAngle: .degrees(-90), endAngle: .degrees(0), clockwise: false)
    p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - c))
    p.addArc(center: CGPoint(x: r.maxX - c, y: r.maxY - c), radius: c, startAngle: .degrees(0), endAngle: .degrees(90), clockwise: false)
    p.addLine(to: CGPoint(x: r.minX + c, y: r.maxY))
    p.addArc(center: CGPoint(x: r.minX + c, y: r.maxY - c), radius: c, startAngle: .degrees(90), endAngle: .degrees(180), clockwise: false)
    p.addLine(to: CGPoint(x: r.minX, y: r.minY + c))
    p.addArc(center: CGPoint(x: r.minX + c, y: r.minY + c), radius: c, startAngle: .degrees(180), endAngle: .degrees(270), clockwise: false)
    p.closeSubpath()
    return p
  }
}

/// Progress round the edge of the display ("On the way", "Arrived").
struct DisplayRing: View {
  @Environment(\.units) private var units
  let fill: CGFloat

  var body: some View {
    let width: CGFloat = 5
    let inset: CGFloat = 3 + width / 2
    let rect = CGRect(origin: .zero, size: units.screen).insetBy(dx: inset, dy: inset)
    let shape = DisplayOutline(corner: units.displayCorner - inset).path(in: rect)
    ZStack {
      shape.stroke(Palette.ringTrack, lineWidth: width)
      shape.trimmedPath(from: 0, to: fill)
        .stroke(
          LinearGradient(colors: [Palette.accent, Color(hex: 0xD93A34)], startPoint: .topLeading, endPoint: .bottomTrailing),
          style: StrokeStyle(lineWidth: width, lineCap: .round)
        )
      if fill > 0.01, fill < 0.99, let end = shape.trimmedPath(from: 0, to: fill).currentPoint {
        Circle()
          .fill(.white)
          .frame(width: width * 2.2, height: width * 2.2)
          .shadow(color: .black.opacity(0.4), radius: 2)
          .position(end)
      }
    }
    .frame(width: units.screen.width, height: units.screen.height)
    // Drawn in display coordinates, from inside the content area.
    .position(x: units.size.width / 2, y: units.screen.height / 2 - units.safeTop)
    .allowsHitTesting(false)
    // Fills clockwise from 12 o'clock in Arabic too.
    .environment(\.layoutDirection, .leftToRight)
  }
}

// MARK: - Map chip

struct MapChip: View {
  @Environment(\.lang) private var lang
  let text: String
  let action: () -> Void

  var body: some View {
    Button(action: action) {
      HStack(spacing: 4) {
        IconView(icon: .phone, size: 12, color: Palette.accent)
        Text(text)
          .font(lang.arabic ? .system(size: 13, weight: .semibold) : .custom("Poppins-SemiBold", fixedSize: 12))
          .foregroundStyle(.white)
          .lineLimit(1)
      }
      .padding(.horizontal, 10)
      .frame(height: 28)
      .background(Capsule().fill(Color(hex: 0x141416, opacity: 0.86)))
    }
    .buttonStyle(PressStyle())
  }
}

// MARK: - Message layout

/// Every "in the way" screen, the cancel question and "Pay on your phone".
/// Centred in the content area; scrolls on the smallest watches.
struct MessageLayout<Buttons: View>: View {
  @Environment(\.units) private var units
  let icon: Icon
  let title: String
  let body_: String
  var red = false
  var glow: Double = 0.22
  @ViewBuilder let buttons: () -> Buttons

  var body: some View {
    ZStack {
      ScreenGlow(centerY: 0.3, strength: glow)
      ScrollView {
        VStack(spacing: 0) {
          StatusDisc(red: red, diameter: units(40)) {
            IconView(icon: icon, size: units(20), color: red ? .white : Palette.accent)
          }
          Words(text: title, size: 12, weight: .semibold, lines: 2)
            .padding(.top, units(7))
          Words(text: body_, size: 9.5, weight: .regular, color: Palette.wordsQuiet, lines: 3)
            .padding(.top, units(2))
          HStack(spacing: units(6)) { buttons() }
            .padding(.top, units(8))
        }
        .padding(.horizontal, units(8))
        .padding(.bottom, units(8))
        .frame(maxWidth: .infinity, minHeight: units.size.height)
      }
      .scrollIndicators(.hidden)
    }
  }
}
