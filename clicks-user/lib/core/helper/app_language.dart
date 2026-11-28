import 'package:easy_localization/easy_localization.dart';

/// The language the app is showing, outside a widget tree.
///
/// [Intl.defaultLocale] is set from the app's locale in `app_root.dart`.
/// Until that was done, dates followed the PHONE's language, so an Arabic
/// app on an English phone printed "Nov" and "PM".
bool get appIsArabic =>
    (Intl.defaultLocale ?? '').toLowerCase().startsWith('ar');

/// The server sends each notification in both languages: `title` / `body`
/// in English and `title_ar` / `body_ar` in Arabic. The app read only the
/// English pair, so the notification list was English in the Arabic app.
String localizedNotificationText(
  Map<dynamic, dynamic>? data,
  String field, {
  String fallback = '',
}) {
  String pick(String key) => (data?[key]?.toString() ?? '').trim();
  if (appIsArabic) {
    final arabic = pick('${field}_ar');
    if (arabic.isNotEmpty) return arabic;
  }
  final text = pick(field);
  return text.isNotEmpty ? text : fallback;
}

/// True when a piece of content is written in Arabic: more Arabic letters
/// than Latin ones, tags and entities ignored. Empty or symbol-only text
/// counts as the app's own language.
///
/// For long text the app does not write itself (the privacy policy, terms,
/// FAQs from the admin). It is laid out in ITS language's direction, not the
/// app's: an English policy in the Arabic app was right-aligned with its full
/// stops and colons at the wrong end of every line.
bool contentIsArabic(String content) {
  final text = content
      .replaceAll(RegExp(r'<[^>]*>'), ' ')
      .replaceAll(RegExp(r'&[a-zA-Z#0-9]+;'), ' ');
  final arabic = RegExp(r'[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFC]')
      .allMatches(text)
      .length;
  final latin = RegExp(r'[A-Za-z]').allMatches(text).length;
  if (arabic == 0 && latin == 0) return appIsArabic;
  return arabic > latin;
}

/// Wraps text that must read left to right inside Arabic (a phone number, a
/// job reference) in direction-isolate marks. Without them "+974 7091 9191"
/// is drawn as "9191 7091 974+" in a right-to-left line.
String ltrText(String text) {
  if (text.isEmpty) return text;
  // U+2066 LEFT-TO-RIGHT ISOLATE … U+2069 POP DIRECTIONAL ISOLATE
  return '${String.fromCharCode(0x2066)}$text${String.fromCharCode(0x2069)}';
}
