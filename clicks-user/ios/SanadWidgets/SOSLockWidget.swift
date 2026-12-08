import SwiftUI
import WidgetKit

/// A round "SOS" on the lock screen that opens Sanad's SOS screen.
struct SOSLockWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "SanadSOSLock", provider: LockProvider()) { _ in
      LockView()
        .widgetURL(URL(string: "sanad://sos?source=lock_widget"))
    }
    .configurationDisplayName("Sanad SOS")
    .description("Opens Sanad's SOS screen.")
    .supportedFamilies([.accessoryCircular])
  }
}

private struct LockEntry: TimelineEntry {
  let date: Date
}

private struct LockProvider: TimelineProvider {
  func placeholder(in context: Context) -> LockEntry { LockEntry(date: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (LockEntry) -> Void) {
    completion(LockEntry(date: Date()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<LockEntry>) -> Void) {
    completion(Timeline(entries: [LockEntry(date: Date())], policy: .never))
  }
}

private struct LockView: View {
  var body: some View {
    ZStack {
      if #available(iOS 17.0, *) {
        AccessoryWidgetBackground()
          .containerBackground(.clear, for: .widget)
      } else {
        AccessoryWidgetBackground()
      }
      VStack(spacing: 0) {
        Image(systemName: "car.fill")
          .font(.system(size: 12, weight: .semibold))
        Text("SOS")
          .font(.system(size: 16, weight: .heavy))
      }
    }
    .accessibilityLabel(CarStrings().sos + ", " + CarStrings().brand)
  }
}
