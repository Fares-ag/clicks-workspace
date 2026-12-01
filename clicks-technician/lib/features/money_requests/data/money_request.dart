/// A technician's request for purchase money, as the server sends it.
///
/// Technicians used to ask finance for money on WhatsApp. Now they ask in
/// the app, finance approves (sometimes a different amount) and sends it by
/// Fawran, and the app shows where each request is. Contract:
/// docs/specs/money-requests.md in the server repository.
library;

/// What the money is for. The wire value is the server's word.
///
/// Purchases are parts and battery stock only (owner, 1 Dec 2026).
enum MoneyPurpose {
  jobPart('job_part'),
  batteryStock('battery_stock');

  const MoneyPurpose(this.wire);

  final String wire;

  /// Parts may name the job they are for (optional); battery stock is for
  /// the van, never a job.
  bool get takesJob => this == jobPart;

  static MoneyPurpose? fromWire(Object? raw) {
    final value = raw?.toString().trim() ?? '';
    for (final purpose in MoneyPurpose.values) {
      if (purpose.wire == value) return purpose;
    }
    return null;
  }
}

/// Where a request is. `waiting` → `approved` → `sent`; `refused` and
/// `cancelled` end it early.
enum MoneyStatus {
  waiting('waiting'),
  approved('approved'),
  sent('sent'),
  refused('refused'),
  cancelled('cancelled');

  const MoneyStatus(this.wire);

  final String wire;

  /// Unknown words read as waiting: a newer server's status shows as still
  /// open rather than as finished.
  static MoneyStatus fromWire(Object? raw) {
    final value = raw?.toString().trim() ?? '';
    for (final status in MoneyStatus.values) {
      if (status.wire == value) return status;
    }
    return MoneyStatus.waiting;
  }

  /// Finished: nothing more will happen to it.
  bool get isFinal =>
      this == MoneyStatus.sent ||
      this == MoneyStatus.refused ||
      this == MoneyStatus.cancelled;
}

/// The list filter chips. `refused` also shows cancelled requests (server).
enum MoneyFilter {
  all('all'),
  waiting('waiting'),
  sent('sent'),
  refused('refused');

  const MoneyFilter(this.wire);

  final String wire;
}

num? _number(Object? raw) {
  if (raw == null) return null;
  if (raw is num) return raw;
  return num.tryParse(raw.toString());
}

DateTime? _date(Object? raw) {
  if (raw == null) return null;
  if (raw is DateTime) return raw;
  return DateTime.tryParse(raw.toString());
}

String _text(Object? raw) => raw?.toString().trim() ?? '';

class MoneyRequest {
  const MoneyRequest({
    required this.id,
    required this.number,
    required this.label,
    required this.purpose,
    required this.status,
    required this.currency,
    required this.amountRequested,
    this.amountApproved,
    this.amountSent,
    this.jobId,
    this.jobReference = '',
    this.shop = '',
    this.note = '',
    this.hasPhoto = false,
    this.financeNote = '',
    this.refusedReason = '',
    this.fawranReference = '',
    this.sentDate = '',
    this.createdAt,
    this.approvedAt,
    this.sentAt,
    this.refusedAt,
    this.cancelledAt,
  });

  final String id;
  final int number;

  /// "MR-12": what finance and the technician call it.
  final String label;
  final MoneyPurpose purpose;
  final MoneyStatus status;

  /// The currency of the technician's country ("QAR").
  final String currency;
  final num amountRequested;
  final num? amountApproved;
  final num? amountSent;
  final String? jobId;
  final String jobReference;
  final String shop;
  final String note;
  final bool hasPhoto;
  final String financeNote;
  final String refusedReason;
  final String fawranReference;

  /// The Qatar day finance sent it, YYYY-MM-DD.
  final String sentDate;
  final DateTime? createdAt;
  final DateTime? approvedAt;
  final DateTime? sentAt;
  final DateTime? refusedAt;
  final DateTime? cancelledAt;

