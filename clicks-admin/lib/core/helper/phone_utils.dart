/// Phone helpers — a line-by-line port of clicks-interface/src/utils/phone.js
/// (28 Nov rules): +20 and "Other" prefixes, pasted numbers read whole, and
/// foreign numbers never rewritten into Qatar ones.
library;

const String defaultCountryCode = '+974';

/// A number from a country not in the list: the box holds the whole
/// international number and it is saved as "+" and the digits.
const String otherCountryCode = 'other';

const kCountryCodes = [
  '+974',
  '+971',
  '+966',
  '+973',
  '+968',
  '+965',
  '+20',
  otherCountryCode,
];

String countryCodeLabel(String code) =>
    code == otherCountryCode ? 'Other' : code;

const kLocalLengths = {
  '+974': 8,
  '+971': 9,
  '+966': 9,
  '+973': 8,
  '+968': 8,
  '+965': 8,
  '+20': 10,
};

const int minLocalLength = 8;
const int _maxInternationalDigits = 15;
const int _minInternationalDigits = 8;

final List<String> _knownCodes =
    kLocalLengths.keys.toList()..sort((a, b) => b.length.compareTo(a.length));

String normalizeCountryCode(String? countryCode) {
  if (countryCode == otherCountryCode) return otherCountryCode;
  final digits = (countryCode ?? '').replaceAll(RegExp(r'\D'), '');
  return digits.isEmpty ? defaultCountryCode : '+$digits';
}

int localLengthFor([String countryCode = defaultCountryCode]) {
  final code = normalizeCountryCode(countryCode);
  if (code == otherCountryCode) return _maxInternationalDigits;
  return kLocalLengths[code] ?? (_maxInternationalDigits - (code.length - 1));
}

int _minLocalLengthFor([String countryCode = defaultCountryCode]) {
  final code = normalizeCountryCode(countryCode);
  if (code == otherCountryCode) return _minInternationalDigits;
  if (kLocalLengths.containsKey(code)) return minLocalLength;
  final n = _minInternationalDigits - (code.length - 1);
  return n < 4 ? 4 : n;
}

String localLengthHint([String countryCode = defaultCountryCode]) {
  final min = _minLocalLengthFor(countryCode);
  final max = localLengthFor(countryCode);
  if (max == min) return '$max-digit';
  if (max == min + 1) return '$min- or $max-digit';
  return '$min- to $max-digit';
}

String? _knownCodeOf(String digits) {
  for (final code in _knownCodes) {
    final cc = code.substring(1);
    if (digits.startsWith(cc) && digits.length > cc.length) return code;
  }
  return null;
}

String _compact(String text) => text.trim().replaceAll(RegExp(r'[\s().-]'), '');

/// The prefix a stored number belongs to; a foreign one opens as "Other".
String countryCodeFromPhone(
  String? raw, [
  String fallback = defaultCountryCode,
]) {
  final compact = _compact(raw ?? '');
  var digits = compact.replaceAll(RegExp(r'\D'), '');
  if (digits.isEmpty) return fallback;
  final international = compact.startsWith('+') || compact.startsWith('00');
  if (compact.startsWith('00')) digits = digits.substring(2);
  if (!international && digits.length <= localLengthFor(fallback)) {
    return fallback;
  }
  return _knownCodeOf(digits) ?? otherCountryCode;
}

String toLocalDigits(String raw, [String countryCode = defaultCountryCode]) {
  var digits = raw.replaceAll(RegExp(r'\D'), '');
  final code = normalizeCountryCode(countryCode);
  if (code == otherCountryCode) {
    if (digits.startsWith('00')) digits = digits.substring(2);
    return digits.length > _maxInternationalDigits
        ? digits.substring(0, _maxInternationalDigits)
        : digits;
  }
  final max = localLengthFor(code);
  final cc = code.replaceFirst('+', '');
  if (digits.length > max && digits.startsWith('00')) {
    digits = digits.substring(2);
  }
  if (cc.isNotEmpty && digits.length > max && digits.startsWith(cc)) {
    digits = digits.substring(cc.length);
  } else if (digits.length > max && digits.startsWith('974')) {
    digits = digits.substring(3);
  }
  if (digits.length > max && digits.startsWith('0')) {
    digits = digits.substring(1);
  }
  return digits.length > max ? digits.substring(0, max) : digits;
}

String toE164(String localDigits, [String countryCode = defaultCountryCode]) {
  final cc = normalizeCountryCode(countryCode);
  final local = toLocalDigits(localDigits, cc);
  if (cc == otherCountryCode) return '+$local';
  return '$cc$local';
}

bool isValidLocalPhone(
  String localDigits, [
  String countryCode = defaultCountryCode,
]) {
  if (!RegExp(r'^\d+$').hasMatch(localDigits)) return false;
  final code = normalizeCountryCode(countryCode);
  if (code == otherCountryCode && !RegExp(r'^[1-9]').hasMatch(localDigits)) {
    return false;
  }
  return localDigits.length >= _minLocalLengthFor(code) &&
      localDigits.length <= localLengthFor(code);
}

class PhoneEntry {
  const PhoneEntry(this.countryCode, this.local);
  final String countryCode;
  final String local;
}

/// What was typed or pasted, read as prefix + local digits:
/// "+974 5512 3456" → +974 / 55123456; "+44 7700 900123" → Other.
PhoneEntry parsePhoneEntry(
  String raw, [
  String currentCode = defaultCountryCode,
]) {
  final current = normalizeCountryCode(currentCode);
  final compact = _compact(raw);
  final international = compact.startsWith('+') || compact.startsWith('00');
  if (!international) return PhoneEntry(current, toLocalDigits(raw, current));
  var digits = compact.replaceAll(RegExp(r'\D'), '');
  if (compact.startsWith('00')) digits = digits.substring(2);
  final known = _knownCodeOf(digits);
  if (known != null) {
    return PhoneEntry(
      known,
      toLocalDigits(digits.substring(known.length - 1), known),
    );
  }
  if (digits.length >= 4) {
    return PhoneEntry(
      otherCountryCode,
      toLocalDigits(digits, otherCountryCode),
    );
  }
  return PhoneEntry(current, toLocalDigits(digits, current));
}
