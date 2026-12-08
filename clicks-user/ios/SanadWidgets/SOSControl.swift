import AppIntents
import SwiftUI
import WidgetKit

/// Control Center, the lock screen and the Action button: opens Sanad's SOS
/// screen with the car and location filled in, one tap from sending.
@available(iOS 18.0, *)
struct SOSControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: "com.roya.clicksUser.SanadWidgets.sos") {
      ControlWidgetButton(action: OpenSOSIntent()) {
        Label("Sanad SOS", systemImage: "sos")
      }
    }
    .displayName("Sanad SOS")
    .description("Opens Sanad's SOS screen.")
  }
}
