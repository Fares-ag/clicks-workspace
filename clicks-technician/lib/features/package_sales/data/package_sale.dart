import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:intl/intl.dart' hide TextDirection;

/// Packages a technician sells (Settings > Sell a package). The server's
/// rules are in clicks-api/clicks-shared/services/packageSales.js.

String _s(Object? v) => v?.toString() ?? '';

num _n(Object? v) {
  if (v is num) return v;
  return num.tryParse(_s(v)) ?? 0;
}

DateTime? _date(Object? v) {
  final text = _s(v);
  if (text.isEmpty) return null;
  return DateTime.tryParse(text)?.toLocal();
}

Map<String, dynamic> _map(Object? v) =>
    v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

List<Map<String, dynamic>> _list(Object? v) =>
    v is List
        ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList()
        : <Map<String, dynamic>>[];

/// "QAR 149" / "١٤٩ ر.ق": whole amounts without decimals.
String saleMoney(num value, [String currency = 'QAR']) {
  final whole = value == value.roundToDouble();
  final text = NumberFormat(whole ? '#,##0' : '#,##0.00', 'en').format(value);
  return money(text, currency: currency.isEmpty ? 'QAR' : currency);
}

/// How the customer pays: cash or the card machine (to the technician), or
/// Fawran (to Sanad, confirmed by finance). There is no payment link.
enum SaleMethod {
  cash('cash'),
  card('card'),
  fawran('fawran');

  const SaleMethod(this.wire);
  final String wire;

  static SaleMethod? fromWire(Object? raw) {
    final text = _s(raw);
    for (final m in values) {
      if (m.wire == text) return m;
    }
    return null;
  }

  String get label => switch (this) {
    SaleMethod.cash => t('Cash'),
    SaleMethod.card => t('Card machine'),
    SaleMethod.fawran => t('Fawran'),
  };

  /// How it was paid, in a sales list.
  String get paidLabel => switch (this) {
    SaleMethod.cash => t('Cash'),
    SaleMethod.card => t('Card machine'),
    SaleMethod.fawran => t('Fawran'),
  };
}

/// Where a sale stands. Only a Fawran sale waits (for finance); anything the
/// app does not know, such as an old 'waiting_payment', reads as [unknown].
enum SaleStatus {
  waitingFinance('waiting_finance'),
  paid('paid'),
  notPaid('not_paid'),
  notReceived('not_received'),
  refunding('refunding'),
  cancelled('cancelled'),
  unknown('');

  const SaleStatus(this.wire);
  final String wire;

  static SaleStatus fromWire(Object? raw) {
    final text = _s(raw);
    for (final s in values) {
      if (s.wire == text && s != SaleStatus.unknown) return s;
    }
    return SaleStatus.unknown;
  }

  bool get waiting => this == SaleStatus.waitingFinance;
}

class SaleCar {
  const SaleCar({
    required this.id,
    required this.label,
    required this.plate,
    this.packages = const [],
    this.waitingSaleId,
    this.waitingStatus = SaleStatus.unknown,
    this.waitingPlanName = '',
  });

  final String id;

  /// "Audi A6".
  final String label;
  final String plate;

  /// The packages on this car now.
  final List<CarPackage> packages;

  /// A Fawran sale on this car still waiting for finance.
  final String? waitingSaleId;
  final SaleStatus waitingStatus;
  final String waitingPlanName;

  /// "Audi A6 · 129874".
  String get title => [label, plate].where((e) => e.isNotEmpty).join(' · ');

  factory SaleCar.parse(Map<String, dynamic> j) {
    final waiting = j['waiting_sale'];
    final w = _map(waiting);
    return SaleCar(
      id: _s(j['id']),
      label: _s(j['label']),
      plate: _s(j['plate']),
      packages: _list(j['packages']).map(CarPackage.parse).toList(),
      waitingSaleId: waiting is Map ? _s(w['id']) : null,
      waitingStatus: SaleStatus.fromWire(w['status']),
      waitingPlanName: _s(w['plan_name']),
    );
  }
}

