/// The papers of a completed job, as the technician API sends them and as
/// the phone keeps them until they are sent. See docs/specs/job-papers.md.
library;

String _s(Object? v) => (v ?? '').toString();
num _n(Object? v) => v is num ? v : num.tryParse(_s(v)) ?? 0;
int _i(Object? v) => _n(v).toInt();
DateTime? _d(Object? v) => v == null ? null : DateTime.tryParse(_s(v));
Map<String, dynamic> _m(Object? v) =>
    v is Map ? v.map((k, e) => MapEntry('$k', e)) : <String, dynamic>{};
List<Map<String, dynamic>> _rows(Object? v) =>
    v is List ? [for (final e in v) if (e is Map) _m(e)] : const [];

/// The four papers with a place of their own.
enum PaperKey {
  jobCard('job_card'),
  invoice('invoice'),
  cardSlip('card_slip'),
  fawranShot('fawran_shot');

  const PaperKey(this.wire);
  final String wire;
}

enum ReceiptKind {
  battery('battery'),
  tyre('tyre'),
  carKey('car_key'),
  sparePart('spare_part'),
  garage('garage'),
  fuel('fuel'),
  other('other');

  const ReceiptKind(this.wire);
  final String wire;

  static ReceiptKind of(Object? wire) =>
      values.firstWhere((k) => k.wire == wire, orElse: () => other);
}

/// Whose money paid a receipt.
enum PaidWith {
  customerCash('customer_cash'),
  company('company'),
  own('own');

  const PaidWith(this.wire);
  final String wire;

  static PaidWith of(Object? wire) =>
      values.firstWhere((k) => k.wire == wire, orElse: () => customerCash);
}

enum VanKind {
  batteries('batteries'),
  petrol('petrol'),
  other('other');

  const VanKind(this.wire);
  final String wire;

  static VanKind of(Object? wire) =>
      values.firstWhere((k) => k.wire == wire, orElse: () => other);
}

/// What the app asks after the photos.
enum PaperQuestion { battery, fuel, other }

/// Why finance sent a photo back.
class SentBack {
  const SentBack({required this.reason, this.note = ''});

  final String reason;
  final String note;

  static SentBack? tryParse(Object? json) {
    if (json is! Map) return null;
    return SentBack(reason: _s(json['reason']), note: _s(json['note']));
  }

  Map<String, dynamic> toJson() => {'reason': reason, 'note': note};
}

/// A completed job in the lists and at the top of its screens.
class PaperJob {
  const PaperJob({
    required this.id,
    required this.reference,
    this.hasReference = true,
    this.service = '',
    this.origin = 'online',
    this.completedAt,
    this.total = 0,
    this.currency = '',
    this.paymentMethod = '',
    this.needsCardSlip = false,
    this.askFawranShot = false,
    this.question = PaperQuestion.other,
    this.state = 'none',
  });

  final String id;

  /// The Job ID typed at completion ("4821"), or "#" and the end of the id.
  final String reference;
  final bool hasReference;
  final String service;

  /// online | own | office
  final String origin;
  final DateTime? completedAt;
  final num total;
  final String currency;
  final String paymentMethod;
  final bool needsCardSlip;
  final bool askFawranShot;
  final PaperQuestion question;

  /// none | open | submitted | sent_back | accepted
  final String state;

  int get photoCount => needsCardSlip ? 3 : 2;

  static PaperJob? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final json = _m(raw);
    final id = _s(json['id']);
    if (id.isEmpty) return null;
    return PaperJob(
      id: id,
      reference: _s(json['reference']),
      hasReference: json['has_reference'] != false,
      service: _s(json['service']),
      origin: _s(json['origin']),
      completedAt: _d(json['completed_at']),
      total: _n(json['total']),
      currency: _s(json['currency']),
      paymentMethod: _s(json['payment_method']),
      needsCardSlip: json['needs_card_slip'] == true,
      askFawranShot: json['ask_fawran_shot'] == true,
      question: switch (_s(json['question'])) {
        'battery' => PaperQuestion.battery,
        'fuel' => PaperQuestion.fuel,
        _ => PaperQuestion.other,
      },
      state: _s(json['state']),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'reference': reference,
        'has_reference': hasReference,
        'service': service,
        'origin': origin,
        'completed_at': completedAt?.toUtc().toIso8601String(),
        'total': total,
        'currency': currency,
        'payment_method': paymentMethod,
        'needs_card_slip': needsCardSlip,
        'ask_fawran_shot': askFawranShot,
        'question': question.name,
        'state': state,
      };

