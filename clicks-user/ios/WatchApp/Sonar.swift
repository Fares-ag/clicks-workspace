import AVFoundation
import WatchKit

/// One ping per radar turn on the Finding screen (SPEC.md 3.5).
@MainActor
final class Sonar {
  static let period: TimeInterval = 2.6

  private var player: AVAudioPlayer?
  private var timer: Timer?

  func start() {
    guard timer == nil else { return }
    // Ambient: muted by the watch's silent setting.
    try? AVAudioSession.sharedInstance().setCategory(.ambient)
    try? AVAudioSession.sharedInstance().setActive(true)
    if player == nil, let url = Bundle.main.url(forResource: "sonar_ping", withExtension: "wav") {
      player = try? AVAudioPlayer(contentsOf: url)
      player?.volume = 0.7
      player?.prepareToPlay()
    }
    ping()
    timer = Timer.scheduledTimer(withTimeInterval: Self.period, repeats: true) { [weak self] _ in
      Task { @MainActor in self?.ping() }
    }
  }

  func stop() {
    timer?.invalidate()
    timer = nil
    player?.stop()
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func ping() {
    if AVAudioSession.sharedInstance().currentRoute.outputs.isEmpty || player == nil {
      WKInterfaceDevice.current().play(.click)
      return
    }
    player?.currentTime = 0
    player?.play()
  }
}
