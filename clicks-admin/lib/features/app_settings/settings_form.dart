/// App Settings: form state <-> API payloads, the same checks the admin API
/// runs, and plain-words summaries of what a save will change.
/// A port of clicks-interface/src/pages/AppSettings/settingsForm.js.
library;

class OpsSettingsApi {
  OpsSettingsApi._();
  static const settings = '/ops-settings';
  static const meta = '/ops-settings/meta';
}

const qatarCode = '+974';

const sourceLabels = {
  'admin': 'Set here',
  'env': 'From the server configuration',
  'default': 'Default',
  'none': 'Not set',
};

// --- Phone countries ------------------------------------------------------

/// 'qatar' | 'list' | 'all' for the three choices.
String phoneModeOf(Map? policy) {
  if (policy?['mode'] == 'all') return 'all';
  final codes = (policy?['codes'] as List?) ?? const [];
  return codes.length == 1 && codes.first == qatarCode ? 'qatar' : 'list';
}

Map<String, dynamic> phonePolicyPayload(String mode, List<String> codes) {
  if (mode == 'all') return {'mode': 'all'};
  if (mode == 'qatar') {
    return {
      'mode': 'list',
      'codes': [qatarCode],
    };
  }
  return {'mode': 'list', 'codes': codes.toSet().toList()};
}

List<String> validatePhonePolicy(String mode, List<String> codes) =>
    mode == 'list' && codes.isEmpty ? ['Choose at least one country'] : [];

class DialCountry {
  const DialCountry(this.dialCode, this.iso, this.name);
  final String dialCode;
  final String iso;
  final String name;

  static DialCountry? fromJson(dynamic j) {
    if (j is! Map) return null;
    final code = j['dial_code']?.toString() ?? '';
    if (code.isEmpty) return null;
    return DialCountry(
      code,
      j['iso']?.toString() ?? '',
      j['name']?.toString() ?? code,
    );
  }
}

/// Countries matching a search by name, ISO code or dial code.
List<DialCountry> filterCountries(List<DialCountry> countries, String search) {
  final q = search.trim().toLowerCase();
  if (q.isEmpty) return countries;
  final digits = q.replaceAll(RegExp(r'[^\d]'), '');
  return countries
      .where(
        (c) =>
            c.name.toLowerCase().contains(q) ||
            c.iso.toLowerCase() == q ||
            (digits.isNotEmpty &&
                c.dialCode.replaceAll('+', '').startsWith(digits)),
      )
      .toList();
}

String describePhonePolicy(Map? policy, String Function(String code) nameOf) {
  final mode = phoneModeOf(policy);
  if (mode == 'all') return 'All countries';
  if (mode == 'qatar') return 'Qatar only (+974)';
  final codes =
      ((policy?['codes'] as List?) ?? const []).map((c) => '$c').toList();
  if (codes.isEmpty) return 'No country';
  return 'Selected countries: ${codes.map((c) => '${nameOf(c)} $c').join(', ')}';
}

// --- Service areas --------------------------------------------------------

const boundFields = ['minLat', 'maxLat', 'minLng', 'maxLng'];

int _rowSeq = 0;
String _rowKey() => 'area-${_rowSeq += 1}';

class AreaRow {
  AreaRow({
    required this.id,
    required this.name,
    required this.country,
    required this.sos,
    required this.services,
    required this.bounds,
    String? key,
  }) : key = key ?? _rowKey();

  final String key;
  String id;
  String name;
  String country;
  bool sos;
  bool services;
  Map<String, String> bounds;
}

String _num(dynamic v) => v == null ? '' : '$v';

List<AreaRow> areasToForm(List? areas) => [
  for (final a in (areas ?? const []).whereType<Map>())
    AreaRow(
      id: '${a['id'] ?? ''}',
      name: '${a['name'] ?? ''}',
      country: '${a['country'] ?? ''}',
      sos: a['sos'] == true,
      services: a['services'] == true,
      bounds: {
        for (final f in boundFields)
          f: _num(a['bounds'] is Map ? (a['bounds'] as Map)[f] : null),
      },
    ),
];

String _slug(String text) {
  var s = text.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]+'), '-');
  s = s.replaceAll(RegExp(r'^-+|-+$'), '');
  return s.length > 32 ? s.substring(0, 32) : s;
}

String _cut(String s, int n) => s.length > n ? s.substring(0, n) : s;

