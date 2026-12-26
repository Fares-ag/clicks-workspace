import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

ResponseBody _json(int status, Object body) => ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );

/// A job as the papers endpoints send it.
Map<String, dynamic> paperJob(
  String id,
  String reference,
  String service, {
  String origin = 'online',
  int daysAgo = 0,
  num total = 320,
  String question = 'other',
  String paymentMethod = 'cash',
  bool slip = false,
  bool fawran = false,
}) =>
    {
      'id': id,
      'reference': reference,
      'has_reference': true,
      'service': service,
      'origin': origin,
      'completed_at': DateTime.now()
          .subtract(Duration(days: daysAgo))
          .toUtc()
          .toIso8601String(),
      'total': total,
      'currency': 'QAR',
      'payment_method': paymentMethod,
      'needs_card_slip': slip,
      'ask_fawran_shot': fawran,
      'question': question,
      'state': 'none',
    };

/// Stands in for the papers and salary advance endpoints. It remembers what
/// it was sent, as the server does.
class FakePapers {
  bool enabled = true;
  bool offline = false;

  /// Job id: the job and its papers.
  final Map<String, Map<String, dynamic>> jobs = {};
  final Map<String, List<int>> photos = {};
  List<Map<String, dynamic>> van = [];
  List<int> questions = [];
  int originals = 0;

  /// GET salary-advance; null answers "switched off".
  Map<String, dynamic>? advance;
  Map<String, dynamic>? form;

  /// Every call: "PUT /api/…" and its body.
  final List<(String, Object?)> calls = [];

  /// The next answer to a call that starts with the key, once.
  final Map<String, (int, Map<String, dynamic>)> refuse = {};

  /// The picture sent for a photo this server was not given.
  Uint8List? Function(String id)? picture;

  void add(Map<String, dynamic> job, [Map<String, dynamic> papers = const {}]) {
    jobs[job['id'] as String] = {
      'job': job,
      'papers': {
        'status': 'none',
        'papers': <String, dynamic>{},
        'battery_from': '',
        'bought': '',
        'receipts': <dynamic>[],
        'can_change': true,
        ...papers,
      },
    };
  }

  String _status(Map<String, dynamic> row) =>
      (row['papers'] as Map)['status'] as String;

  List<Map<String, dynamic>> _tab(String tab) => [
        for (final row in jobs.values)
          if (switch (_status(row)) {
            'none' || 'open' => 'to_submit',
            'sent_back' => 'sent_back',
            _ => 'submitted',
          } ==
              tab)
            row,
      ];

  Map<String, dynamic> get summary {
    final open = _tab('to_submit');
    final days = [for (final r in open) (r['job'] as Map)['completed_at'] as String]
      ..sort();
    return {
      'enabled': enabled,
      'salary_advance': advance != null,
      'to_submit': open.length,
      'sent_back': _tab('sent_back').length +
          van.where((v) => v['status'] == 'sent_back').length,
      'originals_to_hand_over': originals,
      'oldest': days.isEmpty ? null : days.first,
      'questions': questions.length,
    };
  }

  /// Null when the path is not one of these.
  ResponseBody? fetch(RequestOptions o) {
    final path = o.uri.path;
    final isAdvance = path.startsWith('/api/technicians/salary-advance');
    if (!path.startsWith('/api/technicians/papers') && !isAdvance) return null;
    if (offline) {
      throw DioException.connectionError(
          requestOptions: o, reason: 'no internet');
    }
    final call = '${o.method.toUpperCase()} $path';
    calls.add((call, o.data));
    for (final key in refuse.keys.toList()) {
      if (call.startsWith(key)) {
        final (status, body) = refuse.remove(key)!;
        return _json(status, body);
      }
    }
    return isAdvance
        ? _advance(o, path.substring('/api/technicians/salary-advance'.length))
        : _papers(o, path.substring('/api/technicians/papers/'.length));
  }

