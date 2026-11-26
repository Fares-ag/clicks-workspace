import 'package:clicks_user/core/config/market.dart';
import 'package:clicks_user/core/config/public_config.dart';
import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/l10n/l10n.dart';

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
  noteJobCurrency(job);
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

/// The currency each job seen so far is priced in, by job id.
final Map<String, String> _currencyOfJob = {};

/// A job is priced in the money of the country it is in, which is not always
/// the country the app is showing: a job booked in Cairo stays in pounds
/// when the pin moves back to Doha. The server sends the currency with the
/// price (`pricing.currency`). It is noted here whenever a job's price is
/// read, so a screen that only has the job's id can still name it.
void noteJobCurrency(Map job) {
  final code = jobCurrencyCode(job);
  final id = job['_id']?.toString() ?? job['id']?.toString() ?? '';
  if (code != null && id.isNotEmpty) noteJobCurrencyFor(id, code);
}

void noteJobCurrencyFor(String jobId, Object? currency) {
  final code = _currencyCode(currency);
  if (code == null || jobId.isEmpty) return;
  if (_currencyOfJob.length > 200) _currencyOfJob.clear();
  _currencyOfJob[jobId] = code;
}

/// "EGP", or null when the server did not say (an older server).
String? jobCurrencyCode(Map job) {
  final pricing = job['pricing'];
  return _currencyCode(pricing is Map ? pricing['currency'] : null) ??
      _currencyCode(job['currency']);
}

String? _currencyCode(Object? raw) {
  final code = raw?.toString().trim().toUpperCase() ?? '';
  return code.length == 3 ? code : null;
}

/// The currency as written beside an amount: "QAR" / "ر.ق". Without a
/// code, the currency of the country the app is in.
String currencyLabel(String? code) {
  final known = _currencyCode(code);
  if (known == null) return 'common.qar'.tr();
  return appIsArabic ? Market.arabicCurrency(known) : known;
}

/// The currency of the job with this id, as written beside its amount.
String jobCurrencyLabel(String? jobId) => currencyLabel(_currencyOfJob[jobId]);

/// A translated sentence with an amount in it, rewritten to name [code]
/// (the package's or the job's own currency) when that is not the currency
/// of the country the app is showing.
String inCurrency(String text, String? code) =>
    textInCurrency(text, code, market: PublicConfig.market);

/// For tests.
void forgetJobCurrencies() => _currencyOfJob.clear();

/// "150.00" — amounts always carry two decimals.
/// For display: digits follow the app's language.
String formatQarAmount(num value) => localDigits(value.toStringAsFixed(2));
