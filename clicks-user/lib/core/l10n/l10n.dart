// The app's translation entry point. Import this instead of
// `package:easy_localization/easy_localization.dart`.
//
// It is the same package with one difference: text that comes out of `tr()`
// has its digits written in the app's language. In Arabic the app shows
// ٠١٢٣٤٥٦٧٨٩ (owner's rule, 2026-11-24), and almost every number the
// customer sees is either written in a translation or passed into one, so
// doing it here covers them in one place. Numbers that never pass through
// `tr()` (a bare counter, a formatted date) call [localDigits] themselves.
import 'package:easy_localization/easy_localization.dart' as ez;
import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart' show NumberFormat;

import '../config/market.dart';
import '../config/public_config.dart';
import '../helper/app_language.dart';

export 'package:easy_localization/easy_localization.dart'
    hide StringTranslateExtension;

export '../helper/app_language.dart' show localDigits;

/// Text for the market the app is in: its currency and its place instead
/// of Qatar's (see [marketText]). In Qatar nothing changes.
String _forMarket(String text) =>
    marketText(text, PublicConfig.market, arabic: appIsArabic);

extension LocalizedStringExtension on String {
  /// The translation of this key, digits in the app's language.
  String tr({
    List<String>? args,
    Map<String, String>? namedArgs,
    String? gender,
    BuildContext? context,
  }) =>
      localDigits(
        _forMarket(
          ez.tr(
            this,
            context: context,
            args: args,
            namedArgs: namedArgs,
            gender: gender,
          ),
        ),
      );

  /// The translation exactly as written, digits untouched. For the rare
  /// text that sits against something the customer types (typed digits are
  /// not converted).
  String trRaw({
    List<String>? args,
    Map<String, String>? namedArgs,
    String? gender,
    BuildContext? context,
  }) =>
      ez.tr(
        this,
        context: context,
        args: args,
        namedArgs: namedArgs,
        gender: gender,
      );

  bool trExists({BuildContext? context}) => ez.trExists(this, context: context);

  String plural(
    num value, {
    List<String>? args,
    BuildContext? context,
    Map<String, String>? namedArgs,
    String? name,
    NumberFormat? format,
  }) =>
      localDigits(
        _forMarket(
          ez.plural(
            this,
            value,
            context: context,
            args: args,
            namedArgs: namedArgs,
            name: name,
            format: format,
          ),
        ),
      );
}
