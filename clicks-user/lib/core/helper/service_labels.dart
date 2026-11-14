import 'package:easy_localization/easy_localization.dart';

/// The customer-facing name of a service type ("battery_change" →
/// "Battery Change" / "تغيير البطارية"). The server sends the type code;
/// showing it raw put English snake_case on Arabic screens. Unknown codes are
/// shown tidied up rather than raw.
String serviceTypeLabel(String? type, {String? fallbackLabel}) {
  final code = (type ?? '').trim();
  if (code.isEmpty) return (fallbackLabel ?? '').trim();
  final key = 'services.$code';
  final translated = key.tr();
  if (translated != key) return translated;
  final label = (fallbackLabel ?? '').trim();
  if (label.isNotEmpty) return label;
  return code.replaceAll('_', ' ');
}