  ResponseBody _papers(RequestOptions o, String path) {
    final parts = path.split('/');
    final post = o.method.toUpperCase() != 'GET';
    if (path == 'summary') {
      return _json(200, enabled ? summary : {'enabled': false});
    }
    switch (parts.first) {
      case 'jobs' when parts.length == 1:
        final rows = _tab('${o.queryParameters['tab']}');
        return _json(200, {'jobs': rows, 'total': rows.length, 'page': 1});
      case 'jobs':
        final row = jobs[parts[1]];
        if (row == null) return _json(404, {'code': 'NOT_FOUND'});
        final free = ((row['job'] as Map)['total'] as num) <= 0;
        if (!post) {
          return _json(200, {'enabled': enabled, 'needed': !free, ...row});
        }
        return _save(row, (o.data as Map).cast<String, dynamic>());
      case 'photos' when post:
        final form = o.data as FormData;
        final id = form.fields.firstWhere((f) => f.key == 'client_id').value;
        photos[id] = const [1];
        return _json(201, {'photo': {'client_id': id}});
      case 'photos':
        final bytes = picture?.call(parts[1]);
        return bytes == null
            ? _json(404, {'code': 'NOT_FOUND'})
            : ResponseBody.fromBytes(bytes, 200, headers: {
                Headers.contentTypeHeader: ['image/jpeg'],
              });
      case 'van-receipts' when !post:
        return _json(200, {'receipts': van});
      case 'van-receipts' when parts.length == 1:
        final receipt = {
          ...(o.data as Map).cast<String, dynamic>(),
          'id': 'v${van.length + 1}',
          'status': 'waiting',
          'currency': 'QAR',
          'sent_at': DateTime.now().toUtc().toIso8601String(),
        };
        van.insert(0, receipt);
        return _json(201, {'receipt': receipt});
      case 'van-receipts':
        final receipt = van.firstWhere((v) => v['id'] == parts[1]);
        receipt
          ..addAll((o.data as Map).cast<String, dynamic>())
          ..['status'] = 'waiting'
          ..remove('sent_back');
        return _json(200, {'receipt': receipt});
      case 'questions':
        if (post) questions = [...questions]..remove(int.parse(parts[1]));
        return _json(200, {
          'questions': [for (final n in questions) {'number': n}],
        });
    }
    return _json(404, {'code': 'NOT_FOUND'});
  }

  ResponseBody _save(Map<String, dynamic> row, Map<String, dynamic> body) {
    final papers = (row['papers'] as Map).cast<String, dynamic>();
    final sent = (body['papers'] as Map).cast<String, dynamic>();
    final missing = [
      for (final p in sent.values)
        if ((p as Map)['photo'] is String && !_has(p['photo'] as String))
          p['photo'],
      for (final r in body['receipts'] as List)
        if ('${(r as Map)['photo']}'.isNotEmpty && !_has(r['photo'] as String))
          r['photo'],
    ];
    if (missing.isNotEmpty) {
      return _json(409, {'code': 'PHOTO_NOT_HERE', 'photos': missing});
    }
    final before = papers['status'];
    papers
      ..['papers'] = {
        for (final e in sent.entries)
          e.key: {'photo': '', 'missing': false, 'read_number': '', ...e.value as Map},
      }
      ..['battery_from'] = body['battery_from']
      ..['bought'] = body['bought']
      ..['receipts'] = body['receipts']
      ..['status'] = body['submit'] == true || before == 'submitted'
          ? 'submitted'
          : before == 'sent_back'
              ? 'sent_back'
              : 'open';
    if (body['job_id'] != null) (row['job'] as Map)['reference'] = body['job_id'];
    row['papers'] = papers;
    final others = _tab('to_submit').where((r) => r != row).toList();
    final next = others.firstOrNull?['job'] as Map?;
    return _json(200, {
      ...row,
      'next': next == null
          ? null
          : {
              'id': next['id'],
              'reference': next['reference'],
              'service': next['service'],
            },
      'counts': summary,
    });
  }

  bool _has(String id) => photos.containsKey(id) || picture?.call(id) != null;

  ResponseBody _advance(RequestOptions o, String path) {
    final now = advance;
    if (now == null) return _json(200, {'enabled': false, 'can_ask': false});
    if (path.endsWith('/form')) {
      return form == null
          ? _json(404, {'code': 'NOT_FOUND'})
          : _json(200, {'form': form});
    }
    if (path.endsWith('/cancel')) {
      now
        ..['can_ask'] = true
        ..['why'] = ''
        ..['max'] = 2600
        ..['current'] = null;
    } else if (o.method.toUpperCase() == 'POST') {
      now
        ..['can_ask'] = false
        ..['why'] = 'waiting'
        ..['current'] = anAdvance('requested', amount: (o.data as Map)['amount'] as num);
    }
    return _json(200, now);
  }
}

String _day(int ago) =>
    DateTime.now().subtract(Duration(days: ago)).toIso8601String().substring(0, 10);

/// One advance as the server sends it.
Map<String, dynamic> anAdvance(
  String status, {
  num amount = 500,
  num? approved,
  String note = '',
  num paidBack = 0,
  bool sent = false,
}) {
  final yes = status == 'approved';
  final got = yes ? approved ?? amount : null;
  return {
    'id': 'a1',
    'ref_no': 'SA-QA-2026-0003',
    'amount': amount,
    'asked_on': _day(0),
    'status': status,
    'decided_at': yes || status == 'refused' ? DateTime.now().toIso8601String() : null,
    'note': note,
    'approved_amount': got,
    'first_month': yes ? '2027-01' : null,
    'monthly_up_to': yes ? 340 : null,
    'paid_back': yes ? paidBack : null,
    'left': yes ? got! - paidBack : null,
    'paid': sent
        ? {'day': _day(0), 'at': DateTime.now().toIso8601String(), 'method': 'fawran', 'reference': '58213'}
        : null,
    'has_form': true,
  };
}

