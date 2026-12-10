import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/l10n/tr.dart';

import '../data/money_request.dart';

/// The rules of the request form, the same as the server's
/// (docs/specs/money-requests.md), so a mistake is shown at once instead of
/// after a round trip.
class MoneyRequestForm {
  MoneyRequestForm._();

  static const num maxAmount = 100000;
  static const int noteMin = 3;
  static const int noteMax = 500;

  /// The photo is kept inside the database record when the server has no
  /// file storage; it refuses one over 600 KB. The app stays well under.
  static const int maxPhotoBytes = 450 * 1024;

  /// Longest side and JPEG quality the picker saves a photo at. A phone
  /// photo of several megabytes comes out at 150–350 KB.
  static const double photoMaxSide = 1280;
  static const int photoQuality = 70;

  /// The typed amount, or null when it is not a plain amount (150, 150.50,
  /// Arabic digits included).
  static double? parseAmount(String typed) => PriceInput.parse(typed);

  static const int jobMax = 60;

  static String? purposeProblem(MoneyPurpose? purpose) {
    if (purpose == null) return t('Choose what the money is for.');
    return null;
  }

  /// Whether a request must name its job. Off "just for now" (owner, 10 Dec
  /// 2026: "let the technicians request money even without the job id"):
  /// the job is not always in the system when the money is needed. It was
  /// required from 9 Dec 2026 and optional from 1 Dec before that. The
  /// server has the same switch (MONEY_REQUEST_JOB_REQUIRED).
  static const bool jobRequired = false;

  /// A Job ID that is typed is sent and checked by the server; an empty box
  /// is a problem only while [jobRequired] is on.
  static String? jobProblem(String typed) {
    if (typed.trim().isEmpty) {
      return jobRequired ? t('Enter the Job ID.') : null;
    }
    if (typed.trim().length > jobMax) {
      return t('Keep the job ID under 60 letters.');
    }
    return null;
  }

  /// The job ID as typed, ready to send: trimmed, Arabic digits as Western
  /// ones (the office searches "4821", not "٤٨٢١").
  static String jobText(String typed) => storedDigits(typed.trim());

  static String? amountProblem(String typed) {
    if (typed.trim().isEmpty) return t('Enter the amount.');
    final amount = parseAmount(typed);
    if (amount == null || amount <= 0) {
      return t('Enter an amount above zero, up to 100,000.');
    }
    if (amount > maxAmount) {
      return t('Enter an amount above zero, up to 100,000.');
    }
    return null;
  }

  static String? noteProblem(String typed) {
    final note = typed.trim();
    if (note.length < noteMin) {
      return t('Write a short note: what you are buying and why.');
    }
    if (note.length > noteMax) {
      return t('Keep the note under 500 letters.');
    }
    return null;
  }

  /// The vendor is picked from finance's list, for every request (owner,
  /// 9 Dec 2026). It was a shop's name, typed and optional, until then.
  static String? vendorProblem(MoneyVendor? vendor) {
    if (vendor == null) return t('Choose the vendor.');
    return null;
  }

  static String? photoProblem(int bytes) {
    if (bytes > maxPhotoBytes) {
      return t(
          'This photo is still too large after shrinking. Take it again closer up, or send the request without a photo.');
    }
    return null;
  }

  /// Every problem with the form, by field; empty when it can be sent.
  static Map<String, String> problems({
    required MoneyPurpose? purpose,
    required String amount,
    required String note,
    MoneyVendor? vendor,
    String job = '',
  }) {
    final out = <String, String>{};
    final p = purposeProblem(purpose);
    if (p != null) out['purpose'] = p;
    final a = amountProblem(amount);
    if (a != null) out['amount'] = a;
    final n = noteProblem(note);
    if (n != null) out['note'] = n;
    final v = vendorProblem(vendor);
    if (v != null) out['vendor'] = v;
    final j = jobProblem(job);
    if (j != null) out['job'] = j;
    return out;
  }
}