class CarPackage {
  const CarPackage({required this.name, required this.nameAr, this.endsAt});

  final String name;
  final String nameAr;
  final DateTime? endsAt;

  String get shownName => appIsArabic && nameAr.isNotEmpty ? nameAr : name;

  factory CarPackage.parse(Map<String, dynamic> j) => CarPackage(
    name: _s(j['plan_name']),
    nameAr: _s(j['plan_name_ar']),
    endsAt: _date(j['ends_at']),
  );
}

class SaleCustomer {
  const SaleCustomer({
    required this.id,
    required this.name,
    required this.firstName,
    required this.phone,
    required this.hasApp,
  });

  final String id;
  final String name;
  final String firstName;
  final String phone;

  /// False for an account a technician or the office made that its owner
  /// has not signed in to yet.
  final bool hasApp;

  String get initials {
    final words = name.trim().split(RegExp(r'\s+')).where((w) => w.isNotEmpty);
    return words.take(2).map((w) => w.substring(0, 1).toUpperCase()).join();
  }

  factory SaleCustomer.parse(Map<String, dynamic> j) => SaleCustomer(
    id: _s(j['id']),
    name: _s(j['name']),
    firstName: _s(j['first_name']),
    phone: _s(j['phone']),
    hasApp: j['has_app'] != false,
  );
}

/// The answer to "who has this number?".
class CustomerLookup {
  const CustomerLookup({
    required this.found,
    required this.phone,
    this.customer,
    this.cars = const [],
  });

  final bool found;

  /// The number as the server reads it (+974...).
  final String phone;
  final SaleCustomer? customer;
  final List<SaleCar> cars;

  factory CustomerLookup.parse(Object? raw) {
    final j = _map(raw);
    return CustomerLookup(
      found: j['found'] == true,
      phone: _s(j['phone']),
      customer:
          j['customer'] is Map ? SaleCustomer.parse(_map(j['customer'])) : null,
      cars: _list(j['vehicles']).map(SaleCar.parse).toList(),
    );
  }
}

class PlanInterval {
  const PlanInterval({
    required this.interval,
    required this.months,
    required this.price,
    this.included = const [],
  });

  /// "month" or "year".
  final String interval;
  final int months;
  final num price;
  final List<PlanAllowance> included;

  factory PlanInterval.parse(Map<String, dynamic> j) => PlanInterval(
    interval: _s(j['interval']),
    months: _n(j['duration_months']).toInt(),
    price: _n(j['price']),
    included: _list(j['included']).map(PlanAllowance.parse).toList(),
  );
}

class PlanAllowance {
  const PlanAllowance({
    required this.serviceTypes,
    required this.quota,
    required this.per,
  });

  final List<String> serviceTypes;
  final int quota;

  /// "period", "week" or "month".
  final String per;

  factory PlanAllowance.parse(Map<String, dynamic> j) => PlanAllowance(
    serviceTypes:
        (j['service_types'] is List)
            ? (j['service_types'] as List).map(_s).toList()
            : const [],
    quota: _n(j['quota']).toInt(),
    per: _s(j['per']).isEmpty ? 'period' : _s(j['per']),
  );
}

/// Why a package cannot be sold for this car.
enum PlanBlock { none, onThisCar, kindTaken, saleWaiting }

class SalePlan {
  const SalePlan({
    required this.id,
    required this.code,
    required this.nameEn,
    required this.nameAr,
    required this.category,
    required this.descriptionEn,
    required this.descriptionAr,
    required this.discountPercent,
    required this.intervals,
    required this.block,
    this.blockedUntil,
  });

  final String id;
  final String code;
  final String nameEn;
  final String nameAr;
  final String category;
  final String descriptionEn;
  final String descriptionAr;
  final num discountPercent;
  final List<PlanInterval> intervals;
  final PlanBlock block;
  final DateTime? blockedUntil;

