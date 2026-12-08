/// Membership package editor: API plan <-> form state, and the same checks
/// the admin API runs (so most mistakes show before saving). The server stays
/// the authority; its message is shown when it refuses.
/// A copy of the website's pages/Memberships/planForm.js.
library;

class IntervalDef {
  const IntervalDef(this.key, this.label, this.defaultMonths);
  final String key;
  final String label;
  final int defaultMonths;
}

const planIntervals = [
  IntervalDef('month', 'Monthly', 1),
  IntervalDef('year', 'Yearly', 12),
];

/// What an included quantity is for.
const planPeriods = {
  'period': 'For the whole package',
  'week': 'Every week',
  'month': 'Every month',
};

/// Used until the server's list arrives.
const defaultCategories = [
  {'code': 'wash', 'name_en': 'Car wash'},
  {'code': 'maintenance', 'name_en': 'Maintenance'},
  {'code': 'general', 'name_en': 'All-round'},
];

List<Map<String, dynamic>> categoryOptions(Map<String, dynamic>? meta) {
  final list = meta?['categories'];
  if (list is List && list.isNotEmpty) {
    return list
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
  }
  return defaultCategories.map((e) => Map<String, dynamic>.from(e)).toList();
}

final _codeRe = RegExp(r'^[a-z0-9][a-z0-9-]{1,31}$');

String _cleanPer(dynamic per) =>
    per == 'week' || per == 'month' ? per as String : 'period';

String _s(dynamic v) => v == null ? '' : v.toString();

List<String> _strings(dynamic v) =>
    v is List ? v.map((e) => e.toString()).toList() : <String>[];

int _rowSeq = 0;

class IncludedForm {
  IncludedForm({
    List<String>? serviceTypes,
    this.quota = '1',
    this.bucket = '',
    this.per = 'period',
  }) : serviceTypes = serviceTypes ?? [],
       id = ++_rowSeq;

  /// Keeps each row's text boxes with the row when another is removed.
  final int id;
  List<String> serviceTypes;
  String quota;
  String bucket;
  String per;
}

class BillingForm {
  BillingForm({
    required this.enabled,
    required this.priceQar,
    required this.durationMonths,
    required this.included,
  });
  bool enabled;
  String priceQar;
  String durationMonths;
  List<IncludedForm> included;
}

class PlanForm {
  PlanForm({
    required this.code,
    required this.nameEn,
    required this.nameAr,
    required this.category,
    required this.descriptionEn,
    required this.descriptionAr,
    required this.discountPercent,
    required this.eligibleServiceTypes,
    required this.coversEmergency,
    required this.active,
    required this.sortOrder,
    required this.intervals,
  });

  String code;
  String nameEn;
  String nameAr;
  String category;
  String descriptionEn;
  String descriptionAr;
  String discountPercent;
  List<String> eligibleServiceTypes;
  bool coversEmergency;
  bool active;
  String sortOrder;
  Map<String, BillingForm> intervals;

  /// A plan from the API (or null for a new one) -> editable form state.
  factory PlanForm.fromPlan(
    Map<String, dynamic>? plan,
    Map<String, dynamic>? meta, {
    int nextSortOrder = 0,
  }) {
    final rows =
        plan?['intervals'] is List ? plan!['intervals'] as List : const [];
    final intervals = <String, BillingForm>{};
    for (final def in planIntervals) {
      final row =
          rows
              .whereType<Map>()
              .where((r) => r['interval'] == def.key)
              .firstOrNull;
      intervals[def.key] = BillingForm(
        enabled: row != null,
        priceQar: row == null ? '' : _s(row['priceQar']),
        durationMonths: _s(row?['durationMonths'] ?? def.defaultMonths),
        included:
            (row?['included'] is List ? row!['included'] as List : const [])
                .whereType<Map>()
                .map(
                  (inc) => IncludedForm(
                    serviceTypes: _strings(inc['serviceTypes']),
                    quota: _s(inc['quota'] ?? 1),
                    bucket: _s(inc['bucket']),
                    per: _cleanPer(inc['per']),
                  ),
                )
                .toList(),
      );
    }
    if (plan == null) intervals['month']!.enabled = true;
    return PlanForm(
      code: _s(plan?['code']),
      nameEn: _s(plan?['name_en']),
      nameAr: _s(plan?['name_ar']),
      category:
          _s(plan?['category']).isEmpty ? 'general' : _s(plan?['category']),
      descriptionEn: _s(plan?['description_en']),
      descriptionAr: _s(plan?['description_ar']),
      discountPercent: _s(plan?['discountPercent'] ?? 10),
      eligibleServiceTypes:
          plan != null
              ? _strings(plan['eligibleServiceTypes'])
              : _strings(meta?['defaultDiscountServiceTypes']),
      coversEmergency: plan?['coversEmergency'] == true,
      active: plan == null ? true : plan['active'] != false,
      sortOrder: _s(plan?['sortOrder'] ?? nextSortOrder),
      intervals: intervals,
    );
  }

