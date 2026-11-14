import 'package:flutter/services.dart';

/// Arabic-Indic (٠١٢٣٤٥٦٧٨٩) and Persian (۰۱۲۳۴۵۶۷۸۹) digits as 0-9.
///
/// A phone set to Arabic can type these. The phone field used to drop them
/// (nothing appeared, so the customer could not sign up or log in) and the
/// code boxes accepted them, after which the server answered "invalid code".
String normalizeDigits(String input) {
  if (input.isEmpty) return input;
  final out = StringBuffer();
  for (final rune in input.runes) {
    if (rune >= 0x0660 && rune <= 0x0669) {
      out.writeCharCode(0x30 + (rune - 0x0660));
    } else if (rune >= 0x06F0 && rune <= 0x06F9) {
      out.writeCharCode(0x30 + (rune - 0x06F0));
    } else {
      out.writeCharCode(rune);
    }
  }
  return out.toString();
}

/// Keeps what is typed, with any Arabic or Persian digits turned into 0-9.
class AsciiDigitsFormatter extends TextInputFormatter {
  const AsciiDigitsFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final text = normalizeDigits(newValue.text);
    if (text == newValue.text) return newValue;
    return newValue.copyWith(text: text);
  }
}

/// A phone number as typed or pasted: digits in any script, an optional
/// leading "+", and the spaces, dashes and brackets people paste with it
/// ("+974 5551 2345") removed rather than cutting the number off at the
/// first space.
class PhoneInputFormatter extends TextInputFormatter {
  const PhoneInputFormatter();

  static String clean(String input) {
    final ascii = normalizeDigits(input);
    final out = StringBuffer();
    for (var i = 0; i < ascii.length; i++) {
      final ch = ascii[i];
      final isDigit = ch.compareTo('0') >= 0 && ch.compareTo('9') <= 0;
      if (isDigit || (ch == '+' && out.isEmpty)) out.write(ch);
    }
    return out.toString();
  }

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final text = clean(newValue.text);
    if (text == newValue.text) return newValue;
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}
