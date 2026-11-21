import 'package:flutter/services.dart';

/// Reads the phone numbers and one-time codes a technician types or pastes.
class PhoneInput {
  PhoneInput._();

  /// Arabic and Persian digits as Western ones; nothing else is changed.
  static String westernDigits(String raw) {
    final out = StringBuffer();
    for (final unit in raw.runes) {
      if (unit >= 0x0660 && unit <= 0x0669) {
        out.writeCharCode(0x30 + unit - 0x0660);
      } else if (unit >= 0x06F0 && unit <= 0x06F9) {
        out.writeCharCode(0x30 + unit - 0x06F0);
      } else {
        out.writeCharCode(unit);
      }
    }
    return out.toString();
  }

  /// The digits of [raw] alone, as Western digits.
  static String digitsOnly(String raw) =>
      westernDigits(raw).replaceAll(RegExp(r'[^0-9]'), '');

  /// The 8 local digits of a Qatar number written in any common shape:
  /// "+974 5512 3456", "0097455123456", "974-5512-3456", "55123456" or
  /// "٥٥١٢٣٤٥٦". Anything else comes back as its digits, uncut, so the screen
  /// can say the number is not valid instead of guessing which part was meant.
  static String localDigits(String raw) {
    var digits = digitsOnly(raw);
    if (digits.startsWith('00974')) digits = digits.substring(2);
    if (digits.startsWith('974') && digits.length == 11) {
      digits = digits.substring(3);
    }
    return digits;
  }

  /// The number as the server stores it: +974 and the 8 local digits for a
  /// Qatar number, "+" and the digits for any other, empty when nothing was
  /// typed.
  static String e164(String raw) {
    final digits = localDigits(raw);
    if (digits.isEmpty) return '';
    return digits.length == 8 ? '+974$digits' : '+$digits';
  }
}

/// Keeps a phone box to digits, and turns a Qatar number typed or pasted with
/// its country code into the 8 local digits the screens work with.
class PhoneInputFormatter extends TextInputFormatter {
  const PhoneInputFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final text = PhoneInput.localDigits(newValue.text);
    if (text == newValue.text) return newValue;

    // Keep the cursor where it was among the digits. When the country code
    // was dropped the positions no longer line up, so it goes to the end.
    var offset = text.length;
    final cursor = newValue.selection.baseOffset;
    if (cursor >= 0 &&
        cursor <= newValue.text.length &&
        text.length == PhoneInput.digitsOnly(newValue.text).length) {
      offset = PhoneInput.digitsOnly(newValue.text.substring(0, cursor)).length;
    }
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: offset),
    );
  }
}

/// One-time code boxes: digits only, with Arabic digits turned into the
/// Western ones the server compares against.
class CodeInputFormatter extends TextInputFormatter {
  const CodeInputFormatter();

  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final text = PhoneInput.digitsOnly(newValue.text);
    if (text == newValue.text) return newValue;
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}
