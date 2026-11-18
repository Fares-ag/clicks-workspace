import 'package:easy_localization/easy_localization.dart';

/// The translation key for a service type. The type arrives either as a
/// code ("battery_change") or as the English name the booking was made with
/// ("Battery Change", "Car Wash - Full Polish"); both map to the same key.
String serviceTypeKey(String type) {
  final code = type
      .trim()
      .toLowerCase()
      .replaceAll(RegExp(r'[^a-z0-9]+'), '_')
      .replaceAll(RegExp(r'^_+|_+$'), '');
  return 'services.$code';
}

/// The customer-facing name of a service type ("battery_change" →
/// "Battery Change" / "تغيير البطارية"). Showing what the server sends put
/// English names on Arabic screens. Unknown types are shown tidied up rather
/// than raw.
String serviceTypeLabel(String? type, {String? fallbackLabel}) {
  final code = (type ?? '').trim();
  if (code.isEmpty) return (fallbackLabel ?? '').trim();
  final key = serviceTypeKey(code);
  if (key != 'services.') {
    final translated = key.tr();
    if (translated != key) return translated;
  }
  final label = (fallbackLabel ?? '').trim();
  if (label.isNotEmpty) return label;
  return code.replaceAll('_', ' ');
}
