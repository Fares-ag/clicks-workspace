import 'package:clicks_user/core/helper/app_language.dart';

/// The amount the customer will actually be charged for a job.
///
/// The server sends `pricing.total` (base + repairs − membership cover) on the
/// session, active-job and job-detail payloads. That is what SkipCash charges,
/// so it is what the app shows — never the bare `job.price`, and never
/// truncated to an integer.
///
/// Null while the technician has not set a price: the server then computes a
/// total of 0, and showing that asked the customer to pay "QAR 0.00".
num? jobPayableTotal(Map job) {
  final pricing = job['pricing'];
  if (pricing is Map) {
    final total = pricing['total'];
    final parsed =
        total is num ? total : num.tryParse(total?.toString() ?? '');
    if (parsed != null) {
      if (parsed == 0 && job['price'] == null) return null;
      return parsed;
    }
  }
  final raw = job['price'] ?? job['estimate'];
  if (raw is num) return raw;
  return num.tryParse(raw?.toString() ?? '');
}

/// True for the free inspection: a job of type Inspection that our team
/// priced at exactly zero, with nothing else to pay.
///
/// A job whose price is simply not set yet has no `price` at all, and stays
/// "Price not set yet". Only an Inspection counts: a zero typed on another
/// kind of job is not a promise that the work is free.
bool jobIsFreeInspection(Map job) {
  if (job['jobType']?.toString() != 'Inspection') return false;
  final raw = job['price'];
  final price = raw is num ? raw : num.tryParse(raw?.toString() ?? '');
  if (price != 0) return false;
  return jobPayableTotal(job) == 0;
}

/// "150.00" — QAR amounts always carry two decimals.
/// For display: digits follow the app's language.
String formatQarAmount(num value) => localDigits(value.toStringAsFixed(2));
