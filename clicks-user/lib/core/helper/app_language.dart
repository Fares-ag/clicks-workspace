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
    if (arabic.isNotEmpty) return localDigits(arabic);
  }
  final text = pick(field);
  return text.isNotEmpty ? localDigits(text) : fallback;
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
  // The value is for display, so its digits follow the app's language too.
  return '${String.fromCharCode(0x2066)}${localDigits(text)}${String.fromCharCode(0x2069)}';
}

const _arabicDigits = '٠١٢٣٤٥٦٧٨٩';
final _digitRun = RegExp(r'[0-9]');
final _latinLetter = RegExp(r'[A-Za-z]');
final _wordWithDigit = RegExp(r'\S*[0-9]\S*');

/// [text] with its digits written in the app's language: ٠١٢٣٤٥٦٧٨٩ when
/// the app is in Arabic, unchanged otherwise. Owner's rule (2026-11-24):
/// Arabic text uses Arabic digits, inside the app too.
///
/// Left as they are, because they are codes and not numbers: a word that
/// also holds Latin letters or starts with "#" (a job reference "#288a27",
/// a plan code, an email, a web address).
///
/// For display only. Never pass the result to the server, a phone dialler
/// or a parser.
String localDigits(String text, {bool? arabic}) {
  if (!(arabic ?? appIsArabic) || !_digitRun.hasMatch(text)) return text;
  String convert(String digits) => digits.replaceAllMapped(
        _digitRun,
        (d) => _arabicDigits[d[0]!.codeUnitAt(0) - 0x30],
      );

  // A number written in groups, or with a leading "+" (a phone number, a
  // card number): the groups must stay in the order they are read out.
  // Arabic digits count as right-to-left for the spaces between them, so
  // "+974 5512 3456" came out as "+٣٤٥٦ ٥٥١٢ ٩٧٤". The whole number is kept
  // left to right (isolate marks) with a left-to-right mark after each space.
  final grouped = text.replaceAllMapped(_groupedNumber, (match) {
    final groups = match[0]!.split(' ').map(convert).join(' $_lrm');
    return '$_lri$groups$_pdi';
  });

  return grouped.replaceAllMapped(_wordWithDigit, (match) {
    final word = match[0]!;
    final bare = word.replaceAll(_lri, '').replaceAll(_pdi, '');
    if (bare.startsWith('#') || _latinLetter.hasMatch(bare)) return word;
    return convert(word);
  });
}

final String _lri = String.fromCharCode(0x2066); // left-to-right isolate
final String _pdi = String.fromCharCode(0x2069); // end of isolate
final String _lrm = String.fromCharCode(0x200E); // left-to-right mark

/// "+97455550001", "+974 5512 3456", "4111 1111 1111 1111": digits in
/// groups, standing on their own (not part of a word).
final _groupedNumber = RegExp(
  r'(?<![^\s\u2066(])(?:\+[0-9]+(?: [0-9]+)*|[0-9]+(?: [0-9]+)+)(?![^\s\u2069)،,.؛:])',
);
