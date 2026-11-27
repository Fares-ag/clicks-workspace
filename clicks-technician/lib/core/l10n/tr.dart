import 'package:flutter/foundation.dart';

import 'app_lang.dart';
import 'ar/ar_activity.dart';
import 'ar/ar_auth.dart';
import 'ar/ar_core.dart';
import 'ar/ar_job.dart';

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
};

/// English sentences that were asked for in Arabic and had none (debug
/// builds and the screen-picture tool).
final Set<String> missingArabic = <String>{};
