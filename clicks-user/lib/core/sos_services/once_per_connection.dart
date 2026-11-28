/// Lets an action run once per socket connection (keyed by socket id).
///
/// socket_io_client fires both `onConnect` and `onReconnect` for the same
/// reconnect, so anything done in both (emit `register`, signal "events may
/// have been missed") used to happen twice per reconnect.
class OncePerConnection {
  String? _lastId;

  /// True the first time it is called for [socketId]; false for repeats.
  /// A null id (not connected yet) never counts as a repeat.
  bool first(String? socketId) {
    if (socketId == null || socketId.isEmpty) return true;
    if (socketId == _lastId) return false;
    _lastId = socketId;
    return true;
  }

  /// Call when the socket object is rebuilt.
  void reset() => _lastId = null;
}
