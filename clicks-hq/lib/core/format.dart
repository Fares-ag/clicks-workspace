import 'package:intl/intl.dart';

/// Numbers written the way the head office website writes them.
class F {
  F._();

  static final _int = NumberFormat.decimalPattern('en');
  static final _usd0 = NumberFormat.currency(locale: 'en', symbol: r'$', decimalDigits: 0);

  static double? d(Object? v) {
    if (v == null) return null;
    if (v is int) return v.toDouble();
    if (v is double) return v;
    return double.tryParse('$v');
  }

  static String num(Object? v) {
    final n = d(v);
    if (n == null) return '–';
    return _int.format(n.round());
  }

  static String usd(Object? v) {
    final n = d(v);
    if (n == null) return '–';
    return _usd0.format(n);
  }

  /// "QAR 152,400".
  static String money(Object? v, String? currency) {
    final n = d(v);
    if (n == null) return '–';
    return '${currency ?? ''} ${_int.format(n.round())}'.trim();
  }

  /// A server Money object {amount, currency, usd}: "QAR 152,400".
  static String amt(Object? m) {
    if (m is! Map) return '–';
    return money(m['amount'], m['currency']?.toString());
  }

  /// The same Money object in dollars, or a word when the country has no rate.
  static String amtUsd(Object? m) {
    if (m is! Map) return '–';
    final u = m['usd'];
    return u == null ? 'no dollar rate' : usd(u);
  }

  /// Short form for tight spots: $41.9k, QAR 1.2M.
  static String compact(Object? v, {String prefix = ''}) {
    final n = d(v);
    if (n == null) return '–';
    final a = n.abs();
    String s;
    if (a >= 1e6) {
      s = '${(n / 1e6).toStringAsFixed(a >= 1e7 ? 0 : 1)}M';
    } else if (a >= 1e4) {
      s = '${(n / 1e3).toStringAsFixed(0)}k';
    } else if (a >= 1e3) {
      s = '${(n / 1e3).toStringAsFixed(1)}k';
    } else {
      s = n.round().toString();
    }
    return '$prefix$s';
  }

  /// The server sends every rate and share as a percent 0..100.
  static String percent(Object? v, {int digits = 1}) {
    final n = d(v);
    if (n == null) return '–';
    return '${n.toStringAsFixed(n.abs() >= 10 || digits == 0 ? 0 : digits)}%';
  }

  static String minutes(Object? v) {
    final n = d(v);
    if (n == null) return '–';
    if (n >= 120) return '${(n / 60).toStringAsFixed(1)} h';
    return '${n.round()} min';
  }

  /// A change against the period before, given in percent: "+12%", "-3%".
  /// (Roboto has no arrow or triangle glyphs, so signs, not symbols.)
  static String change(Object? v, {String unit = '%'}) {
    final n = d(v);
    if (n == null) return '';
    if (n.abs() < 0.5) return 'same as before';
    return '${n > 0 ? '+' : '-'}${n.abs().round()}$unit';
  }

  static DateTime? date(Object? v) {
    if (v == null) return null;
    if (v is DateTime) return v;
    return DateTime.tryParse('$v')?.toLocal();
  }

  static String ago(Object? v) {
    final t = date(v);
    if (t == null) return '';
    final s = DateTime.now().difference(t);
    if (s.inSeconds < 60) return 'just now';
    if (s.inMinutes < 60) return '${s.inMinutes} min ago';
    if (s.inHours < 24) return '${s.inHours} h ago';
    if (s.inDays < 30) return '${s.inDays} d ago';
    return DateFormat('d MMM yyyy').format(t);
  }

  static String clock(Object? v) {
    final t = date(v);
    return t == null ? '' : DateFormat('HH:mm').format(t);
  }

  static String day(Object? v) {
    final t = date(v);
    return t == null ? '' : DateFormat('EEE d MMM').format(t);
  }

  static String dayTime(Object? v) {
    final t = date(v);
    return t == null ? '' : DateFormat('d MMM, HH:mm').format(t);
  }
}

/// A JSON number (or nothing) as a whole number.
int asInt(Object? v) => (F.d(v) ?? 0).round();

/// A JSON object. Values are Object? (never dynamic) so the [J] helpers
/// below apply to every step of a chain like `data.map['total'].map`.
typedef Json = Map<String, Object?>;

/// Safe reading of loose JSON.
extension J on Object? {
  Json get map => this is Map ? (this as Map).cast<String, Object?>() : <String, Object?>{};
  List<Object?> get list => this is List ? (this as List).cast<Object?>() : const [];
  String str([String fallback = '']) => this == null ? fallback : '$this';
}

/// The website's periods, worked out the same way (UTC dates).
Map<String, String> periodQuery(String key) {
  final now = DateTime.now().toUtc();
  String day(DateTime t) => t.toIso8601String().substring(0, 10);
  final today = DateTime.utc(now.year, now.month, now.day);
  final back = switch (key) {
    'today' => 0,
    '7' => 6,
    '90' => 89,
    _ => 29,
  };
  return {'from': day(today.subtract(Duration(days: back))), 'to': day(today)};
}

String periodWords(String key) => switch (key) {
  'today' => 'today',
  '7' => 'the last 7 days',
  '90' => 'the last 90 days',
  _ => 'the last 30 days',
};
