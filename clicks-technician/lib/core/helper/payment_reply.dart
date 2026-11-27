import 'package:clicks_technician/core/l10n/tr.dart';

/// What the server answered when the technician confirmed a payment.
///
/// It answers 200 both for a new payment and for a job that was already paid,
/// and names the method on record. The app used to ignore the answer and show
/// the method just tapped, so a job the customer had paid by card looked paid
/// by cash.
class PaymentReply {
  PaymentReply(dynamic body, {required this.tapped, required String statusBefore})
      : _body = body is Map ? body : const {},
        _statusBefore = statusBefore;

  final Map _body;
  final String _statusBefore;

  /// The method the technician chose.
  final String tapped;

  /// The method the job is recorded as paid by.
  String get method {
    final recorded = _body['payment_method']?.toString() ?? '';
    return recorded.isEmpty ? tapped : recorded;
  }

  /// The job had been paid before this request.
  bool get alreadyPaid =>
      _body['message']?.toString() == 'Payment already confirmed';

  /// Already paid, and not the way the technician was about to record.
  bool get paidAnotherWay => alreadyPaid && method != tapped;

  /// The job was already completed (by the office), so paying it finishes it.
  bool get jobClosed =>
      (_body['job_status'] ?? _statusBefore).toString() == 'completed';

  /// The method as it is said inside a sentence, in the app's language
  /// ("already paid by cash"). [method] is the server's value; one this
  /// list does not know is shown as it came.
  static String label(String method) {
    switch (method) {
      case 'fawran':
        return t('Fawran');
      case 'cash':
      case 'card':
      case 'wallet':
      case 'membership':
        return t(method);
      default:
        return method.isEmpty ? t('another method') : method;
    }
  }

}