/// An id not used by the other rows ("sa", then "sa-2"...).
String uniqueAreaId(String base, List<AreaRow> rows) {
  final taken = rows.map((r) => r.id).toSet();
  final slug = _slug(base);
  final root = slug.isEmpty ? 'area' : slug;
  if (!taken.contains(root)) return root;
  for (var i = 2; i < 100; i++) {
    final candidate = '${_cut(root, 29)}-$i';
    if (!taken.contains(candidate)) return candidate;
  }
  return '${_cut(root, 20)}-${DateTime.now().millisecondsSinceEpoch}';
}

/// New row from a preset (or a blank custom one). New areas start switched off.
AreaRow newAreaRow(Map? preset, List<AreaRow> rows) {
  final b = preset?['bounds'] is Map ? preset!['bounds'] as Map : const {};
  final base =
      '${preset?['id'] ?? ''}'.isNotEmpty
          ? '${preset!['id']}'
          : ('${preset?['name'] ?? ''}'.isNotEmpty
              ? '${preset!['name']}'
              : 'area');
  return AreaRow(
    id: uniqueAreaId(base, rows),
    name: '${preset?['name'] ?? ''}',
    country: '${preset?['country'] ?? ''}',
    sos: false,
    services: false,
    bounds: {for (final f in boundFields) f: _num(b[f])},
  );
}

double? _parse(String s) => s.trim().isEmpty ? null : double.tryParse(s.trim());

List<Map<String, dynamic>> areasPayload(List<AreaRow> rows) => [
  for (final r in rows)
    {
      'id':
          r.id.isNotEmpty
              ? r.id
              : uniqueAreaId(r.name, rows.where((x) => x != r).toList()),
      'name': r.name.trim(),
      'country': r.country.trim().toUpperCase(),
      'sos': r.sos,
      'services': r.services,
      'bounds': {for (final f in boundFields) f: _parse(r.bounds[f] ?? '')},
    },
];

/// Same rules as the API's validateServiceAreas.
List<String> validateAreas(List<AreaRow> rows) {
  if (rows.isEmpty) {
    return [
      'Keep at least one area. To stop SOS somewhere, switch it off for that area.',
    ];
  }
  final errors = <String>[];
  final ids = <String>{};
  for (final r in rows) {
    final name = r.name.trim().isEmpty ? '(unnamed area)' : r.name.trim();
    if (r.name.trim().isEmpty) errors.add('Each area needs a name');
    if (ids.contains(r.id)) errors.add('Two areas share the id "${r.id}"');
    ids.add(r.id);
    final b = {for (final f in boundFields) f: _parse(r.bounds[f] ?? '')};
    if (b.values.any((v) => v == null || !v.isFinite)) {
      errors.add('$name: fill in all four boundaries with numbers');
      continue;
    }
    final minLat = b['minLat']!, maxLat = b['maxLat']!;
    final minLng = b['minLng']!, maxLng = b['maxLng']!;
    if (minLat < -90 || maxLat > 90 || minLng < -180 || maxLng > 180) {
      errors.add('$name: latitude is -90..90 and longitude -180..180');
    }
    if (minLat >= maxLat || minLng >= maxLng) {
      errors.add('$name: south must be below north, and west below east');
    }
    final c = r.country.trim();
    if (c.isNotEmpty && !RegExp(r'^[A-Za-z]{2}$').hasMatch(c)) {
      errors.add('$name: country is a 2-letter code (e.g. QA)');
    }
  }
  return errors.toSet().toList();
}

bool sosOffEverywhere(List<AreaRow> rows) =>
    rows.isNotEmpty && rows.every((r) => !r.sos);

/// Google Maps link to the middle of the rectangle, to check the boundary.
String? areaMapUrl(AreaRow row) {
  final b = {for (final f in boundFields) f: _parse(row.bounds[f] ?? '')};
  if (b.values.any((v) => v == null)) return null;
  final lat = ((b['minLat']! + b['maxLat']!) / 2).toStringAsFixed(4);
  final lng = ((b['minLng']! + b['maxLng']!) / 2).toStringAsFixed(4);
  final dLat = b['maxLat']! - b['minLat']!;
  final dLng = b['maxLng']! - b['minLng']!;
  final span = dLat > dLng ? dLat : dLng;
  final zoom =
      span > 15
          ? 5
          : span > 6
          ? 6
          : span > 2.5
          ? 8
          : span > 1
          ? 9
          : 10;
  return 'https://www.google.com/maps/@$lat,$lng,${zoom}z';
}

String _onOff(bool v) => v ? 'on' : 'off';