  bool get available => block == PlanBlock.none;
  String get name => appIsArabic && nameAr.isNotEmpty ? nameAr : nameEn;
  String get description =>
      appIsArabic && descriptionAr.isNotEmpty ? descriptionAr : descriptionEn;

  PlanInterval? intervalFor(String interval) {
    for (final row in intervals) {
      if (row.interval == interval) return row;
    }
    return null;
  }

  /// The month price first: the one technicians sell most.
  PlanInterval? get firstInterval {
    if (intervals.isEmpty) return null;
    return intervalFor('month') ?? intervals.first;
  }

  factory SalePlan.parse(Map<String, dynamic> j) => SalePlan(
    id: _s(j['id']),
    code: _s(j['code']),
    nameEn: _s(j['name_en']),
    nameAr: _s(j['name_ar']),
    category: _s(j['category']),
    descriptionEn: _s(j['description_en']),
    descriptionAr: _s(j['description_ar']),
    discountPercent: _n(j['discount_percent']),
    intervals: _list(j['intervals']).map(PlanInterval.parse).toList(),
    block: switch (_s(j['blocked'])) {
      'on_this_car' => PlanBlock.onThisCar,
      'kind_taken' => PlanBlock.kindTaken,
      'sale_waiting' => PlanBlock.saleWaiting,
      _ => PlanBlock.none,
    },
    blockedUntil: _date(j['blocked_until']),
  );
}

class PlanCategory {
  const PlanCategory({
    required this.code,
    required this.nameEn,
    required this.nameAr,
  });

  final String code;
  final String nameEn;
  final String nameAr;

  String get name => appIsArabic && nameAr.isNotEmpty ? nameAr : nameEn;

  factory PlanCategory.parse(Map<String, dynamic> j) => PlanCategory(
    code: _s(j['code']),
    nameEn: _s(j['name_en']),
    nameAr: _s(j['name_ar']),
  );
}

/// What a car can be sold, and how the customer can pay.
class SaleOptions {
  const SaleOptions({
    required this.customer,
    required this.car,
    required this.plans,
    required this.categories,
    required this.currency,
    required this.methods,
    required this.fawranNumber,
    required this.cashBalance,
  });

  final SaleCustomer customer;
  final SaleCar car;
  final List<SalePlan> plans;
  final List<PlanCategory> categories;
  final String currency;
  final Set<SaleMethod> methods;
  final String fawranNumber;
  final num cashBalance;

  factory SaleOptions.parse(Object? raw) {
    final j = _map(raw);
    final m = _map(j['methods']);
    return SaleOptions(
      customer: SaleCustomer.parse(_map(j['customer'])),
      car: SaleCar.parse(_map(j['vehicle'])),
      plans: _list(j['plans']).map(SalePlan.parse).toList(),
      categories: _list(j['categories']).map(PlanCategory.parse).toList(),
      currency: _s(j['currency']).isEmpty ? 'QAR' : _s(j['currency']),
      methods: {
        for (final method in SaleMethod.values)
          if (m[method.wire] == true) method,
      },
      fawranNumber: _s(j['fawran_number']),
      cashBalance: _n(j['cash_balance']),
    );
  }
}

/// One sale, as the server reports it.
class PackageSale {
  const PackageSale({
    required this.id,
    required this.number,
    required this.status,
    required this.planName,
    required this.planNameAr,
    required this.months,
    required this.price,
    required this.currency,
    required this.customerName,
    required this.customerFirstName,
    required this.customerPhone,
    required this.carLabel,
    required this.plate,
    required this.method,
    required this.reference,
    required this.financeNote,
    required this.jobReference,
    this.createdAt,
    this.paidAt,
    this.validUntil,
    this.customerHasApp = true,
    this.endedReason = '',
  });

  final String id;

