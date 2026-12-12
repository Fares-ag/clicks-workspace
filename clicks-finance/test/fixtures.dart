// Sample answers in the shapes the finance API gives (admin API, 10 Dec 2026).
// Names and numbers are made up.

import 'package:sanad_finance/core/json.dart';
import 'package:sanad_finance/core/session.dart';

final _now = DateTime.now();
String ago(Duration d) => _now.subtract(d).toUtc().toIso8601String();
String today() =>
    '${_now.year.toString().padLeft(4, '0')}-${_now.month.toString().padLeft(2, '0')}-${_now.day.toString().padLeft(2, '0')}';

const admin = FinanceUser(id: 'me', name: 'Tarek Saleh', email: 'tarek@example.qa', phone: '', role: 'admin');
const operator = FinanceUser(id: 'op', name: 'Nadia Rahman', email: 'nadia@example.qa', phone: '', role: 'operator');

const vendor = {
  'id': 'v1',
  'name': 'Al Muftah Auto Parts',
  'name_ar': 'المفتاح لقطع الغيار',
  'phone': '+974 4400 0000',
  'transfer_details': 'QNB 0123-456789-001',
};

Json moneyRequest(
  String id,
  int number,
  String status, {
  String technician = 'Ali Hassan',
  String purpose = 'job_part',
  double asked = 350,
  double? approved,
  double? sent,
  String job = 'SAN-4821',
  Json? vendorInfo = vendor,
  String shop = '',
  String note = '',
  bool photo = false,
  String batch = '',
  String method = '',
  String reference = '',
  String sentDate = '',
  Json? settlement,
  String refusedReason = '',
  Duration age = const Duration(minutes: 42),
}) => {
  'id': id,
  'number': number,
  'label': 'MR-$number',
  'purpose': purpose,
  'purpose_label': purpose == 'job_part' ? 'Job part' : 'Battery stock',
  'status': status,
  'currency': 'QAR',
  'amount_requested': asked,
  'amount_approved': approved,
  'amount_sent': sent,
  'job': job.isEmpty ? null : {'id': 'j-$number', 'reference': job},
  'shop': shop,
  'vendor': vendorInfo,
  'note': note,
  'has_photo': photo,
  'finance_note': '',
  'refused_reason': refusedReason,
  'fawran_reference': reference,
  'transfer_method': method,
  'sent_date': sentDate,
  'created_at': ago(age),
  'approved_at': approved == null ? null : ago(const Duration(hours: 1)),
  'sent_at': sent == null ? null : ago(const Duration(minutes: 20)),
  'refused_at': status == 'refused' ? ago(const Duration(hours: 2)) : null,
  'technician': {'id': 't-$technician', 'name': technician, 'phone': '+974 5500 0001'},
  'approved_by_name': approved == null ? '' : 'Mona Saleh',
  'sent_by_name': sent == null ? '' : 'Mona Saleh',
  'refused_by_name': status == 'refused' ? 'Mona Saleh' : '',
  'settlement': settlement,
  'batch_number': batch,
  'job_cost_added': false,
  'job_cost_note': '',
};

final waiting1042 = moneyRequest('mr1042', 1042, 'waiting', note: 'Alternator for the Land Cruiser', photo: true);
final waiting1041 = moneyRequest(
  'mr1041',
  1041,
  'waiting',
  technician: 'Rashid Khan',
  purpose: 'battery_stock',
  asked: 1200,
  job: '',
  vendorInfo: null,
  shop: 'Battery House',
  age: const Duration(hours: 3),
);
final approved1039 = moneyRequest(
  'mr1039',
  1039,
  'approved',
  technician: 'Sameer P',
  asked: 500,
  approved: 480,
  batch: 'B-1210',
  age: const Duration(hours: 3),
);
final sent1030 = moneyRequest(
  'mr1030',
  1030,
  'sent',
  technician: 'Omar Farouk',
  asked: 220,
  approved: 220,
  sent: 220,
  method: 'fawran',
  reference: 'FW88231',
  sentDate: today(),
  settlement: {'id': 's57', 'number': 57, 'status': 'open'},
  age: const Duration(hours: 5),
);
final refused1020 = moneyRequest(
  'mr1020',
  1020,
  'refused',
  asked: 90,
  refusedReason: 'Bought without asking first',
  age: const Duration(hours: 4),
);

const counts = {'waiting': 2, 'approved': 1, 'sent': 1, 'refused': 1, 'cancelled': 0};
const summary = {
  'waiting': {'count': 2, 'amount': 1550},
  'approved': {'count': 1, 'amount': 480},
  'sent': {'count': 1, 'amount': 220, 'month': '2026-12', 'month_count': 9, 'month_amount': 4210},
  'refused': {'count': 1, 'amount': 90},
};

Json listOf(List<Json> rows) => {'requests': rows, 'page': 1, 'limit': 25, 'total': rows.length, 'counts': counts, 'summary': summary};

final journey = {
  'currency': 'QAR',
  'month': '2026-12',
  'asked': {'count': 2, 'amount': 1550, 'oldest_at': ago(const Duration(hours: 3))},
  'approved': {'count': 1, 'amount': 480},
  'sent': {'count': 4, 'amount': 1890},
  'settled': {'count': 12, 'amount': 6400},
};

final refundCard = {
  '_id': 'rf1',
  'kind': 'job',
  'amount': 150,
  'currency': 'QAR',
  'reason': 'Customer was charged twice',
  'method': 'provider',
  'status': 'requested',
  'requested_by': {'id': 'u2', 'name': 'Mona Saleh'},
  'createdAt': ago(const Duration(hours: 2)),
  'job': {'job_reference': 'SAN-4790', 'payment_method': 'card'},
};

