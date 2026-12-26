import 'dart:math' as math;

/// One printed line the phone read: its words and where it sits, from the
/// middle of its left edge to the middle of its right edge.
class ReadLine {
  const ReadLine(this.text,
      {required this.x1,
      required this.y1,
      required this.x2,
      required this.y2,
      this.height = 20});

  final String text;
  final double x1, y1, x2, y2;
  final double height;
}

/// What the app understood. Everything may be empty: the technician types it.
class ReadPaper {
  const ReadPaper({
    this.number = '',
    this.total,
    this.shop = '',
    this.receiptNo = '',
    this.date = '',
  });

  /// The red number on a job card or an invoice.
  final String number;
  final num? total;
  final String shop;
  final String receiptNo;

  /// YYYY-MM-DD
  final String date;
}

class _Row {
  _Row(this.lines) : y = lines.first.$2;

  /// The words with where they are once the page is turned straight.
  final List<(ReadLine, double, double)> lines;
  final double y;

  String get text => lines.map((l) => l.$1.text).join('  ');
  double get height => lines.map((l) => l.$1.height).reduce(math.max);
}

/// Puts what was read back into rows. A photo is never quite straight, so
/// "TOTAL" and "260.00" at the two ends of a line are at different heights:
/// the page is turned by the slope most lines have.
List<_Row> _rows(List<ReadLine> lines) {
  if (lines.isEmpty) return const [];
  final slopes = [
    for (final l in lines)
      if ((l.x2 - l.x1).abs() > l.height * 3)
        math.atan2(l.y2 - l.y1, l.x2 - l.x1),
  ]..sort();
  final angle = slopes.isEmpty ? 0.0 : slopes[slopes.length ~/ 2];
  final cos = math.cos(-angle), sin = math.sin(-angle);
  final turned = [
    for (final l in lines)
      (
        l,
        // y, then x, of the left end.
        l.x1 * sin + l.y1 * cos,
        l.x1 * cos - l.y1 * sin,
      ),
  ]..sort((a, b) => a.$2.compareTo(b.$2));
  final rows = <List<(ReadLine, double, double)>>[];
  for (final item in turned) {
    final last = rows.isEmpty ? null : rows.last;
    final near = last != null &&
        (item.$2 - last.first.$2).abs() <
            0.6 * math.min(item.$1.height, last.first.$1.height);
    near ? last.add(item) : rows.add([item]);
  }
  for (final row in rows) {
    row.sort((a, b) => a.$3.compareTo(b.$3));
  }
  return [for (final row in rows) _Row(row)];
}

final _amount = RegExp(
  r'(?<![\d.,/-])(\d{1,3}(?:[, ]\d{3})+(?:\.\d{1,2})?|\d+[.,]\d{1,2}|\d+)(?![\d/:-]|[.,]\d)',
);

/// "1,234.50" and "260,00" as numbers; null for anything that is not money.
num? _money(String text) {
  var s = text.replaceAll(' ', '');
  if (RegExp(r'^\d+,\d{1,2}$').hasMatch(s)) s = s.replaceAll(',', '.');
  s = s.replaceAll(',', '');
  final value = num.tryParse(s);
  if (value == null || value < 1 || value > 100000) return null;
  // Long whole numbers are phone or receipt numbers.
  if (!s.contains('.') && s.length > 5) return null;
  return value == value.roundToDouble() ? value.toInt() : value;
}

final _time = RegExp(r'\d{1,2}:\d{2}(:\d{2})?');

num? _lastAmount(String text) {
  final found = [
    for (final m in _amount.allMatches(text.replaceAll(_time, ' ')))
      if (_money(m[1]!) case final value?) value,
  ];
  return found.isEmpty ? null : found.last;
}

// The phone often reads O as 0 and l as 1.
const _tot = r't[o0]ta[l1i|]';
final _best = RegExp(
  '(grand|net)\\s*$_tot|$_tot\\s*(amount|due|payable|to pay|\\(?(qar|qr|q\\.?r)\\b)|'
  '(net|due|payable)\\s*amount|amount\\s*(due|payable)|balance due',
  caseSensitive: false,
);
final _plain = RegExp('\\b$_tot\\b', caseSensitive: false);
final _amountWord = RegExp(r'\bam[o0]unt\b', caseSensitive: false);
final _notTotal = RegExp(
  'sub\\s*-?\\s*$_tot|$_tot\\s*(qty|quantity|items?|pcs|pieces|disc|discount|vat|tax|sav)|'
  '(before|excl)|amount\\s*in\\s*words',
  caseSensitive: false,
);

