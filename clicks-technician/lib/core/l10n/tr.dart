import 'package:flutter/foundation.dart';

import '../config/tech_market.dart';
import 'app_lang.dart';
import 'ar/ar_activity.dart';
import 'ar/ar_auth.dart';
import 'ar/ar_core.dart';
import 'ar/ar_job.dart';
import 'ar/ar_money.dart';
import 'ar/ar_papers.dart';
import 'ar/ar_sales.dart';

export 'app_lang.dart';

/// The words on screen, in the app's language.
///
/// Every screen was written in English, with the words in the code. They
/// stay there: the English sentence is the key. In Arabic, [t] looks the
/// sentence up in the Arabic tables under `lib/core/l10n/ar/` and writes its
/// numbers in Arabic digits; in English it returns the sentence as written.
///
///     Text(t('Start En Route'))
///     t('Move within {max}m to start ({away}m away)', {'max': 200, 'away': 340})
///
/// A sentence with a value in it names the value in braces and passes it in
/// [args], so the Arabic can put it where Arabic wants it. Never build a
/// sentence by joining translated pieces.
///
/// A sentence with no Arabic yet is shown in English (and remembered in
/// [missingArabic] so it can be found).
String t(String english, [Map<String, Object?> args = const {}]) {
  var text = english;
  if (appIsArabic) {
    final arabic = arabicStrings[english];
    if (arabic != null && arabic.isNotEmpty) {
      text = arabic;
    } else if (kDebugMode) {
      missingArabic.add(english);
    }
  }
  if (args.isNotEmpty) {
    args.forEach((name, value) {
      text = text.replaceAll('{$name}', value?.toString() ?? '');
    });
  }
  return localDigits(text);
}

/// Every Arabic sentence, by its English one. Each part of the app keeps its
/// own table so they can be worked on side by side.
final Map<String, String> arabicStrings = {
  ...arCore,
  ...arAuth,
  ...arJob,
  ...arActivity,
  ...arMoney,
  ...arPapers,
  ...arSales,
};

/// English sentences that were asked for in Arabic and had none (debug
/// builds and the screen-picture tool).
final Set<String> missingArabic = <String>{};

/// The currency as written in Arabic text. Known ones have their usual
/// short form; any other is written as its code.
String arabicCurrency(String currency) {
  switch (currency) {
    case 'QAR':
      return 'ر.ق';
    case 'EGP':
      return 'ج.م';
    case 'AED':
      return 'د.إ';
    case 'SAR':
      return 'ر.س';
    default:
      return currency;
  }
}

/// An amount with its currency, in the app's language: "QAR 150" in
/// English, "١٥٠ ر.ق" in Arabic. [amount] is the number already formatted
/// ("150", "150.00", "2,950.00"). [short] gives the form some English
/// screens have always used for Qatar ("QR 150"); Arabic has one form.
///
/// Every amount on screen goes through this, so no screen writes a currency
/// code beside a number by itself.
String money(String amount, {bool short = false, String? currency}) {
  final code = currency ?? TechMarket.currency;
  if (appIsArabic) return '${localDigits(amount)} ${arabicCurrency(code)}';
  final label = short && currency == null ? TechMarket.currencyShort : code;
  return '$label $amount';
}