  PaperJob copyWith({String? reference, String? state}) => PaperJob(
        id: id,
        reference: reference ?? this.reference,
        hasReference: reference != null ? true : hasReference,
        service: service,
        origin: origin,
        completedAt: completedAt,
        total: total,
        currency: currency,
        paymentMethod: paymentMethod,
        needsCardSlip: needsCardSlip,
        askFawranShot: askFawranShot,
        question: question,
        state: state ?? this.state,
      );
}

/// One paper: its photo (named by the id the phone gave it), or lost.
class Paper {
  const Paper({
    this.photo = '',
    this.missing = false,
    this.readNumber = '',
    this.sentBack,
  });

  final String photo;
  final bool missing;

  /// The red number the app read on it.
  final String readNumber;
  final SentBack? sentBack;

  bool get isIn => (photo.isNotEmpty || missing) && sentBack == null;

  static Paper? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final paper = Paper(
      photo: _s(raw['photo']),
      missing: raw['missing'] == true,
      readNumber: _s(raw['read_number']),
      sentBack: SentBack.tryParse(raw['sent_back']),
    );
    // Handed in at the office without a scan: nothing the app can show.
    return paper.photo.isEmpty && !paper.missing ? null : paper;
  }

  Map<String, dynamic> toJson() => {
        'photo': photo,
        'missing': missing,
        'read_number': readNumber,
        if (sentBack != null) 'sent_back': sentBack!.toJson(),
      };

  Map<String, dynamic> toBody() => missing
      ? {'missing': true}
      : {'photo': photo, if (readNumber.isNotEmpty) 'read_number': readNumber};
}

/// A receipt for something bought for the job.
class PaperReceipt {
  const PaperReceipt({
    required this.clientId,
    required this.kind,
    required this.total,
    this.photo = '',
    this.noReceipt = false,
    this.read = false,
    this.paidWith = PaidWith.customerCash,
    this.shop = '',
    this.receiptNo = '',
    this.date = '',
    this.sentBack,
  });

  final String clientId;
  final ReceiptKind kind;
  final num total;
  final String photo;
  final bool noReceipt;

  /// The app read the total and the technician said yes to it.
  final bool read;
  final PaidWith paidWith;
  final String shop;
  final String receiptNo;
  final String date;
  final SentBack? sentBack;

  static PaperReceipt parse(Map<String, dynamic> json) => PaperReceipt(
        clientId: _s(json['client_id']),
        kind: ReceiptKind.of(json['kind']),
        total: _n(json['total']),
        photo: _s(json['photo']),
        noReceipt: json['no_receipt'] == true,
        read: json['total_source'] == 'read',
        paidWith: PaidWith.of(json['paid_with']),
        shop: _s(json['shop']),
        receiptNo: _s(json['receipt_no']),
        date: _s(json['date']),
        sentBack: SentBack.tryParse(json['sent_back']),
      );

  Map<String, dynamic> toBody() => {
        'client_id': clientId,
        'kind': kind.wire,
        'photo': noReceipt ? '' : photo,
        'no_receipt': noReceipt,
        'total': total,
        'total_source': read ? 'read' : 'typed',
        'paid_with': paidWith.wire,
        'shop': shop,
        'receipt_no': receiptNo,
        'date': date,
      };

  Map<String, dynamic> toJson() => {
        ...toBody(),
        if (sentBack != null) 'sent_back': sentBack!.toJson(),
      };

  PaperReceipt copyWith({
    String? photo,
    bool? noReceipt,
    num? total,
    bool? read,
    String? shop,
    String? receiptNo,
    String? date,
  }) =>
      PaperReceipt(
        clientId: clientId,
        kind: kind,
        total: total ?? this.total,
        photo: photo ?? this.photo,
        noReceipt: noReceipt ?? this.noReceipt,
        read: read ?? this.read,
        paidWith: paidWith,
        shop: shop ?? this.shop,
        receiptNo: receiptNo ?? this.receiptNo,
        date: date ?? this.date,
      );
}

/// Everything about one job's papers. The same shape the server sends.
class PapersState {
  const PapersState({
    this.status = 'none',
    this.papers = const {},
    this.batteryFrom = '',
    this.bought = '',
    this.receipts = const [],
    this.submittedAt,
    this.canChange = true,
    this.handedIn = false,
    this.originalsReceived = false,
  });

  final String status;
  final Map<PaperKey, Paper> papers;

  /// '' | van | bought (battery jobs)
  final String batteryFrom;

  /// '' | yes | no (other jobs)
  final String bought;
  final List<PaperReceipt> receipts;
  final DateTime? submittedAt;
  final bool canChange;
  final bool handedIn;
  final bool originalsReceived;