String _boundsText(Map b) =>
    'N ${b['maxLat']}, S ${b['minLat']}, W ${b['minLng']}, E ${b['maxLng']}';

/// What saving [next] changes compared with [before] (both API shapes).
List<String> describeAreaChanges(
  List? before,
  List<Map<String, dynamic>> next,
) {
  final old = {
    for (final a in (before ?? const []).whereType<Map>()) '${a['id']}': a,
  };
  final lines = <String>[];
  final nextIds = next.map((a) => '${a['id']}').toSet();
  for (final a in next) {
    final o = old['${a['id']}'];
    final name = a['name'];
    if (o == null) {
      lines.add(
        'Add area "$name" (${a['country']}): SOS ${_onOff(a['sos'] == true)}, '
        'services ${_onOff(a['services'] == true)}; ${_boundsText(a['bounds'] as Map)}',
      );
      continue;
    }
    if ('${o['name']}' != '$name') {
      lines.add('Rename "${o['name']}" to "$name"');
    }
    if ('${o['country'] ?? ''}' != '${a['country']}') {
      lines.add('$name: country ${o['country'] ?? '—'} → ${a['country']}');
    }
    if ((o['sos'] == true) != (a['sos'] == true)) {
      lines.add(
        '$name: SOS ${_onOff(o['sos'] == true)} → ${_onOff(a['sos'] == true)}',
      );
    }
    if ((o['services'] == true) != (a['services'] == true)) {
      lines.add(
        '$name: services ${_onOff(o['services'] == true)} → '
        '${_onOff(a['services'] == true)}',
      );
    }
    final ob = o['bounds'] is Map ? o['bounds'] as Map : const {};
    final nb = a['bounds'] as Map;
    final moved = boundFields.any((f) => _parse('${ob[f] ?? ''}') != nb[f]);
    if (moved) {
      lines.add('$name: boundary ${_boundsText(ob)} → ${_boundsText(nb)}');
    }
  }
  for (final e in old.entries) {
    if (!nextIds.contains(e.key)) lines.add('Remove area "${e.value['name']}"');
  }
  return lines;
}

// --- Support and on-call numbers ------------------------------------------

const maxOncallNumbers = 10;

/// "+974 7091 9191" -> "+97470919191"; 8 local digits get Qatar's code.
String tidyPhone(String? raw) {
  final cleaned = (raw ?? '').trim().replaceAll(RegExp(r'[\s()-]'), '');
  if (RegExp(r'^\d{8}$').hasMatch(cleaned)) return '$qatarCode$cleaned';
  if (RegExp(r'^00\d+$').hasMatch(cleaned)) return '+${cleaned.substring(2)}';
  return cleaned;
}

bool looksLikePhone(String raw) =>
    RegExp(r'^\+\d{8,15}$').hasMatch(tidyPhone(raw));

/// One number per line (commas also work); duplicates dropped, order kept.
List<String> parsePhoneLines(String text) {
  final seen = <String>{};
  return text
      .split(RegExp(r'[\n,;]+'))
      .map(tidyPhone)
      .where((p) => p.isNotEmpty && seen.add(p))
      .toList();
}

List<String> validateSupportNumbers(String support, String oncallText) {
  final errors = <String>[];
  if (support.trim().isNotEmpty && !looksLikePhone(support)) {
    errors.add(
      'The support number must be a full number with country code, like +974 7091 9191.',
    );
  }
  final oncall = parsePhoneLines(oncallText);
  final bad = oncall.where((p) => !looksLikePhone(p)).toList();
  if (bad.isNotEmpty) errors.add('Not valid numbers: ${bad.join(', ')}');
  if (oncall.length > maxOncallNumbers) {
    errors.add('At most $maxOncallNumbers on-call numbers.');
  }
  return errors;
}

/// Body for PUT /ops-settings. A blank field clears the admin value (null).
Map<String, dynamic> supportNumbersPayload(String support, String oncallText) {
  final oncall = parsePhoneLines(oncallText);
  return {
    'support_phone': support.trim().isNotEmpty ? tidyPhone(support) : null,
    'oncall_phones': oncall.isNotEmpty ? oncall : null,
  };
}

