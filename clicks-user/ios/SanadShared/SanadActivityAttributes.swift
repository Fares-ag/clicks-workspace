#if canImport(ActivityKit)
import ActivityKit
import Foundation

/// The SOS Live Activity. The server's services/liveActivityPush sends the
/// same content-state keys: stage, firstName, etaEpoch (Unix seconds) and
/// vehicle, and the same attributes when it starts one (push-to-start).
/// New fields are optional so either side can be older.
@available(iOS 16.1, *)
struct SanadActivityAttributes: ActivityAttributes {
  struct ContentState: Codable, Hashable {
    /// A SOSStage raw value. Kept as text so an older app shows a new
    /// server stage as "finding" instead of failing to decode the push.
    var stage: String
    var firstName: String?
    var etaEpoch: Double?
    /// The technician's truck, "Toyota Hilux · 12345". From the server only.
    var vehicle: String?
    /// When the search began (Unix seconds), for the ring and the clock
    /// shown while finding. Set by the app; absent in the server's pushes.
    var searchEpoch: Double?

    var sosStage: SOSStage { SOSStage(rawValue: stage) ?? .finding }
    var eta: Date? { etaEpoch.map { Date(timeIntervalSince1970: $0) } }
  }

  /// The SOS id, or the job id when there is no SOS.
  var sosId: String
  var plate: String
  /// The job, when known at start. Always set by the server.
  var jobId: String?
}
#endif
