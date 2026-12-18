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

  /// A number as it is written inside its own country, from any common
  /// shape:
  ///
  /// * Qatar, the 8 local digits: "+974 5512 3456", "0097455123456",
  ///   "974-5512-3456", "55123456" or "٥٥١٢٣٤٥٦" are all "55123456".
  /// * Egypt, a mobile with its leading 0: "+20 101 234 5678",
  ///   "00201012345678", "201012345678" and "01012345678" are all
  ///   "01012345678".
  ///
  /// Anything else comes back as its digits, uncut, so the screen can say the
  /// number is not valid instead of guessing which part was meant.
  static String localDigits(String raw) {
    var digits = digitsOnly(raw);
    if (digits.startsWith('00974')) digits = digits.substring(2);
    if (digits.startsWith('974') && digits.length == 11) {
      return digits.substring(3);
    }
    // Egypt: 00 20 is the same as +20. A mobile is 10 digits after the 20
    // (sometimes written with its 0 too); inside Egypt it starts with 0.
    if (digits.startsWith('0020')) digits = digits.substring(2);
    if (digits.startsWith('20')) {
      final rest = digits.substring(2);
      if (rest.length == 10 && rest.startsWith('1')) return '0$rest';
      if (rest.length == 11 && rest.startsWith('01')) return rest;
    }
    return digits;
  }

  /// The 8 local digits of a valid Qatar number, or null. Valid is what
  /// sign-up has always taken: 8 digits starting with 3, 4, 5, 6 or 7.
  static String? qatarLocal(String raw) {
    final digits = localDigits(raw);
    return RegExp(r'^[3-7]\d{7}$').hasMatch(digits) ? digits : null;
  }

  /// The 10 digits after +20 of a valid Egyptian mobile (10, 11, 12 or 15
  /// and 8 more digits), or null. Typed with or without the leading 0, with
  /// +20 or 0020, in Western or Arabic digits.
  static String? egyptMobile(String raw) {
    var digits = localDigits(raw);
    if (digits.length == 11 && digits.startsWith('0')) {
      digits = digits.substring(1);
    }
    return RegExp(r'^1[0125]\d{8}$').hasMatch(digits) ? digits : null;
  }

  /// A Qatar number or an Egyptian mobile the server can take. Sign-in,
  /// sign-up and password reset read the country from the number itself:
  /// before sign-in the app does not know which country the technician is
  /// in.
  static bool isValidMobile(String raw) =>
      qatarLocal(raw) != null || egyptMobile(raw) != null;

  /// The number as the server stores it: +20 and the 10 digits for an
  /// Egyptian mobile, +974 and the 8 local digits for a Qatar number, "+"
  /// and the digits for any other, empty when nothing was typed.
  static String e164(String raw) {
    final egypt = egyptMobile(raw);
    if (egypt != null) return '+20$egypt';
    final digits = localDigits(raw);
    if (digits.isEmpty) return '';
    return digits.length == 8 ? '+974$digits' : '+$digits';
  }
}

/// Keeps a phone box to digits, and turns a number typed or pasted with its
/// country code into the way it is written in its country: the 8 local
/// digits for Qatar, 0 and the 10 digits for an Egyptian mobile (see
/// [PhoneInput.localDigits]).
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