  /// Form state -> request body for POST / PATCH /api/subscription-plans.
  Map<String, dynamic> toPayload() {
    final sort = jsNumber(sortOrder);
    return {
      'code': code.trim().toLowerCase(),
      'name_en': nameEn.trim(),
      'name_ar': nameAr.trim(),
      'category': category.isEmpty ? 'general' : category,
      'description_en': descriptionEn.trim(),
      'description_ar': descriptionAr.trim(),
      'discountPercent': jsonNumber(jsNumber(discountPercent)),
      'eligibleServiceTypes': [...eligibleServiceTypes],
      'coversEmergency': coversEmergency,
      'active': active,
      'sortOrder': sort.isFinite ? jsonNumber(sort) : 0,
      'intervals': [
        for (final def in planIntervals)
          if (intervals[def.key]!.enabled)
            {
              'interval': def.key,
              'durationMonths': jsonNumber(
                jsNumber(intervals[def.key]!.durationMonths),
              ),
              'priceQar': jsonNumber(jsNumber(intervals[def.key]!.priceQar)),
              'included': [
                for (final inc in intervals[def.key]!.included)
                  {
                    'serviceTypes': [...inc.serviceTypes],
                    'quota': jsonNumber(jsNumber(inc.quota)),
                    'bucket': inc.bucket.trim(),
                    'per': _cleanPer(inc.per),
                  },
              ],
            },
      ],
    };
  }
}

/// JavaScript's Number(text): empty is 0, rubbish is NaN.
double jsNumber(String text) {
  final t = text.trim();
  if (t.isEmpty) return 0;
  return double.tryParse(t) ?? double.nan;
}

/// A whole number goes to the server as an int (as JSON would from the website).
num jsonNumber(double n) {
  if (!n.isFinite) return 0;
  return n == n.roundToDouble() ? n.toInt() : n;
}

bool _isInt(double n) => n.isFinite && n == n.roundToDouble();

/// Same rules as the admin API's planProblems(). Returns readable messages.
List<String> validatePlanForm(PlanForm form, [Map<String, dynamic>? limits]) {
  num lim(String k, num d) =>
      limits?[k] is num && limits![k] != 0 ? limits[k] as num : d;
  final maxPrice = lim('maxPriceQar', 100000);
  final maxQuota = lim('maxQuota', 1000);
  final maxMonths = lim('maxDurationMonths', 60);
  final maxPerWeek = lim('maxPerWeek', 21);
  final maxPerMonth = lim('maxPerMonth', 90);

  final errors = <String>[];
  final code = form.code.trim().toLowerCase();
  if (!_codeRe.hasMatch(code)) {
    errors.add(
      'Code must be 2-32 lowercase letters, digits or dashes (e.g. plus, gold-2026)',
    );
  }
  if (form.nameEn.trim().isEmpty) errors.add('English name is required');
  if (form.descriptionEn.trim().length > 600 ||
      form.descriptionAr.trim().length > 600) {
    errors.add('A description is at most 600 characters');
  }
  final discount = jsNumber(form.discountPercent);
  if (!discount.isFinite || discount < 0 || discount > 100) {
    errors.add('Discount must be between 0 and 100%');
  }
  var offered = 0;
  for (final def in planIntervals) {
    final row = form.intervals[def.key]!;
    if (!row.enabled) continue;
    offered++;
    final label = def.label;
    final months = jsNumber(row.durationMonths);
    if (!_isInt(months) || months < 1 || months > maxMonths) {
      errors.add(
        '$label: duration must be a whole number of months, 1-$maxMonths',
      );
    }
    final price = jsNumber(row.priceQar);
    if (!price.isFinite || price <= 0 || price > maxPrice) {
      errors.add(
        '$label: price must be more than 0 QAR (checkout cannot collect 0)',
      );
    }
    final buckets = <String>{};
    for (final inc in row.included) {
      if (inc.serviceTypes.isEmpty) {
        errors.add('$label: every included item needs at least one service');
      }
      final quota = jsNumber(inc.quota);
      if (!_isInt(quota) || quota < 1 || quota > maxQuota) {
        errors.add(
          '$label: included quantity must be a whole number, 1-$maxQuota',
        );
      }
      final per = _cleanPer(inc.per);
      if (per == 'week' && quota > maxPerWeek) {
        errors.add('$label: at most $maxPerWeek visits a week can be included');
      }
      if (per == 'month' && quota > maxPerMonth) {
        errors.add(
          '$label: at most $maxPerMonth visits a month can be included',
        );
      }
      final bucket = inc.bucket.trim();
      final key =
          bucket.isNotEmpty
              ? bucket
              : (inc.serviceTypes.isNotEmpty ? inc.serviceTypes.first : '');
      if (key.isNotEmpty && buckets.contains(key)) {
        errors.add(
          '$label: two included items share the counter "$key"; give each its own',
        );
      }
      buckets.add(key);
    }
  }
  if (form.active && offered == 0) {
    errors.add(
      'An active plan needs at least one billing option (monthly or yearly)',
    );
  }
  return errors.toSet().toList();
}

/// Every service name worth offering: the catalog's plus any already on the plan.
List<String> serviceOptions(Map<String, dynamic>? meta, PlanForm form) {
  final names = <String>{..._strings(meta?['serviceTypes'])};
  names.addAll(form.eligibleServiceTypes);
  for (final row in form.intervals.values) {
    for (final inc in row.included) {
      names.addAll(inc.serviceTypes);
    }
  }
  return names.toList();
}

/// "2× Car Wash - Full, 4× wash (any of 4) a week" for one billing option.
String includedSummary(Map<String, dynamic>? row) {
  final list = row?['included'] is List ? row!['included'] as List : const [];
  final items =
      list.whereType<Map>().map((inc) {
        final types = _strings(inc['serviceTypes']);
        final every =
            inc['per'] == 'week'
                ? ' a week'
                : inc['per'] == 'month'
                ? ' a month'
                : '';
        final quota = _s(inc['quota']);
        if (types.length <= 1) {
          return '$quota× ${types.isEmpty ? '?' : types.first}$every';
        }
        final bucket = _s(inc['bucket']).trim();
        return '$quota× ${bucket.isEmpty ? types.first : bucket} (any of ${types.length})$every';
      }).toList();
  return items.isEmpty ? 'Discount only' : items.join(', ');
}