/// [support] and [oncall] are the API settings ({value, source}).
List<String> describeNumberChanges(
  Map? support,
  Map? oncall,
  Map<String, dynamic> body,
) {
  final lines = <String>[];
  final fromHere = support?['source'] == 'admin';
  final oldSupport = fromHere ? support!['value']?.toString() : null;
  final newSupport = body['support_phone'] as String?;
  if ((oldSupport ?? '') != (newSupport ?? '')) {
    final fallback =
        support?['source'] == 'env' || support?['source'] == 'admin'
            ? 'the server configuration\'s number (if any)'
            : 'the number built into the app';
    lines.add(
      newSupport == null
          ? 'Support number: remove $oldSupport; the app falls back to $fallback'
          : 'Support number: ${oldSupport ?? 'not set here'} → $newSupport',
    );
  }
  final oldOncall =
      oncall?['source'] == 'admin'
          ? ((oncall?['value'] as List?) ?? const []).map((e) => '$e').toList()
          : <String>[];
  final newOncall =
      (body['oncall_phones'] as List?)?.map((e) => '$e').toList() ?? <String>[];
  if (oldOncall.join(',') != newOncall.join(',')) {
    lines.add(
      newOncall.isEmpty
          ? 'On-call numbers: remove ${oldOncall.join(', ')}; falls back to the server configuration'
          : 'On-call numbers: ${oldOncall.isEmpty ? 'not set here' : oldOncall.join(', ')} → '
              '${newOncall.join(', ')}',
    );
  }
  return lines;
}

// --- Service bookings -----------------------------------------------------

/// The three timings, with the largest value the server accepts.
const bookingNumbers = {
  'slot_capacity': 50,
  'unanswered_minutes': 240,
  'reminder_minutes': 1440,
};

const bookingNumberLabels = {
  'slot_capacity': 'Bookings per time',
  'unanswered_minutes': 'Minutes before the staff alert',
  'reminder_minutes': 'Minutes before the reminder',
};

class BookingService {
  BookingService(this.type, this.enabled, this.allowNow);
  final String type;
  bool enabled;
  bool allowNow;
}

class BookingForm {
  BookingForm(this.services, this.numbers);
  final List<BookingService> services;

  /// slot_capacity, unanswered_minutes, reminder_minutes as typed.
  final Map<String, String> numbers;
}

BookingForm bookingToForm(Map? value) => BookingForm(
  [
    for (final s
        in ((value?['services'] as List?) ?? const []).whereType<Map>())
      BookingService(
        '${s['type']}',
        s['enabled'] != false,
        s['allow_now'] != false,
      ),
  ],
  {for (final k in bookingNumbers.keys) k: '${value?[k] ?? 0}'},
);

List<String> validateBooking(BookingForm form) {
  final errors = <String>[];
  if (!form.services.any((s) => s.enabled)) {
    errors.add('At least one service must stay on');
  }
  for (final e in bookingNumbers.entries) {
    final text = (form.numbers[e.key] ?? '').trim();
    final n = int.tryParse(text);
    if (n == null || n < 0 || n > e.value) {
      errors.add(
        '${bookingNumberLabels[e.key]}: a whole number from 0 to ${e.value}',
      );
    }
  }
  return errors;
}

Map<String, dynamic> bookingPayload(BookingForm form) => {
  'services': [
    for (final s in form.services)
      {'type': s.type, 'enabled': s.enabled, 'allow_now': s.allowNow},
  ],
  for (final k in bookingNumbers.keys) k: int.parse(form.numbers[k]!.trim()),
};

String _when(bool allowNow) =>
    allowNow ? 'now or a booked time' : 'booked time only';

List<String> describeBookingChanges(Map? before, Map<String, dynamic> next) {
  final lines = <String>[];
  final old = {
    for (final s
        in ((before?['services'] as List?) ?? const []).whereType<Map>())
      '${s['type']}': s,
  };
  for (final s in (next['services'] as List).cast<Map>()) {
    final o = old['${s['type']}'];
    final wasOn = o == null ? null : o['enabled'] != false;
    final wasNow = o == null ? null : o['allow_now'] != false;
    if (wasOn != s['enabled']) {
      lines.add(
        '${s['type']}: offered in the app ${_onOff(wasOn ?? false)} → ${_onOff(s['enabled'] == true)}',
      );
    }
    if (wasNow != s['allow_now'] && s['enabled'] == true) {
      lines.add(
        '${s['type']}: ${_when(wasNow ?? true)} → ${_when(s['allow_now'] == true)}',
      );
    }
  }
  for (final k in bookingNumbers.keys) {
    final o = before?[k];
    if ('${o ?? 0}' != '${next[k]}') {
      lines.add('${bookingNumberLabels[k]}: ${o ?? 0} → ${next[k]}');
    }
  }
  return lines;
}