  static PapersState parse(Object? raw) {
    final json = _m(raw);
    final papers = _m(json['papers']);
    return PapersState(
      status: _s(json['status']).isEmpty ? 'none' : _s(json['status']),
      papers: {
        for (final key in PaperKey.values)
          if (Paper.tryParse(papers[key.wire]) case final paper?) key: paper,
      },
      batteryFrom: _s(json['battery_from']),
      bought: _s(json['bought']),
      receipts: _rows(json['receipts']).map(PaperReceipt.parse).toList(),
      submittedAt: _d(json['submitted_at']),
      canChange: json['can_change'] != false,
      handedIn: json['handed_in_at_office'] == true,
      originalsReceived: json['originals_received'] == true,
    );
  }

  Map<String, dynamic> toJson() => {
        'status': status,
        'papers': {for (final e in papers.entries) e.key.wire: e.value.toJson()},
        'battery_from': batteryFrom,
        'bought': bought,
        'receipts': [for (final r in receipts) r.toJson()],
        'submitted_at': submittedAt?.toUtc().toIso8601String(),
        'can_change': canChange,
        'handed_in_at_office': handedIn,
        'originals_received': originalsReceived,
      };

  PapersState copyWith({
    String? status,
    Map<PaperKey, Paper>? papers,
    String? batteryFrom,
    String? bought,
    List<PaperReceipt>? receipts,
  }) =>
      PapersState(
        status: status ?? this.status,
        papers: papers ?? this.papers,
        batteryFrom: batteryFrom ?? this.batteryFrom,
        bought: bought ?? this.bought,
        receipts: receipts ?? this.receipts,
        submittedAt: submittedAt,
        canChange: canChange,
        handedIn: handedIn,
        originalsReceived: originalsReceived,
      );

  PapersState withPaper(PaperKey key, Paper paper) =>
      copyWith(papers: {...papers, key: paper});

  /// Replaces the receipt with the same id, or adds it at the end.
  PapersState withReceipt(PaperReceipt receipt) {
    final at = receipts.indexWhere((r) => r.clientId == receipt.clientId);
    final next = [...receipts];
    if (at < 0) {
      next.add(receipt);
    } else {
      next[at] = receipt;
    }
    return copyWith(receipts: next);
  }

  PapersState withoutReceipt(String clientId) => copyWith(
      receipts: [for (final r in receipts) if (r.clientId != clientId) r]);

  bool get questionAnswered => batteryFrom.isNotEmpty || bought.isNotEmpty;

  /// Something was bought but no receipt has been entered yet.
  bool get receiptMissing =>
      (batteryFrom == 'bought' || bought == 'yes') && receipts.isEmpty;

  /// The next paper still to photograph, or null.
  PaperKey? nextPaper(PaperJob job) {
    for (final key in [
      PaperKey.jobCard,
      PaperKey.invoice,
      if (job.needsCardSlip) PaperKey.cardSlip,
    ]) {
      final paper = papers[key];
      if (paper == null || (!paper.isIn && paper.sentBack == null)) return key;
    }
    return null;
  }

  /// Papers finance sent back and that are not photographed again yet.
  List<PaperKey> get papersSentBack => [
        for (final key in PaperKey.values)
          if (papers[key]?.sentBack != null) key,
      ];

  List<PaperReceipt> get receiptsSentBack =>
      [for (final r in receipts) if (r.sentBack != null) r];

  bool readyToSubmit(PaperJob job) =>
      nextPaper(job) == null &&
      papersSentBack.isEmpty &&
      receiptsSentBack.isEmpty &&
      questionAnswered &&
      !receiptMissing;

  /// Every photo named here.
  Iterable<String> get photoIds => [
        for (final p in papers.values) if (p.photo.isNotEmpty) p.photo,
        for (final r in receipts) if (r.photo.isNotEmpty) r.photo,
      ];
}

/// A receipt for the van: batteries in bulk, petrol.
class VanReceipt {
  const VanReceipt({
    required this.clientId,
    required this.kind,
    required this.photo,
    required this.total,
    this.id = '',
    this.currency = '',
    this.read = false,
    this.paidWith = PaidWith.customerCash,
    this.shop = '',
    this.receiptNo = '',
    this.date = '',
    this.status = 'waiting',
    this.sentBack,
    this.sentAt,
  });

  /// The server's id; empty until it is sent.
  final String id;
  final String clientId;
  final VanKind kind;
  final String photo;
  final num total;
  final String currency;
  final bool read;
  final PaidWith paidWith;
  final String shop;
  final String receiptNo;
  final String date;

  /// waiting | counted | sent_back
  final String status;
  final SentBack? sentBack;
  final DateTime? sentAt;

