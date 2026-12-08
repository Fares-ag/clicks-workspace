import SwiftUI

@main
struct SanadWatchApp: App {
  @StateObject private var model = WatchViewModel.shared

  var body: some Scene {
    WindowGroup {
      WatchRootView()
        .environmentObject(model)
    }
  }
}