  /// Null when [json] is not a request (no id): a broken row is skipped,
  /// not shown half empty.
  static MoneyRequest? tryParse(Object? json) {
    if (json is! Map) return null;
    final id = _text(json['id'] ?? json['_id']);
    if (id.isEmpty) return null;
    final number = _number(json['number'])?.toInt() ?? 0;
    final label = _text(json['label']);
    final job = json['job'];
    final currency = _text(json['currency']);
    return MoneyRequest(
      id: id,
      number: number,
      label: label.isNotEmpty ? label : (number > 0 ? 'MR-$number' : ''),
      // Any other purpose (an older request: petrol, a tool, a general
      // purchase) still shows, as Parts.
      purpose: MoneyPurpose.fromWire(json['purpose']) ?? MoneyPurpose.jobPart,
      status: MoneyStatus.fromWire(json['status']),
      currency: currency,
      amountRequested: _number(json['amount_requested']) ?? 0,
      amountApproved: _number(json['amount_approved']),
      amountSent: _number(json['amount_sent']),
      jobId: job is Map && _text(job['id']).isNotEmpty ? _text(job['id']) : null,
      jobReference: job is Map ? _text(job['reference']) : '',
      shop: _text(json['shop']),
      note: _text(json['note']),
      hasPhoto: json['has_photo'] == true,
      financeNote: _text(json['finance_note']),
      refusedReason: _text(json['refused_reason']),
      fawranReference: _text(json['fawran_reference']),
      sentDate: _text(json['sent_date']),
      createdAt: _date(json['created_at']),
      approvedAt: _date(json['approved_at']),
      sentAt: _date(json['sent_at']),
      refusedAt: _date(json['refused_at']),
      cancelledAt: _date(json['cancelled_at']),
    );
  }

  /// The amount that counts now: sent, else approved, else asked.
  num get currentAmount => amountSent ?? amountApproved ?? amountRequested;

  /// Finance approved or sent a different amount from the one asked.
  bool get amountChanged {
    final decided = amountSent ?? amountApproved;
    return decided != null && decided != amountRequested;
  }

  bool get canCancel => status == MoneyStatus.waiting;
}

/// The counts shown on the Earnings card.
class MoneySummary {
  const MoneySummary({
    this.waiting = 0,
    this.approved = 0,
    this.sentThisWeek = 0,
  });

  final int waiting;
  final int approved;
  final int sentThisWeek;

  static MoneySummary parse(Object? json) {
    if (json is! Map) return const MoneySummary();
    int count(String key) => _number(json[key])?.toInt() ?? 0;
    return MoneySummary(
      waiting: count('waiting'),
      approved: count('approved'),
      sentThisWeek: count('sent_this_week'),
    );
  }

  bool get isEmpty => waiting == 0 && approved == 0 && sentThisWeek == 0;
}

/// One page of the list.
class MoneyRequestPage {
  const MoneyRequestPage({
    required this.requests,
    required this.page,
    required this.limit,
    required this.total,
    required this.summary,
  });

  final List<MoneyRequest> requests;
  final int page;
  final int limit;
  final int total;
  final MoneySummary summary;

  bool get hasMore => page * limit < total;

  static MoneyRequestPage parse(Object? json, {int page = 1, int limit = 20}) {
    final map = json is Map ? json : const {};
    final raw = map['requests'];
    final requests = <MoneyRequest>[
      if (raw is List)
        for (final row in raw)
          if (MoneyRequest.tryParse(row) case final MoneyRequest request) request,
    ];
    return MoneyRequestPage(
      requests: requests,
      page: _number(map['page'])?.toInt() ?? page,
      limit: _number(map['limit'])?.toInt() ?? limit,
      total: _number(map['total'])?.toInt() ?? requests.length,
      summary: MoneySummary.parse(map['summary']),
    );
  }
}
