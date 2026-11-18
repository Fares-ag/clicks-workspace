import 'package:flutter/foundation.dart';

/// A country the customer can pick for their phone number. The list comes
/// from the server (`/api/config/public` → `phone_countries`), which decides
/// which countries are allowed.
@immutable
class PhoneCountry {
  final String dialCode; // "+974"
  final String iso; // "QA"
  final String name; // "Qatar"

  const PhoneCountry({required this.dialCode, required this.iso, required this.name});

  static const qatar = PhoneCountry(dialCode: '+974', iso: 'QA', name: 'Qatar');

  /// Null when the entry has no usable dial code.
  static PhoneCountry? fromJson(Object? json) {
    if (json is! Map) return null;
    final dial = json['dial_code']?.toString().trim() ?? '';
    if (!RegExp(r'^\+\d{1,4}$').hasMatch(dial)) return null;
    return PhoneCountry(
      dialCode: dial,
      iso: json['iso']?.toString().toUpperCase() ?? '',
      name: json['name']?.toString() ?? dial,
    );
  }

  static const _knownByDialCode = {
    '+974': PhoneCountry.qatar,
    '+971': PhoneCountry(dialCode: '+971', iso: 'AE', name: 'United Arab Emirates'),
    '+966': PhoneCountry(dialCode: '+966', iso: 'SA', name: 'Saudi Arabia'),
    '+973': PhoneCountry(dialCode: '+973', iso: 'BH', name: 'Bahrain'),
    '+968': PhoneCountry(dialCode: '+968', iso: 'OM', name: 'Oman'),
    '+965': PhoneCountry(dialCode: '+965', iso: 'KW', name: 'Kuwait'),
  };

  /// From a bare dial code ("+971" or "971"), for a server that sends only
  /// its list of allowed codes. Null when it is not a dial code. A code the
  /// app has no name for is shown as the code itself.
  static PhoneCountry? fromDialCode(String raw) {
    final trimmed = raw.trim();
    final dial = trimmed.startsWith('+') ? trimmed : '+$trimmed';
    if (!RegExp(r'^\+\d{1,4}$').hasMatch(dial)) return null;
    return _knownByDialCode[dial] ??
        PhoneCountry(dialCode: dial, iso: '', name: dial);
  }

  /// Flag emoji from the ISO code ("QA" → 🇶🇦); empty when there is none.
  String get flag {
    if (!RegExp(r'^[A-Z]{2}$').hasMatch(iso)) return '';
    const base = 0x1F1E6 - 0x41;
    return String.fromCharCodes(iso.codeUnits.map((c) => base + c));
  }
}

String _digits(String s) => s.replaceAll(RegExp(r'\D'), '');

/// The full international number (E.164) from what the customer typed and
/// the country picked beside the field.
///
///  - "+44 7700 900123" or "0044 7700 900123" → used as typed (the picker is
///    ignored: the customer was explicit);
///  - "55512345" with +974 → "+97455512345";
///  - "07700 900123" with +44 → "+447700900123" (leading 0 dropped);
///  - "974 5551 2345" with +974 → "+97455512345" (code typed again).
String composePhone(String input, String dialCode) {
  final raw = input.trim().replaceAll(RegExp(r'[\s\-()]'), '');
  if (raw.isEmpty) return '';
  if (raw.startsWith('+')) return '+${_digits(raw)}';
  if (raw.startsWith('00')) return '+${_digits(raw).substring(2)}';
  final digits = _digits(raw);
  final code = _digits(dialCode);
  // Qatar numbers are 8 digits: 974 + 8 means the code was typed again.
  if (code == '974' && digits.length == 11 && digits.startsWith('974')) {
    return '+$digits';
  }
  final local = digits.replaceFirst(RegExp(r'^0+'), '');
  return '+$code$local';
}

/// A well-formed international number. Qatar numbers must be 8 digits.
bool isValidPhone(String e164) {
  if (!RegExp(r'^\+[1-9]\d{7,14}$').hasMatch(e164)) return false;
  if (e164.startsWith('+974')) return e164.length == 12;
  return true;
}

/// The country a full number belongs to, from the allowed list.
PhoneCountry? countryOfPhone(String e164, List<PhoneCountry> countries) {
  PhoneCountry? best;
  for (final c in countries) {
    if (e164.startsWith(c.dialCode) &&
        (best == null || c.dialCode.length > best.dialCode.length)) {
      best = c;
    }
  }
  return best;
}

/// Countries matching a search by name, ISO code or dial code.
List<PhoneCountry> filterPhoneCountries(List<PhoneCountry> countries, String search) {
  final q = search.trim().toLowerCase();
  if (q.isEmpty) return countries;
  final digits = _digits(q);
  return countries
      .where((c) =>
          c.name.toLowerCase().contains(q) ||
          c.iso.toLowerCase() == q ||
          (digits.isNotEmpty && _digits(c.dialCode).startsWith(digits)))
      .toList();
}
