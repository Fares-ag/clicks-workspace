import ActivityKit
import SwiftUI
import WidgetKit

/// The SOS Live Activity: lock screen, Dynamic Island, and the CarPlay
/// Dashboard (the small supplemental family, iOS 26 in the car). Words for
/// every stage, never colour alone; not tappable in the car.
@available(iOS 18.0, *)
struct SOSLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: SanadActivityAttributes.self) { context in
      ActivityFamilyView(context: context)
        .activityBackgroundTint(SOSTheme.background)
        .activitySystemActionForegroundColor(.white)
    } dynamicIsland: { context in
      let strings = CarStrings()
      let snap = context.snapshot
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Text(strings.brand)
            .font(.system(size: 14, weight: .bold))
            .foregroundColor(SOSTheme.red)
        }
        DynamicIslandExpandedRegion(.trailing) {
          Text(strings.digits(context.attributes.plate))
            .font(.system(size: 13, weight: .medium))
            .foregroundColor(SOSTheme.secondaryText)
        }
        DynamicIslandExpandedRegion(.bottom) {
          StatusLines(snapshot: snap, strings: strings, stale: context.isStale)
            .frame(maxWidth: .infinity, alignment: .leading)
            .carLanguage(strings)
        }
      } compactLeading: {
        HStack(spacing: 4) {
          Circle().fill(SOSTheme.color(snap.stage)).frame(width: 8, height: 8)
          Text("SOS").font(.system(size: 13, weight: .heavy)).foregroundColor(SOSTheme.red)
        }
      } compactTrailing: {
        Text(context.isStale ? "…" : compactWord(snap, strings))
          .font(.system(size: 13, weight: .semibold))
          .foregroundColor(.white)
          .lineLimit(1)
      } minimal: {
        Text("SOS").font(.system(size: 11, weight: .heavy)).foregroundColor(SOSTheme.red)
      }
      .keylineTint(SOSTheme.color(snap.stage))
    }
    .supplementalActivityFamilies([.small])
  }

  private func compactWord(_ s: StatusSnapshot, _ strings: CarStrings) -> String {
    if s.stage == .onTheWay, let eta = s.eta {
      return strings.minutes(max(1, Int((eta.timeIntervalSinceNow / 60).rounded(.up))))
    }
    switch s.stage {
    case .finding: return strings.arabic ? "بحث" : "Finding"
    case .onTheWay: return strings.arabic ? "قادم" : "Coming"
    case .arrived: return strings.arabic ? "وصل" : "Here"
    case .done: return strings.done
    case .actionNeeded: return strings.arabic ? "الهاتف" : "Phone"
    case .cancelled, .closed: return strings.arabic ? "انتهى" : "Ended"
    }
  }
}

@available(iOS 18.0, *)
private struct ActivityFamilyView: View {
  let context: ActivityViewContext<SanadActivityAttributes>
  @Environment(\.activityFamily) private var family

  var body: some View {
    let strings = CarStrings()
    Group {
      switch family {
      case .small:
        // CarPlay Dashboard and the Apple Watch Smart Stack: glanceable.
        StatusLines(snapshot: context.snapshot, strings: strings, compact: true, stale: context.isStale)
          .padding(10)
          .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
      default:
        HStack(alignment: .top, spacing: 12) {
          ZStack {
            Circle().fill(SOSTheme.red)
            Text("SOS").font(.system(size: 15, weight: .heavy)).foregroundColor(.white)
          }
          .frame(width: 48, height: 48)
          VStack(alignment: .leading, spacing: 4) {
            StatusLines(snapshot: context.snapshot, strings: strings, stale: context.isStale)
            Text("\(strings.brand) · \(strings.digits(context.attributes.plate))")
              .font(.system(size: 12, weight: .medium))
              .foregroundColor(SOSTheme.secondaryText)
          }
          Spacer(minLength: 0)
        }
        .padding(14)
      }
    }
    .carLanguage(strings)
  }
}

@available(iOS 16.1, *)
extension ActivityViewContext where Attributes == SanadActivityAttributes {
  var snapshot: StatusSnapshot {
    StatusSnapshot(
      stage: state.sosStage,
      firstName: state.firstName,
      etaEpoch: state.etaEpoch,
      sosId: attributes.sosId,
      jobId: attributes.jobId,
      noGps: false,
      vehicle: state.vehicle,
      searchEpoch: state.searchEpoch
    )
  }
}
