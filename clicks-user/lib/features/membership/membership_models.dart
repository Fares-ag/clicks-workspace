class MembershipPlanInterval {
  final String interval;
  final int durationMonths;
  final num priceQar;
  final List<MembershipIncluded> included;

  const MembershipPlanInterval({
    required this.interval,
    required this.durationMonths,
    required this.priceQar,
    required this.included,
  });

  factory MembershipPlanInterval.fromJson(Map<String, dynamic> json) {
    final includedRaw = json['included'];
    return MembershipPlanInterval(
      interval: json['interval']?.toString() ?? 'month',
      durationMonths: int.tryParse('${json['durationMonths']}') ?? 1,
      priceQar: num.tryParse('${json['priceQar']}') ?? 0,
      included: includedRaw is List
          ? includedRaw
              .whereType<Map>()
              .map((e) => MembershipIncluded.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const [],
    );
  }
}

class MembershipIncluded {
  final List<String> serviceTypes;
  final int quota;
  final String bucket;

  /// What [quota] is for: the whole package ('period'), each package 'week'
  /// or each package 'month'.
  final String per;

  const MembershipIncluded({
    required this.serviceTypes,
    required this.quota,
    required this.bucket,
    this.per = 'period',
  });

  factory MembershipIncluded.fromJson(Map<String, dynamic> json) {
    final types = json['serviceTypes'];
    final per = json['per']?.toString() ?? 'period';
    return MembershipIncluded(
      serviceTypes: types is List ? types.map((e) => e.toString()).toList() : const [],
      quota: int.tryParse('${json['quota']}') ?? 0,
      bucket: json['bucket']?.toString() ?? '',
      per: per == 'week' || per == 'month' ? per : 'period',
    );
  }
}

/// A kind of package the customer can filter by ("Car wash", "Maintenance").
class MembershipCategory {
  final String code;
  final String nameEn;
  final String nameAr;

  const MembershipCategory({
    required this.code,
    required this.nameEn,
    required this.nameAr,
  });

  factory MembershipCategory.fromJson(Map<String, dynamic> json) {
    return MembershipCategory(
      code: json['code']?.toString() ?? 'general',
      nameEn: json['name_en']?.toString() ?? '',
      nameAr: json['name_ar']?.toString() ?? '',
    );
  }

  String localizedName(bool arabic) =>
      arabic && nameAr.trim().isNotEmpty ? nameAr : nameEn;
}

/// What is left of one allowance right now, as the server counts it.
class MembershipAllowance {
  final List<String> serviceTypes;
  final String key;
  final int quota;
  final String per;
  final int used;
  final int remaining;

  /// When the count starts again (weekly and monthly allowances), if that is
  /// before the package ends.
  final DateTime? resetsAt;

  const MembershipAllowance({
    required this.serviceTypes,
    required this.key,
    required this.quota,
    required this.per,
    required this.used,
    required this.remaining,
    this.resetsAt,
  });

  factory MembershipAllowance.fromJson(Map<String, dynamic> json) {
    final types = json['serviceTypes'];
    return MembershipAllowance(
      serviceTypes: types is List ? types.map((e) => e.toString()).toList() : const [],
      key: json['key']?.toString() ?? '',
      quota: int.tryParse('${json['quota']}') ?? 0,
      per: json['per']?.toString() ?? 'period',
      used: int.tryParse('${json['used']}') ?? 0,
      remaining: int.tryParse('${json['remaining']}') ?? 0,
      resetsAt: DateTime.tryParse(json['resets_at']?.toString() ?? '')?.toLocal(),
    );
  }

  /// The plan row this allowance belongs to, for naming it.
  MembershipIncluded get asIncluded => MembershipIncluded(
        serviceTypes: serviceTypes,
        quota: quota,
        bucket: key,
        per: per,
      );
}

class MembershipPlan {
  final String id;
  final String code;
  final String nameEn;
  final String nameAr;

  /// The kind of package ('wash', 'maintenance', 'general'). A car holds one
  /// live package of each kind.
  final String category;
  final String descriptionEn;
  final String descriptionAr;
  final num discountPercent;
  final List<String> eligibleServiceTypes;
  final List<MembershipPlanInterval> intervals;
  /// Admin-controlled: do roadside emergencies (SOS, towing, jump start) count?
  final bool coversEmergency;
  /// Service types this plan never covers (shown under "What's included").
  final List<String> excludedServiceTypes;

  /// The currency the prices are in ("QAR"); null from an older server.
  final String? currency;

  const MembershipPlan({
    required this.id,
    required this.code,
    required this.nameEn,
    required this.nameAr,
    required this.discountPercent,
    required this.eligibleServiceTypes,
    required this.intervals,
    this.category = 'general',
    this.descriptionEn = '',
    this.descriptionAr = '',
    this.coversEmergency = false,
    this.excludedServiceTypes = const ['SOS', 'Towing', 'Jump Start', 'Breakdown Vehicle'],
    this.currency,
  });

  factory MembershipPlan.fromJson(Map<String, dynamic> json) {
    final intervals = json['intervals'];
    final eligible = json['eligibleServiceTypes'];
    final coverage = json['coverage'];
    final excluded = coverage is Map ? coverage['excluded_service_types'] : null;
    final covers = json['coversEmergency'] == true ||
        (coverage is Map && coverage['covers_emergency'] == true);
    return MembershipPlan(
      currency: json['currency']?.toString(),
      coversEmergency: covers,
      excludedServiceTypes: excluded is List
          ? excluded.map((e) => e.toString()).toList()
          : covers
              ? const []
              : const ['SOS', 'Towing', 'Jump Start', 'Breakdown Vehicle'],
      id: (json['id'] ?? json['_id'])?.toString() ?? '',
      code: json['code']?.toString() ?? '',
      nameEn: json['name_en']?.toString() ?? '',
      nameAr: json['name_ar']?.toString() ?? '',
      category: json['category']?.toString() ?? 'general',
      descriptionEn: json['description_en']?.toString() ?? '',
      descriptionAr: json['description_ar']?.toString() ?? '',
      discountPercent: num.tryParse('${json['discountPercent']}') ?? 0,
      eligibleServiceTypes:
          eligible is List ? eligible.map((e) => e.toString()).toList() : const [],
      intervals: intervals is List
          ? intervals
              .whereType<Map>()
              .map((e) => MembershipPlanInterval.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const [],
    );
  }

  String localizedDescription(bool arabic) =>
      (arabic && descriptionAr.trim().isNotEmpty ? descriptionAr : descriptionEn).trim();

  MembershipPlanInterval? skuFor(String interval) {
    for (final row in intervals) {
      if (row.interval == interval) return row;
    }
    return null;
  }

  String localizedName(bool arabic) =>
      arabic && nameAr.trim().isNotEmpty ? nameAr : nameEn;

  /// Checkout requires a real SubscriptionPlan `_id` from the API.
  bool get canCheckout =>
      RegExp(r'^[a-f0-9]{24}$', caseSensitive: false).hasMatch(id);
}

const _discountEligible = [
  'Battery Change',
  'Oil Change',
  'Full Service',
  'Car Wash - Interior',
  'Car Wash - Exterior',
  'Car Wash - Full',
  'Tyre Change',
  'Punctured Tyre Repair',
  'Car Wash - Full Polish',
  'Car Tinting',
];

const _washTypes = [
  'Car Wash - Interior',
  'Car Wash - Exterior',
  'Car Wash - Full',
  'Car Wash - Full Polish',
];

/// Same Basic / Plus catalog as clicks-shared `membershipPlans.js`.
/// Used when the live API has not launched membership yet.
const defaultMembershipPlans = [
  MembershipPlan(
    id: 'preview-basic',
    code: 'basic',
    nameEn: 'Basic',
    nameAr: 'أساسي',
    discountPercent: 10,
    eligibleServiceTypes: _discountEligible,
    intervals: [
      MembershipPlanInterval(
        interval: 'month',
        durationMonths: 1,
        priceQar: 29,
        included: [
          MembershipIncluded(
            serviceTypes: ['Car Wash - Exterior'],
            quota: 1,
            bucket: 'wash-exterior',
          ),
        ],
      ),
      MembershipPlanInterval(
        interval: 'year',
        durationMonths: 12,
        priceQar: 199,
        included: [
          MembershipIncluded(
            serviceTypes: ['Car Wash - Exterior'],
            quota: 2,
            bucket: 'wash-exterior',
          ),
          MembershipIncluded(
            serviceTypes: ['Oil Change'],
            quota: 1,
            bucket: 'oil',
          ),
        ],
      ),
    ],
  ),
  MembershipPlan(
    id: 'preview-plus',
    code: 'plus',
    nameEn: 'Plus',
    nameAr: 'بلس',
    discountPercent: 15,
    eligibleServiceTypes: _discountEligible,
    intervals: [
      MembershipPlanInterval(
        interval: 'month',
        durationMonths: 1,
        priceQar: 39,
        included: [
          MembershipIncluded(
            serviceTypes: _washTypes,
            quota: 1,
            bucket: 'wash',
          ),
        ],
      ),
      MembershipPlanInterval(
        interval: 'year',
        durationMonths: 12,
        priceQar: 299,
        included: [
          MembershipIncluded(
            serviceTypes: _washTypes,
            quota: 4,
            bucket: 'wash',
          ),
          MembershipIncluded(
            serviceTypes: ['Oil Change'],
            quota: 2,
            bucket: 'oil',
          ),
          MembershipIncluded(
            serviceTypes: ['Battery Change'],
            quota: 1,
            bucket: 'battery',
          ),
        ],
      ),
    ],
  ),
];

class MembershipUsage {
  final String bucket;
  final String serviceType;
  final int used;

  const MembershipUsage({
    required this.bucket,
    required this.serviceType,
    required this.used,
  });

  factory MembershipUsage.fromJson(Map<String, dynamic> json) {
    return MembershipUsage(
      bucket: json['bucket']?.toString() ?? '',
      serviceType: json['serviceType']?.toString() ?? '',
      used: int.tryParse('${json['used']}') ?? 0,
    );
  }
}

class CustomerMembership {
  final String id;
  final String status;
  final String interval;

  /// How many months the package runs, when the server says (3 for a
  /// three-month package sold under the "month" interval).
  final int? durationMonths;
  final String planCode;
  final String planName;

  /// The package's Arabic name ("" when the server did not send one).
  final String planNameAr;
  final String category;
  final num priceQar;
  final num discountPercent;
  final List<MembershipIncluded> included;
  final List<String> eligibleServiceTypes;
  final List<MembershipUsage> usage;

  /// What is left of each allowance now. Empty from a server that does not
  /// send it yet; [usage] is then all there is.
  final List<MembershipAllowance> allowances;
  final String? startDate;
  final String? endDate;
  final String? vehicleId;
  final String? vehiclePlate;

  /// "Audi A6", when the server sent the car.
  final String vehicleName;
  /// Cancelled by the customer: stays active until [endDate], then ends.
  final bool cancelAtPeriodEnd;

  /// The card is charged again when this period ends, and the package runs
  /// on. False for a package with no card plan behind it (given by staff,
  /// bought before renewal existed) and once renewal has been stopped.
  final bool autoRenew;

  /// The currency [priceQar] is in; null from an older server.
  final String? currency;

  const CustomerMembership({
    required this.id,
    required this.status,
    required this.interval,
    required this.planCode,
    required this.planName,
    required this.priceQar,
    required this.discountPercent,
    required this.included,
    required this.eligibleServiceTypes,
    required this.usage,
    this.planNameAr = '',
    this.category = 'general',
    this.durationMonths,
    this.allowances = const [],
    this.startDate,
    this.endDate,
    this.vehicleId,
    this.vehiclePlate,
    this.vehicleName = '',
    this.cancelAtPeriodEnd = false,
    this.autoRenew = false,
    this.currency,
  });

  /// Whether the server says this package renews. A server that does not
  /// say it in so many words (the one deployed on 25 Nov 2026) still sends
  /// the card plan it opened at SkipCash: a plan that nobody has stopped
  /// means the next charge will come.
  static bool _renews(Map<String, dynamic> json) {
    if (json['status']?.toString() != 'active') return false;
    if (json['cancel_at_period_end'] == true) return false;
    final said = json['auto_renew'];
    if (said is bool) return said;
    final card = json['skipcash'];
    if (card is! Map) return false;
    final plan = card['recurring_subscription_id']?.toString().trim() ?? '';
    final stopped = card['recurring_cancelled_at'];
    return plan.isNotEmpty &&
        (stopped == null || stopped.toString().trim().isEmpty);
  }

  factory CustomerMembership.fromJson(Map<String, dynamic> json) {
    final included = json['included'];
    final usage = json['usage'];
    final eligible = json['eligibleServiceTypes'];
    final vehicle = json['vehicle'];
    final allowances = json['allowances'];
    return CustomerMembership(
      currency: json['currency']?.toString(),
      id: (json['id'] ?? json['_id'])?.toString() ?? '',
      status: json['status']?.toString() ?? '',
      interval: json['interval']?.toString() ?? 'month',
      durationMonths: int.tryParse('${json['durationMonths']}'),
      planCode: json['planCode']?.toString() ?? '',
      planName: json['planName']?.toString() ?? '',
      planNameAr: json['planNameAr']?.toString() ?? '',
      category: json['category']?.toString() ?? 'general',
      allowances: allowances is List
          ? allowances
              .whereType<Map>()
              .map((e) => MembershipAllowance.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const [],
      vehicleName: vehicle is Map
          ? [vehicle['make'], vehicle['model']]
              .map((v) => v?.toString().trim() ?? '')
              .where((v) => v.isNotEmpty)
              .join(' ')
          : '',
      priceQar: num.tryParse('${json['priceQar']}') ?? 0,
      discountPercent: num.tryParse('${json['discountPercent']}') ?? 0,
      included: included is List
          ? included
              .whereType<Map>()
              .map((e) => MembershipIncluded.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const [],
      eligibleServiceTypes:
          eligible is List ? eligible.map((e) => e.toString()).toList() : const [],
      usage: usage is List
          ? usage
              .whereType<Map>()
              .map((e) => MembershipUsage.fromJson(Map<String, dynamic>.from(e)))
              .toList()
          : const [],
      startDate: json['startDate']?.toString(),
      endDate: json['endDate']?.toString(),
      vehicleId: json['customer_vehicle_id']?.toString() ??
          (vehicle is Map ? vehicle['id']?.toString() : null),
      vehiclePlate: vehicle is Map ? vehicle['plate']?.toString() : null,
      cancelAtPeriodEnd: json['cancel_at_period_end'] == true,
      autoRenew: _renews(json),
    );
  }

  bool get isActive => status == 'active';
  bool get isExpired => status == 'expired';

  /// The package's name in the app's language.
  String localizedName(bool arabic) =>
      arabic && planNameAr.trim().isNotEmpty ? planNameAr : planName;
}

enum MembershipCoverKind { none, included, discounted }

class MembershipCover {
  final MembershipCoverKind kind;
  final String planName;
  final String planNameAr;
  final num discountPercent;

  const MembershipCover({
    required this.kind,
    this.planName = '',
    this.planNameAr = '',
    this.discountPercent = 0,
  });

  /// The covering package's name in the app's language.
  String localizedPlanName(bool arabic) =>
      arabic && planNameAr.trim().isNotEmpty ? planNameAr : planName;

  static const none = MembershipCover(kind: MembershipCoverKind.none);
}

const _emergencyTypes = {
  'SOS',
  'Towing',
  'Jump Start',
  'Jump start',
  'Breakdown Vehicle',
};

/// What the customer's packages do for a service, for the pill on the
/// Services screen. Every live package counts (a car can hold a wash package
/// and a maintenance package): an included visit wins, else the best discount.
MembershipCover coverForService({
  required String serviceType,
  required List<CustomerMembership> subscriptions,
}) {
  if (_emergencyTypes.contains(serviceType) ||
      serviceType.toLowerCase().contains('sos')) {
    return MembershipCover.none;
  }
  MembershipCover? discounted;
  for (final sub in subscriptions) {
    if (!sub.isActive) continue;
    if (_hasVisitLeft(sub, serviceType)) {
      return MembershipCover(
        kind: MembershipCoverKind.included,
        planName: sub.planName,
        planNameAr: sub.planNameAr,
      );
    }
    if (sub.discountPercent > 0 &&
        sub.eligibleServiceTypes.contains(serviceType) &&
        (discounted == null || sub.discountPercent > discounted.discountPercent)) {
      discounted = MembershipCover(
        kind: MembershipCoverKind.discounted,
        planName: sub.planName,
        planNameAr: sub.planNameAr,
        discountPercent: sub.discountPercent,
      );
    }
  }
  return discounted ?? MembershipCover.none;
}

bool _hasVisitLeft(CustomerMembership sub, String serviceType) {
  // The server's count knows about weeks, months and visits on hold.
  if (sub.allowances.isNotEmpty) {
    return sub.allowances.any(
      (a) => a.serviceTypes.contains(serviceType) && a.remaining > 0,
    );
  }
  for (final row in sub.included) {
    if (!row.serviceTypes.contains(serviceType)) continue;
    final key = row.bucket.isNotEmpty
        ? row.bucket
        : (row.serviceTypes.isNotEmpty ? row.serviceTypes.first : '');
    var used = 0;
    for (final u in sub.usage) {
      if ((u.bucket.isNotEmpty && u.bucket == key) ||
          (u.serviceType.isNotEmpty && u.serviceType == key)) {
        used = u.used;
        break;
      }
    }
    if (row.quota - used > 0) return true;
  }
  return false;
}
