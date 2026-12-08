import SwiftUI
import WidgetKit

@main
struct SanadWidgetsBundle: WidgetBundle {
  var body: some Widget {
    SOSLockWidget()
    SOSLegacyWidget()
    if #available(iOS 17.0, *) {
      SOSWidget()
    }
    if #available(iOS 18.0, *) {
      SOSLiveActivity()
      SOSControl()
    }
  }
}
