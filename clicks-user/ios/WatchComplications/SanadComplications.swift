import SwiftUI
import WidgetKit

/// The glance (SPEC.md 5, DESIGN.md 22/23): drawn by the system, so plain
/// shapes and the system face. A tap only opens the app; it never sends.
struct GlanceEntry: TimelineEntry {
  let date: Date
  let glance: Glance

  var running: Bool { glance.isRunning(at: date) }
  var lang: Lang { Lang(code: glance.language) }

  /// The status in words.
  var statusText: String {
    let l = lang
    let first = glance.technicianFirstName
    switch glance.state {
    case "finding": return l.s("finding_title")
    case "fee_due": return l.s("pay_title")
    case "assigned": return l.s("your_technician")
    case "en_route": return l.s("on_the_way")
    case "arrived": return first.isEmpty ? l.s("arrived") : l.f("arrived_named", first)
    case "on_hold": return l.s("on_hold_title")
    default: return l.s("in_progress_title")
    }
  }

  var minutesText: String? {
    guard glance.state == "en_route", let eta = glance.etaMinutes else { return nil }
    return "\(lang.num(eta)) \(lang.s("min"))"
  }
}

struct GlanceProvider: TimelineProvider {
  func placeholder(in context: Context) -> GlanceEntry {
    GlanceEntry(date: Date(), glance: .idle)
  }

  func getSnapshot(in context: Context, completion: @escaping (GlanceEntry) -> Void) {
    completion(GlanceEntry(date: Date(), glance: GlanceStore.load()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<GlanceEntry>) -> Void) {
    let glance = GlanceStore.load()
    let now = Date()
    var entries = [GlanceEntry(date: now, glance: glance)]
    // Treated as "nothing running" once three minutes old.
    if glance.isRunning(at: now) {
      entries.append(GlanceEntry(date: glance.updatedAt.addingTimeInterval(Glance.staleAfter), glance: glance))
    }
    completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(15 * 60))))
  }
}

private let quiet = Color(red: 0xCF / 255, green: 0xC3 / 255, blue: 0xC0 / 255)
private let soft = Color(red: 0xF3 / 255, green: 0xE6 / 255, blue: 0xE3 / 255)
private let discOuter = Color(red: 0x4A / 255, green: 0x15 / 255, blue: 0x12 / 255)
private let discInner = Color(red: 0xC1 / 255, green: 0x2A / 255, blue: 0x27 / 255)

struct GlanceView: View {
  var entry: GlanceEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    let l = entry.lang
    Group {
      switch family {
      case .accessoryCircular:
        if entry.running {
          ZStack {
            AccessoryWidgetBackground()
            Text(entry.glance.etaMinutes.map { l.num($0) } ?? "SOS")
              .font(.system(size: 18, weight: .bold))
              .minimumScaleFactor(0.6)
          }
        } else {
          ZStack {
            Circle().fill(discOuter)
            Circle().fill(discInner).padding(4)
            Text("SOS").font(.system(size: 15, weight: .bold)).foregroundStyle(.white)
          }
        }
      case .accessoryInline:
        Text(entry.running ? (entry.minutesText ?? entry.statusText) : "\(l.s("brand")) · SOS")
      case .accessoryCorner:
        Text(entry.running ? (entry.glance.etaMinutes.map { l.num($0) } ?? "•") : "SOS")
          .font(.system(size: 16, weight: .bold))
          .widgetLabel(entry.running ? entry.statusText : l.s("tap_for_help"))
      default:
        if entry.running {
          VStack(spacing: 2) {
            Text(l.s("brand")).font(.system(size: 12, weight: .medium)).foregroundStyle(quiet)
            if let minutes = entry.minutesText {
              Text(minutes).font(.system(size: 22, weight: .bold))
            }
            Text(entry.statusText)
              .font(.system(size: 15, weight: entry.minutesText == nil ? .bold : .regular))
              .lineLimit(1)
              .minimumScaleFactor(0.7)
          }
          .frame(maxWidth: .infinity)
        } else {
          HStack(spacing: 8) {
            ZStack {
              Circle().fill(discOuter)
              Circle().fill(discInner).padding(4)
              Text("SOS").font(.system(size: 13, weight: .bold)).foregroundStyle(.white)
            }
            .frame(width: 46, height: 46)
            VStack(alignment: .leading, spacing: 2) {
              Text(l.s("brand")).font(.system(size: 12, weight: .medium)).foregroundStyle(quiet)
              Text(l.s("tap_for_help")).font(.system(size: 15, weight: .medium)).foregroundStyle(soft)
            }
            Spacer(minLength: 0)
          }
        }
      }
    }
    .environment(\.layoutDirection, l.arabic ? .rightToLeft : .leftToRight)
  }
}

struct StatusComplication: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SanadStatus", provider: GlanceProvider()) { entry in
      GlanceView(entry: entry)
        .containerBackground(for: .widget) { Color.clear }
    }
    .configurationDisplayName("Sanad RSA")
    .description("SOS and the live request")
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}

@main
struct SanadComplications: WidgetBundle {
  var body: some Widget {
    StatusComplication()
  }
}