final refundCash = {
  '_id': 'rf2',
  'kind': 'job',
  'amount': 80,
  'currency': 'QAR',
  'reason': 'Wrong service charged',
  'method': 'manual',
  'status': 'requested',
  'requested_by': {'id': 'u3', 'name': 'Mona Saleh'},
  'createdAt': ago(const Duration(hours: 5)),
  'job': {'job_reference': 'SAN-4777', 'payment_method': 'cash'},
};

/// Asked for by the admin who is signed in: someone else decides it.
final refundMine = {
  ...refundCard,
  '_id': 'rf3',
  'requested_by': {'id': 'me', 'name': 'Tarek Saleh'},
  'createdAt': ago(const Duration(hours: 6)),
};

final fawranSale = {
  'id': 'ps1',
  'number': 'PKG-2207',
  'status': 'pending_finance',
  'plan': {'name': 'Gold roadside', 'name_ar': 'الباقة الذهبية'},
  'price': 350,
  'currency': 'QAR',
  'customer': {'name': 'Khalid A', 'phone': '+974 5511 2233'},
  'vehicle': {'label': 'Toyota Land Cruiser 2021', 'plate': '123456'},
  'method': 'fawran',
  'sold_by': {'id': 't1', 'name': 'Ali Hassan'},
  'created_at': ago(const Duration(minutes: 25)),
};

/// GET answers by path, or by "path?status=…" where the list depends on it.
Map<String, Object?> get fixtures => {
  '/finance/me': {
    'user': admin.toJson(),
    'market': {
      'code': 'QA',
      'name': {'en': 'Qatar', 'ar': 'قطر'},
      'currency': 'QAR',
    },
  },
  '/finance/money-requests/journey': journey,
  '/finance/money-requests?status=waiting': listOf([waiting1042, waiting1041]),
  '/finance/money-requests?status=approved': listOf([approved1039]),
  '/finance/money-requests?status=sent': listOf([sent1030]),
  '/finance/money-requests?status=refused,cancelled': listOf([refused1020]),
  '/finance/money-requests/mr1042/photo': {'photo': 'data:image/png;base64,iVBORw0KGgo='},
  '/finance/package-sales/counts': {'fawran_waiting': 1, 'latest_waiting_at': ago(const Duration(minutes: 25))},
  '/finance/package-sales': {
    'month': '2026-12',
    'sales': [fawranSale],
    'waiting_fawran': [fawranSale],
    'by_technician': <Object?>[],
    'totals': {
      'sold': 14,
      'amount': 4900,
      'cash': 5,
      'card': 6,
      'fawran': 3,
      'cash_amount': 1750,
      'card_amount': 2100,
      'fawran_amount': 1050,
      'fawran_waiting': 1,
      'currency': 'QAR',
    },
  },
  '/finance/refunds?status=requested': {
    'refunds': [refundCard, refundCash, refundMine],
    'total': 3,
    'page': 1,
    'limit': 20,
  },
  '/finance/refunds?status=failed': {'refunds': <Object?>[], 'total': 0, 'page': 1, 'limit': 20},
  '/finance/refunds?status=succeeded': {
    'refunds': [
      {...refundCard, '_id': 'rf9', 'status': 'succeeded', 'credit_note_number': 'CN-0042'},
    ],
    'total': 1,
  },
  '/finance/refunds?status=processing': {'refunds': <Object?>[], 'total': 0},
  '/finance/refunds?status=rejected': {'refunds': <Object?>[], 'total': 0},
  '/finance/jobs/summary': {'count': 18, 'audited': 11, 'pending': 7, 'attention': 2},
};

/// POST answers by path.
Map<String, Object?> get replies => {
  '/finance/money-requests/mr1042/approve': {
    'request': moneyRequest('mr1042', 1042, 'approved', approved: 350, batch: 'B-1210', note: 'Alternator for the Land Cruiser', photo: true),
  },
  '/finance/money-requests/mr1042/refuse': {
    'request': moneyRequest('mr1042', 1042, 'refused', refusedReason: 'Bought without asking first'),
  },
  '/finance/money-requests/mr1039/sent': {
    'request': moneyRequest(
      'mr1039',
      1039,
      'sent',
      technician: 'Sameer P',
      asked: 500,
      approved: 480,
      sent: 480,
      batch: 'B-1210',
      method: 'bank_transfer',
      reference: 'TR-5521',
      sentDate: today(),
      settlement: {'id': 's58', 'number': 58, 'status': 'open'},
    ),
    'settlement': {'id': 's58', 'number': 58, 'status': 'open'},
  },
  '/finance/money-requests/mr1039/refuse': {
    'request': moneyRequest('mr1039', 1039, 'refused', technician: 'Sameer P', asked: 500, refusedReason: 'Vendor closed'),
  },
  '/finance/package-sales/ps1/confirm-fawran': {
    'sale': {...fawranSale, 'status': 'active'},
    'outcome': 'activated',
  },
  '/finance/package-sales/ps1/reject-fawran': {
    'sale': {...fawranSale, 'status': 'rejected'},
  },
  '/finance/refunds/rf1/approve': {
    'refund': {...refundCard, 'status': 'processing'},
  },
  '/finance/refunds/rf1/reject': {
    'refund': {...refundCard, 'status': 'rejected'},
  },
  '/finance/refunds/rf2/approve': {
    'refund': {...refundCash, 'status': 'succeeded'},
  },
};