/// The total printed on a receipt, or null when it is not certain which
/// number it is.
num? readTotal(List<ReadLine> lines) {
  final rows = _rows(lines);
  for (final label in [_best, _plain, _amountWord]) {
    final found = <num>[];
    for (var i = 0; i < rows.length; i++) {
      final text = rows[i].text;
      final at = label.firstMatch(text);
      if (at == null || _notTotal.hasMatch(text)) continue;
      // On the same row after the word, or alone on the row under it.
      var value = _lastAmount(text.substring(at.end));
      if (value == null && i + 1 < rows.length) {
        final under = rows[i + 1].text.trim();
        if (RegExp(r'^(qar|qr|q\.r\.?)?\s*[\d,. ]+$', caseSensitive: false)
            .hasMatch(under)) {
          value = _lastAmount(under);
        }
      }
      if (value != null) found.add(value);
    }
    if (found.isNotEmpty) return found.reduce((a, b) => a > b ? a : b);
  }
  return null;
}

final _cardNo = RegExp(r'(?<![A-Za-z])N[o0O][.:;]*\s*[.:]?\s*(\d{3,7})(?!\d)');
final _otherNo = RegExp(
  r'(car|plate|mobile|tel|phone|chassis|cr|item|reg\w*|room|building|zone)\s*\.?\s*$',
  caseSensitive: false,
);

/// The red number on a job card or an invoice. [typed] is the Job ID typed at
/// completion: when it is on the paper, that is the answer. Another number is
/// given only when it is clearly the one after "NO." and as long as the
/// typed one; anything less certain is ''.
String readNumber(List<ReadLine> lines, String typed) {
  final want = typed.trim();
  if (!RegExp(r'^\d{3,}$').hasMatch(want)) return '';
  for (final l in lines) {
    if (RegExp('(?<!\\d)$want(?!\\d)').hasMatch(l.text)) return want;
  }
  String best = '';
  double size = 0;
  for (final row in _rows(lines)) {
    final text = row.text;
    for (final m in _cardNo.allMatches(text)) {
      if (_otherNo.hasMatch(text.substring(0, m.start))) continue;
      final number = m[1]!;
      if (number.length != want.length || row.height <= size) continue;
      best = number;
      size = row.height;
    }
  }
  return best;
}

const _months = [
  'jan', 'feb', 'mar', 'apr', 'may', 'jun', //
  'jul', 'aug', 'sep', 'oct', 'nov', 'dec',
];

String _day(int year, int month, int day, DateTime now) {
  final y = year < 100 ? 2000 + year : year;
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  final at = DateTime(y, month, day);
  if (at.month != month) return '';
  final age = now.difference(at).inDays;
  if (age > 400 || age < -1) return '';
  return '${at.year}-${'$month'.padLeft(2, '0')}-${'$day'.padLeft(2, '0')}';
}

String readDate(List<ReadLine> lines, {DateTime? now}) {
  final today = now ?? DateTime.now();
  for (final l in lines) {
    final t = l.text.toLowerCase();
    final iso = RegExp(r'(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})').firstMatch(t);
    final dmy = RegExp(r'(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})').firstMatch(t);
    final words =
        RegExp(r'(\d{1,2})[\s-]*([a-z]{3})[a-z]*[\s,.-]*(\d{4}|\d{2})\b')
            .firstMatch(t);
    final american =
        RegExp(r'([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})').firstMatch(t);
    final found = iso != null
        ? _day(int.parse(iso[1]!), int.parse(iso[2]!), int.parse(iso[3]!), today)
        : dmy != null
            ? _day(int.parse(dmy[3]!), int.parse(dmy[2]!), int.parse(dmy[1]!),
                today)
            : words != null
                ? _day(int.parse(words[3]!), _months.indexOf(words[2]!) + 1,
                    int.parse(words[1]!), today)
                : american != null
                    ? _day(int.parse(american[3]!),
                        _months.indexOf(american[1]!) + 1,
                        int.parse(american[2]!), today)
                    : '';
    if (found.isNotEmpty) return found;
  }
  return '';
}

String readReceiptNo(List<ReadLine> lines) {
  final after = RegExp(
    r'(?:receipt|invoice|inv|bill|voucher|ref)\s*(?:no|number|num|#)?\s*[.:#]*\s*([A-Z0-9][A-Z0-9/-]{1,20})',
    caseSensitive: false,
  );
  for (final row in _rows(lines)) {
    for (final m in after.allMatches(row.text)) {
      if (RegExp(r'\d').hasMatch(m[1]!)) return m[1]!;
    }
  }
  return '';
}

final _notShop = RegExp(
  r'receipt|invoice|welcome|tax|copy|date|^tel|phone|www\.|@|cash|total',
  caseSensitive: false,
);

/// The shop: the first line with a name in it.
String readShop(List<ReadLine> lines) {
  for (final row in _rows(lines).take(5)) {
    final text = row.text.trim();
    final letters = RegExp(r'[A-Za-z؀-ۿ]').allMatches(text).length;
    if (letters >= 4 &&
        letters > text.length / 2 &&
        !_notShop.hasMatch(text)) {
      return text.length > 60 ? text.substring(0, 60) : text;
    }
  }
  return '';
}

ReadPaper readReceipt(List<ReadLine> lines, {DateTime? now}) => ReadPaper(
      total: readTotal(lines),
      shop: readShop(lines),
      receiptNo: readReceiptNo(lines),
      date: readDate(lines, now: now),
    );
