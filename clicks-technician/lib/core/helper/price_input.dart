import 'package:flutter/services.dart';

/// Reads and writes the job price the technician types.
class PriceInput {
  PriceInput._();

  /// Same ceiling the server applies (MAX_TECHNICIAN_JOB_PRICE default).
  static const double max = 100000;

  /// Digits (Western, Arabic, Persian) and a decimal point only. A comma is
  /// left out on purpose: "1,500" reads as 1500 to one person and 1.5 to
  /// another, and a wrong guess would be saved as the price.
  static final List<TextInputFormatter> formatters = [
    FilteringTextInputFormatter.allow(RegExp('[0-9٠-٩۰-۹.٫]')),
    LengthLimitingTextInputFormatter(9),
  ];

  /// Arabic and Persian digits, and the Arabic decimal mark, as Western ones.
  static String normalize(String raw) {
    final out = StringBuffer();
    for (final unit in raw.trim().runes) {
      if (unit >= 0x0660 && unit <= 0x0669) {
        out.writeCharCode(0x30 + unit - 0x0660);
      } else if (unit >= 0x06F0 && unit <= 0x06F9) {
        out.writeCharCode(0x30 + unit - 0x06F0);
      } else if (unit == 0x066B) {
        out.write('.');
      } else {
        out.writeCharCode(unit);
      }
    }
    return out.toString();
  }

  static final RegExp _plain = RegExp(r'^\d+(\.\d{1,2})?$');

  /// The typed price, or null when it is not a plain amount such as 150 or
  /// 150.50.
  static double? parse(String raw) {
    final text = normalize(raw);
    if (!_plain.hasMatch(text)) return null;
    return double.tryParse(text);
  }

  /// 150 for a whole amount, 150.50 otherwise; empty when there is no price.
  static String format(double? value) {
    if (value == null) return '';
    return value == value.roundToDouble()
        ? value.toStringAsFixed(0)
        : value.toStringAsFixed(2);
  }
}

/// Lets the job's action buttons save a price that was typed but not saved.
///
/// The price box registers itself here. Start Job and Collect Payment call
/// [flush] first, so the amount on screen is the amount the job carries.
class PriceDraftController {
  Future<bool> Function()? _flush;

  void attach(Future<bool> Function() flush) => _flush = flush;

  void detach(Future<bool> Function() flush) {
    if (identical(_flush, flush)) _flush = null;
  }

  /// True when nothing was waiting or the typed price was saved. False when
  /// the typed price could not be saved; the box has already said why.
  Future<bool> flush() async {
    final flush = _flush;
    return flush == null ? true : flush();
  }
}
