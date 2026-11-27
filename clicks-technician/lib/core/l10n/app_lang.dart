import 'package:flutter/widgets.dart';
import 'package:intl/intl.dart';

/// The language the app is showing, readable outside a widget tree.
///
/// The app runs in English or Arabic (owner, 27 Nov 2026). `app_root.dart`
/// sets [Intl.defaultLocale] from the app's locale on every build, so this
/// follows the choice made in Settings > Language (or the phone's language
/// on a first launch).
bool get appIsArabic =>
    (Intl.defaultLocale ?? '').toLowerCase().startsWith('ar');

/// Writes every screen that is open again, in the language the app is in
/// now. A screen reads its words when it is drawn, and the screens under the
/// Language page were drawn in the old language; nothing else would redraw
/// them (Home, the tab bar, an open job). State, the live connection and
/// the job in hand are untouched: only the drawing is done again.
void redrawEveryScreen() {
  void visit(Element element) {
    element.markNeedsBuild();
    element.visitChildren(visit);
  }

  WidgetsBinding.instance.rootElement?.visitChildren(visit);
}

/// Tests only: put the app in a language without building it.
void debugSetAppLanguage(String? code) => Intl.defaultLocale = code;

const _arabicDigits = '٠١٢٣٤٥٦٧٨٩';
final _digit = RegExp(r'[0-9]');
final _latinLetter = RegExp(r'[A-Za-z]');
final _wordWithDigit = RegExp(r'\S*[0-9]\S*');

final String _lri = String.fromCharCode(0x2066); // left-to-right isolate
final String _pdi = String.fromCharCode(0x2069); // end of isolate
final String _lrm = String.fromCharCode(0x200E); // left-to-right mark

/// "+97455550001", "+974 5512 3456": digits in groups, standing on their own.
final _groupedNumber = RegExp(
  '(?<![^\\s$_lri(])(?:\\+[0-9]+(?: [0-9]+)*|[0-9]+(?: [0-9]+)+)'
  '(?![^\\s$_pdi)،,.؛:])',
);

/// [text] with its digits written in the app's language: ٠١٢٣٤٥٦٧٨٩ in
/// Arabic, unchanged in English. Owner's rule: Arabic text uses Arabic
/// digits, inside the apps too.
///
/// Left as they are, because they are codes and not numbers: a word that
/// also holds Latin letters or starts with "#" (a job reference, an email,
/// a web address, a plate with letters).
///
/// For display only. Never pass the result to the server, a phone dialler
/// or a parser.
String localDigits(String text, {bool? arabic}) {
  if (!(arabic ?? appIsArabic) || !_digit.hasMatch(text)) return text;
  String convert(String digits) => digits.replaceAllMapped(
        _digit,
        (d) => _arabicDigits[d[0]!.codeUnitAt(0) - 0x30],
      );

  // A number written in groups, or with a leading "+": the groups must stay
  // in the order they are read out. Arabic digits count as right-to-left for
  // the spaces between them, so the whole number is kept left to right.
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

/// Wraps text that must read left to right inside Arabic (a phone number, a
/// job reference, a plate) in direction-isolate marks. Without them
/// "+974 7091 9191" is drawn as "9191 7091 974+" in a right-to-left line.
String ltrText(String text) {
  if (text.isEmpty || !appIsArabic) return text;
  return '$_lri${localDigits(text)}$_pdi';
}

/// As [ltrText], for a CODE: a Job ID is what finance searches by, so it
/// is shown with the digits it is stored with, never rewritten as Arabic
/// digits. "4821" stays "4821" in the Arabic app.
String ltrCode(String text) {
  if (text.isEmpty || !appIsArabic) return text;
  return '$_lri$text$_pdi';
}

/// What was typed, with Arabic or Persian digits as Western ones. For
/// anything that is stored and searched (a Job ID, a plate, a year): a
/// technician on an Arabic keyboard types ٤٨٢١ and the office looks for 4821.
String storedDigits(String typed) {
  final out = StringBuffer();
  for (final unit in typed.runes) {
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

/// True when a piece of content is written in Arabic: more Arabic letters
/// than Latin ones. For long text the app does not write itself (terms,
/// FAQs, a note from dispatch): it is laid out in ITS language's direction,
/// not the app's.
bool contentIsArabic(String content) {
  final text = content
      .replaceAll(RegExp(r'<[^>]*>'), ' ')
      .replaceAll(RegExp(r'&[a-zA-Z#0-9]+;'), ' ');
  final arabic =
      RegExp(r'[؀-ۿݐ-ݿﭐ-﷿ﹰ-ﻼ]')
          .allMatches(text)
          .length;
  final latin = _latinLetter.allMatches(text).length;
  if (arabic == 0 && latin == 0) return appIsArabic;
  return arabic > latin;
}
