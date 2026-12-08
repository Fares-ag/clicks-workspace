import AppIntents

/// "Hey Siri, Sanad SOS" and "Hey Siri, where's my Sanad technician?".
/// Each phrase has to name the app; Arabic phrases are in
/// ar.lproj/AppShortcuts.strings.
@available(iOS 16.0, *)
struct SanadShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: SendSOSIntent(),
      phrases: [
        "\(.applicationName) SOS",
        "Send \(.applicationName) SOS",
        "Send an SOS with \(.applicationName)",
        "Get roadside help from \(.applicationName)",
        "\(.applicationName) roadside help",
      ],
      shortTitle: "SOS",
      systemImageName: "sos"
    )
    AppShortcut(
      intent: OpenSOSIntent(),
      phrases: [
        "Open \(.applicationName) SOS",
      ],
      shortTitle: "Open SOS",
      systemImageName: "car.fill"
    )
    AppShortcut(
      intent: SOSStatusIntent(),
      phrases: [
        "Where's my \(.applicationName) technician",
        "Where is my \(.applicationName) technician",
        "Track my \(.applicationName) technician",
        "How far is my \(.applicationName) technician",
        "\(.applicationName) status",
      ],
      shortTitle: "Where's my technician",
      systemImageName: "location.fill"
    )
  }
}