  /// "PKG-00012".
  final String number;
  final SaleStatus status;
  final String planName;
  final String planNameAr;
  final int months;
  final num price;
  final String currency;
  final String customerName;
  final String customerFirstName;
  final String customerPhone;
  final String carLabel;
  final String plate;
  final SaleMethod? method;
  final String reference;
  final String financeNote;
  final String jobReference;
  final DateTime? createdAt;
  final DateTime? paidAt;
  final DateTime? validUntil;

  /// False for an account made at the sale that its owner has not signed
  /// in to yet.
  final bool customerHasApp;

  /// Why an unpaid offer ended: 'technician' (they cancelled a waiting
  /// Fawran offer) or '' (anything else).
  final String endedReason;

  String get shownPlanName =>
      appIsArabic && planNameAr.isNotEmpty ? planNameAr : planName;
  String get car => [carLabel, plate].where((e) => e.isNotEmpty).join(' · ');
  String get priceText => saleMoney(price, currency);

  static PackageSale? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final j = Map<String, dynamic>.from(raw);
    final id = _s(j['id']);
    if (id.isEmpty) return null;
    final plan = _map(j['plan']);
    final customer = _map(j['customer']);
    final vehicle = _map(j['vehicle']);
    final finance = _map(j['finance']);
    final job = _map(j['job']);
    return PackageSale(
      id: id,
      number: _s(j['number']),
      status: SaleStatus.fromWire(j['status']),
      planName: _s(plan['name']),
      planNameAr: _s(plan['name_ar']),
      months: _n(j['duration_months']).toInt(),
      price: _n(j['price']),
      currency: _s(j['currency']).isEmpty ? 'QAR' : _s(j['currency']),
      customerName: _s(customer['name']),
      customerFirstName: _s(customer['first_name']),
      customerPhone: _s(customer['phone']),
      carLabel: _s(vehicle['label']),
      plate: _s(vehicle['plate']),
      method: SaleMethod.fromWire(j['method']),
      reference: _s(j['reference']),
      financeNote: _s(finance['note']),
      jobReference: _s(job['reference']),
      createdAt: _date(j['created_at']),
      paidAt: _date(j['paid_at']),
      validUntil: _date(j['valid_until']),
      customerHasApp: customer['has_app'] != false,
      endedReason: _s(j['ended_reason']),
    );
  }
}

class SalesSummary {
  const SalesSummary({
    this.monthCount = 0,
    this.monthTotal = 0,
    this.waitingFinance = 0,
    this.currency = 'QAR',
  });

  final int monthCount;
  final num monthTotal;
  final int waitingFinance;
  final String currency;

  factory SalesSummary.parse(Object? raw) {
    final j = _map(raw);
    return SalesSummary(
      monthCount: _n(j['month_count']).toInt(),
      monthTotal: _n(j['month_total']),
      waitingFinance: _n(j['waiting_finance']).toInt(),
      currency: _s(j['currency']).isEmpty ? 'QAR' : _s(j['currency']),
    );
  }
}

class SalesPage {
  const SalesPage({required this.sales, required this.summary});

  final List<PackageSale> sales;
  final SalesSummary summary;

  factory SalesPage.parse(Object? raw) {
    final j = _map(raw);
    final rows = j['sales'] is List ? j['sales'] as List : const [];
    return SalesPage(
      sales: rows.map(PackageSale.tryParse).whereType<PackageSale>().toList(),
      summary: SalesSummary.parse(j['summary']),
    );
  }
}

/// The line under "My package sales" in Settings.
class SalesCount {
  const SalesCount({
    this.enabled = false,
    this.monthCount = 0,
    this.waitingFinance = 0,
  });

  final bool enabled;
  final int monthCount;
  final int waitingFinance;

  factory SalesCount.parse(Object? raw) {
    final j = _map(raw);
    return SalesCount(
      enabled: j['enabled'] == true,
      monthCount: _n(j['month_count']).toInt(),
      waitingFinance: _n(j['waiting_finance']).toInt(),
    );
  }
}