  static VanReceipt parse(Map<String, dynamic> json) => VanReceipt(
        id: _s(json['id']),
        clientId: _s(json['client_id']),
        kind: VanKind.of(json['kind']),
        photo: _s(json['photo']),
        total: _n(json['total']),
        currency: _s(json['currency']),
        read: json['total_source'] == 'read',
        paidWith: PaidWith.of(json['paid_with']),
        shop: _s(json['shop']),
        receiptNo: _s(json['receipt_no']),
        date: _s(json['date']),
        status: _s(json['status']).isEmpty ? 'waiting' : _s(json['status']),
        sentBack: SentBack.tryParse(json['sent_back']),
        sentAt: _d(json['sent_at']),
      );

  Map<String, dynamic> toBody() => {
        'client_id': clientId,
        'kind': kind.wire,
        'photo': photo,
        'total': total,
        'total_source': read ? 'read' : 'typed',
        'paid_with': paidWith.wire,
        'shop': shop,
        'receipt_no': receiptNo,
        'date': date,
      };

  Map<String, dynamic> toJson() => {
        ...toBody(),
        'id': id,
        'currency': currency,
        'status': status,
        if (sentBack != null) 'sent_back': sentBack!.toJson(),
        'sent_at': sentAt?.toUtc().toIso8601String(),
      };
}

/// Whether any of this shows, and what Home says.
class PapersSummary {
  const PapersSummary({
    this.enabled = false,
    this.salaryAdvance = false,
    this.toSubmit = 0,
    this.sentBack = 0,
    this.originals = 0,
    this.oldest,
    this.questions = 0,
  });

  final bool enabled;
  final bool salaryAdvance;
  final int toSubmit;
  final int sentBack;
  final int originals;
  final DateTime? oldest;
  final int questions;

  static PapersSummary parse(Object? raw) {
    final json = _m(raw);
    return PapersSummary(
      enabled: json['enabled'] == true,
      salaryAdvance: json['salary_advance'] == true,
      toSubmit: _i(json['to_submit']),
      sentBack: _i(json['sent_back']),
      originals: _i(json['originals_to_hand_over']),
      oldest: _d(json['oldest']),
      questions: _i(json['questions']),
    );
  }

  Map<String, dynamic> toJson() => {
        'enabled': enabled,
        'salary_advance': salaryAdvance,
        'to_submit': toSubmit,
        'sent_back': sentBack,
        'originals_to_hand_over': originals,
        'oldest': oldest?.toUtc().toIso8601String(),
        'questions': questions,
      };
}

enum PapersTab {
  toSubmit('to_submit'),
  sentBack('sent_back'),
  submitted('submitted');

  const PapersTab(this.wire);
  final String wire;
}

/// One row of a list: the job and what is in of its papers.
class PapersEntry {
  const PapersEntry(this.job, this.papers);

  final PaperJob job;
  final PapersState papers;

  static PapersEntry? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final job = PaperJob.tryParse(raw['job']);
    return job == null ? null : PapersEntry(job, PapersState.parse(raw['papers']));
  }

  Map<String, dynamic> toJson() =>
      {'job': job.toJson(), 'papers': papers.toJson()};
}

class PapersPage {
  const PapersPage({this.entries = const [], this.total = 0, this.page = 1});

  final List<PapersEntry> entries;
  final int total;
  final int page;

  static PapersPage parse(Object? raw) {
    final json = _m(raw);
    return PapersPage(
      entries: [
        for (final row in _rows(json['jobs']))
          if (PapersEntry.tryParse(row) case final entry?) entry,
      ],
      total: _i(json['total']),
      page: _i(json['page']) < 1 ? 1 : _i(json['page']),
    );
  }
}

/// One job's papers as the server answers: does it need any at all?
class PapersOfJob {
  const PapersOfJob({
    required this.enabled,
    required this.needed,
    required this.entry,
  });

  final bool enabled;
  final bool needed;
  final PapersEntry entry;

  /// Nothing was charged. A job paid by a package or an insurer is not free,
  /// although nothing was collected.
  bool get free =>
      entry.job.total <= 0 &&
      !RegExp('package|member|insur|company')
          .hasMatch(entry.job.paymentMethod.toLowerCase());

  static PapersOfJob? tryParse(Object? raw) {
    final entry = PapersEntry.tryParse(raw);
    if (entry == null) return null;
    final json = _m(raw);
    return PapersOfJob(
      enabled: json['enabled'] == true,
      needed: json['needed'] == true,
      entry: entry,
    );
  }
}

/// "Next job: 4823, Fuel".
class NextJob {
  const NextJob({required this.id, required this.reference, this.service = ''});

  final String id;
  final String reference;
  final String service;

  static NextJob? tryParse(Object? raw) {
    if (raw is! Map || _s(raw['id']).isEmpty) return null;
    return NextJob(
      id: _s(raw['id']),
      reference: _s(raw['reference']),
      service: _s(raw['service']),
    );
  }
}
