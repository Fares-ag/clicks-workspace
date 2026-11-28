/// The last SMS code a screen asked for: which number, and when.
///
/// Going Back from the code boxes to the phone number and forward again
/// used to send a new SMS every time. Each one uses one of the three sends
/// an hour and cancels the code already on its way, so a customer who only
/// went back to look at the number could lock themselves out. While the
/// code already sent to the same number is still good, the code boxes are
/// shown again and nothing is sent. "Send again" always sends.
class SentCode {
  SentCode({DateTime Function()? now}) : _now = now ?? DateTime.now;

  /// The server keeps a code for 10 minutes. One with under two minutes
  /// left is not worth sending the customer back to.
  static const reuseFor = Duration(minutes: 8);

  final DateTime Function() _now;
  String? _phone;
  DateTime? _at;

  /// When the code was sent, for the "send again" countdown.
  DateTime? get sentAt => _at;

  /// A code was just sent to [phone].
  void sent(String phone) {
    _phone = phone;
    _at = _now();
  }

  /// The code no longer works (too many wrong tries, or the server says it
  /// has lapsed): the next "Next" must send a new one.
  void forget() {
    _phone = null;
    _at = null;
  }

  /// Whether the code already sent to [phone] can still be typed in.
  bool stillGoodFor(String phone) {
    final at = _at;
    if (at == null || _phone != phone) return false;
    final age = _now().difference(at);
    return !age.isNegative && age < reuseFor;
  }

  /// Seconds of a [wait]-second countdown that are still to run.
  int secondsLeftOf(int wait) {
    final at = _at;
    if (at == null) return wait;
    final left = wait - _now().difference(at).inSeconds;
    return left.clamp(0, wait);
  }
}