/// GET salary-advance.
Map<String, dynamic> advanceAnswer({
  Map<String, dynamic>? current,
  bool canAsk = true,
  String why = '',
  Map<String, dynamic> more = const {},
}) =>
    {
      'enabled': true,
      'can_ask': canAsk,
      'why': why,
      'max': canAsk ? 2600 : null,
      'currency': 'QAR',
      'current': current,
      'earlier': const [],
      'wording': advanceWording,
      ...more,
    };

const advanceWording = {
  'terms': [
    {
      'en': 'Eligibility',
      'text':
          'Salary advances are considered only for confirmed employees who have completed at least three months of continuous service.',
      'ar': 'الأهلية',
      'textAr':
          'لا تُدرس طلبات السلفة على الراتب إلا للموظفين المثبَّتين الذين أتمّوا ثلاثة أشهر على الأقل من الخدمة المتواصلة.',
    },
    {
      'en': 'Maximum Advance Amount',
      'text':
          'The advance granted may not exceed one month’s basic salary, and is subject to final approval by HR or Finance.',
      'ar': 'الحد الأقصى لمبلغ السلفة',
      'textAr':
          'لا يجوز أن تتجاوز السلفة الممنوحة راتبَ شهرٍ أساسيٍّ واحد، وتخضع للموافقة النهائية من إدارة الموارد البشرية أو المالية.',
    },
    {
      'en': 'Repayment via Salary Deduction',
      'text':
          'The approved amount will be deducted directly from the employee’s monthly salary until it is fully repaid.',
      'ar': 'السداد بالخصم من الراتب',
      'textAr':
          'يُخصم المبلغ المعتمد مباشرةً من الراتب الشهري للموظف حتى يتم سداده بالكامل.',
    },
    {
      'en': 'One Advance at a Time',
      'text':
          'No new advance will be approved while a previous advance remains outstanding, except in cases approved at the Company’s sole discretion.',
      'ar': 'سلفة واحدة في كل مرة',
      'textAr':
          'لا تُعتمد سلفة جديدة ما دامت سلفة سابقة غير مسدَّدة، إلا في الحالات التي توافق عليها الشركة وفق تقديرها المطلق.',
    },
    {
      'en': 'Final Settlement',
      'text':
          'Should employment end before the advance is fully repaid, any outstanding balance will be deducted in full from the employee’s final settlement.',
      'ar': 'التسوية النهائية',
      'textAr':
          'إذا انتهت الخدمة قبل سداد السلفة بالكامل، يُخصم أي رصيد متبقٍّ كاملاً من مستحقات التسوية النهائية للموظف.',
    },
  ],
  'acknowledgement':
      'By signing below, the Employee confirms that the information provided above is accurate and authorizes the Company to deduct the amount from monthly salary until the advance is fully repaid.',
  'acknowledgementAr':
      'بالتوقيع أدناه، يؤكد الموظف أن المعلومات الواردة أعلاه صحيحة، ويفوّض الشركة بخصم المبلغ من راتبه الشهري حتى سداد السلفة بالكامل.',
};

/// A signed and approved form with made-up company details.
Map<String, dynamic> signedForm({String signature = ''}) => {
      'ref_no': 'SA-QA-2026-0003',
      'data': {
        'wording': advanceWording,
        'currency': 'QAR',
        'company': {
          'legal_name': 'Example Roadside Assistance L.L.C.',
          'legal_name_ar': 'مثال للمساعدة على الطريق ذ.م.م',
          'registration_no': '000000',
          'address_lines': ['Office 1, First Floor,', 'Doha, State of Qatar'],
          'email': 'info@example.qa',
          'website': 'www.example.qa',
          'footer_name': 'Sanad Roadside Assistance',
        },
        'employee': {
          'name': 'Khalid Hassan',
          'name_ar': 'خالد حسن',
          'staff_no': 'QA-0001',
          'team': 'Technicians',
          'job_title': 'Technician',
          'job_title_ar': 'فني',
        },
        'advance': {'amount': 500, 'requested_on': '2026-12-26'},
        'signature': {'image': signature, 'signed_at': '2026-12-26T09:00:00.000Z'},
        'approval': {
          'status': 'approved',
          'name': 'Noura Al Sayed',
          'role': 'HR Manager',
          'on': '2026-12-27',
          'amount': 500,
        },
      },
    };
