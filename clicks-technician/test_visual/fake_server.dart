// Stands in for the technician API while screens are rendered: every path the
// app asks for is answered with sample JSON in the shape the screens parse.
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';

/// Sample people, places and numbers used on every screen.
class Sample {
  static const techFirst = 'Khalid';
  static const techLast = 'Hassan';
  static const techName = 'Khalid Hassan';
  static const techPhone = '+974 5000 0001';
  static const techEmail = 'khalid.hassan@sanad.qa';
  static const techId = '6741a0c2f1e2d3b4a5c6t001';

  static const customer = 'Ahmed Mohamed';
  static const customerPhone = '+974 5000 0002';
  static const customer2 = 'Sara Al-Kuwari';
  static const customer2Phone = '+974 5000 0003';

  static const jobType = 'Flat Tire';
  static const place = 'Al Sadd, Doha';
  // Al Sadd. GeoJSON order: [lng, lat].
  static const placeLat = 25.2846;
  static const placeLng = 51.5096;

  static const balance = 2950;
}

/// The id of sample job [n] (Mongo-style, 24 hex characters).
String jobIdOf(int n) => '6741a0c2f1e2d3b4a5c6${n.toString().padLeft(4, '0')}';

/// A job as the session, the queue and the jobs list send it.
Map<String, dynamic> sampleJob({
  int n = 1,
  String status = 'assigned',
  String payment = 'unpaid',
  num? price = 320,
  String customer = Sample.customer,
  String phone = Sample.customerPhone,
  String issue = Sample.jobType,
  String place = Sample.place,
  bool signed = false,
  String? reference,
  DateTime? when,
  String? paymentMethod,
}) {
  final at = (when ?? DateTime.now().subtract(const Duration(minutes: 12)))
      .toUtc()
      .toIso8601String();
  return {
    '_id': jobIdOf(n),
    if (reference != null) 'job_reference': reference,
    'job_status': status,
    'status': status,
    'payment_status': payment,
    if (paymentMethod != null) 'payment_method': paymentMethod,
    'clientName': customer,
    'clientMobileNumber': phone,
    'issue': issue,
    'jobType': Sample.jobType,
    'location': place,
    'locationCoordinates': {
      'type': 'Point',
      'coordinates': [Sample.placeLng, Sample.placeLat],
    },
    'vehicleMake': 'Toyota',
    'vehicleModel': 'Land Cruiser',
    'vehicleYear': 2022,
    'licensePlate': '123456',
    'price': price,
    'source': 'dispatch',
    'dateTime': at,
    'createdAt': at,
    'assigned_at': at,
    'assignedTechnician': {
      '_id': Sample.techId,
      'firstName': Sample.techFirst,
      'lastName': Sample.techLast,
    },
    if (signed) ...{
      'customerSignatureUrl': 'https://example.invalid/signature.png',
      'customerSignedAt': at,
    },
    if (status == 'completed') 'completed_at': at,
  };
}

/// What the server answers. Fields are changed per screen.
class FakeServer implements HttpClientAdapter {
  /// GET /api/jobs/technician/session
  Map<String, dynamic> session = emptySession();

  /// GET /api/technicians/jobs
  List<Map<String, dynamic>> history = [];

  /// GET /api/jobs/:id/total
  num? jobTotal = 320;

  /// Application status for the status screen: Pending, Rejected, Approved.
  String applicationStatus = 'Pending';
  String rejectionReason = '';

  /// Paths asked for that have no sample answer (printed at the end).
  final Set<String> unknown = {};

  static Map<String, dynamic> emptySession({String status = 'Online'}) => {
        'technician': {
          '_id': Sample.techId,
          'status': status,
          'applicationStatus': 'Approved',
          'phone': Sample.techPhone,
        },
        'active_job': null,
        'active_jobs': <Map<String, dynamic>>[],
      };

  void reset() {
    session = emptySession();
    history = [];
    moneyRequests = sampleMoneyRequests();
    jobTotal = 320;
    applicationStatus = 'Pending';
    rejectionReason = '';
  }

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final path = options.uri.path;
    final method = options.method.toUpperCase();
    final body = answer(method, path, options.uri.queryParameters);
    if (body == null) {
      unknown.add('$method $path');
      return _json(404, {'error': 'Not found'});
    }
    return _json(200, body);
  }

  Object? answer(String method, String path, Map<String, String> query) {
    final job = RegExp(r'^/api/jobs/([^/]+)(/.*)?$').firstMatch(path);
    if (path == '/api/jobs/technician/session' ||
        path == '/api/jobs/technician/active') {
      return session;
    }
    if (job != null) {
      final id = job.group(1)!;
      final rest = job.group(2) ?? '';
      switch (rest) {
        case '/activity-detail':
          return activityDetail(id);
        case '/total':
          return {'total': jobTotal};
        case '':
          return {'job': _findJob(id)};
        default:
          // Actions (accept, arrive, start, payment, complete, signature,
          // details, hold-request): all succeed.
          return {'message': 'OK', 'job': _findJob(id)};
      }
    }
    final money =
        RegExp(r'^/api/technicians/money-requests(?:/([^/]+))?(/.*)?$')
            .firstMatch(path);
    if (money != null) return moneyAnswer(method, money.group(1), money.group(2) ?? '', query);
    final receipt = RegExp(r'^/api/receipts/job/([^/]+)$').firstMatch(path);
    if (receipt != null) return {'receipt': receiptFor(receipt.group(1)!)};

    switch (path) {
      case '/api/technicians/dashboard':
        return dashboard;
      case '/api/technicians/profile':
        return profile;
      case '/api/technicians/vehicle':
        return {
          'vehicle': {
            'name': 'Toyota Land Cruiser',
            'year': 2022,
            'plateNumber': '123456',
            'color': 'White',
          },
        };
      case '/api/technicians/jobs':
        return {'jobs': history, 'has_more': false};
      case '/api/notifications/technician':
        return {'notifications': notifications()};
      case '/api/notifications/technician/unread-count':
        return {'count': 2};
      case '/api/notifications/technician/mark-all-read':
      case '/api/technicians/status':
      case '/api/technicians/location':
      case '/api/technicians/lifecycle':
      case '/api/technicians/fcm-token':
        return {'message': 'OK'};
      case '/api/technicians/application-status':
        return {
          'status': applicationStatus,
          'firstName': Sample.techFirst,
          'lastName': Sample.techLast,
          'phone': Sample.techPhone,
          'email': Sample.techEmail,
          if (rejectionReason.isNotEmpty) 'rejectionReason': rejectionReason,
        };
      case '/api/vehicles/makes':
        return {
          'makes': [
            {'_id': 'mk1', 'makeName': 'Toyota'},
            {'_id': 'mk2', 'makeName': 'Nissan'},
            {'_id': 'mk3', 'makeName': 'Lexus'},
            {'_id': 'mk4', 'makeName': 'Hyundai'},
          ],
        };
      case '/api/vehicles/models':
        return {
          'models': [
            {'_id': 'md1', 'modelName': 'Land Cruiser'},
            {'_id': 'md2', 'modelName': 'Camry'},
            {'_id': 'md3', 'modelName': 'Prado'},
          ],
        };
      case '/api/maps/geocode':
        return {
          'status': 'OK',
          'results': [
            {
              'formatted_address': 'Al Sadd, Doha, Qatar',
              'geometry': {
                'location': {'lat': Sample.placeLat, 'lng': Sample.placeLng},
              },
            },
          ],
        };
      case '/api/maps/directions':
        return {'status': 'ZERO_RESULTS', 'routes': []};
      case '/api/content/faqs':
        return {
          'faqs': [
            {
              'question': 'How do I go Online?',
              'answer': 'Slide the button on Home to the right.',
            },
            {
              'question': 'Who sets the job price?',
              'answer': 'Dispatch sets it; you can change it after you arrive.',
            },
          ],
        };
      case '/api/content/privacy-policy':
        return {
          'policy': {'content': 'Sample privacy policy.'},
        };
      case '/api/content/terms-and-conditions':
        return {
          'terms': {'content': 'Sample terms and conditions.'},
        };
    }
    return null;
  }

  /// GET/POST /api/technicians/money-requests…: the sample requests.
  List<Map<String, dynamic>> moneyRequests = sampleMoneyRequests();

  Object? moneyAnswer(
      String method, String? id, String rest, Map<String, String> query) {
    if (id == null) {
      if (method == 'POST') return {'request': moneyRequests.first};
      final status = query['status'] ?? 'all';
      final rows = moneyRequests.where((r) {
        final s = r['status'];
        return switch (status) {
          'waiting' => s == 'waiting',
          'sent' => s == 'sent',
          'refused' => s == 'refused' || s == 'cancelled',
          _ => true,
        };
      }).toList();
      return {
        'requests': rows,
        'page': 1,
        'limit': int.tryParse(query['limit'] ?? '') ?? 20,
        'total': rows.length,
        'summary': {'waiting': 1, 'approved': 1, 'sent_this_week': 1},
      };
    }
    final row = moneyRequests.firstWhere((r) => r['id'] == id,
        orElse: () => moneyRequests.first);
    if (rest == '/photo') return {'photo': ''};
    if (rest == '/cancel') return {'request': {...row, 'status': 'cancelled'}};
    return {'request': row};
  }

  static List<Map<String, dynamic>> sampleMoneyRequests() {
    final now = DateTime.now().toUtc();
    String ago(Duration d) => now.subtract(d).toIso8601String();
    Map<String, dynamic> row(
      String id,
      int number,
      String purpose,
      String status,
      num asked, {
      num? approved,
      num? sent,
      bool job = false,
      String shop = '',
      String note = '',
      String financeNote = '',
      String reason = '',
      required Duration age,
    }) =>
        {
          'id': id,
          'number': number,
          'label': 'MR-$number',
          'purpose': purpose,
          'status': status,
          'currency': 'QAR',
          'amount_requested': asked,
          'amount_approved': approved,
          'amount_sent': sent,
          'job': job ? {'id': jobIdOf(1), 'reference': 'SAN-4821'} : null,
          'shop': shop,
          'note': note,
          'has_photo': job,
          'finance_note': financeNote,
          'refused_reason': reason,
          'fawran_reference': sent == null ? '' : 'FW-30418827',
          'sent_date': '',
          'created_at': ago(age),
          'approved_at': approved == null ? null : ago(age - const Duration(minutes: 12)),
          'sent_at': sent == null ? null : ago(age - const Duration(minutes: 25)),
          'refused_at': status == 'refused' ? ago(age - const Duration(hours: 1)) : null,
          'cancelled_at': null,
        };
    return [
      row('mr13', 13, 'other', 'sent', 85,
          approved: 85,
          sent: 85,
          shop: 'Lulu Hypermarket',
          note: 'Microfibre cloths and a bottle of degreaser for the van.',
          age: const Duration(minutes: 5)),
      row('mr12', 12, 'job_part', 'waiting', 350,
          job: true,
          shop: 'Al Attiyah Auto Parts',
          note: 'Alternator for the Land Cruiser. Customer agreed to the price.',
          age: const Duration(minutes: 20)),
      row('mr11', 11, 'battery_stock', 'sent', 1200,
          approved: 1200,
          sent: 1200,
          note: '6 batteries, 70Ah. Two left in the van.',
          age: const Duration(days: 1, hours: 2)),
      row('mr10', 10, 'petrol', 'approved', 100,
          approved: 100,
          note: 'Tank nearly empty, two jobs left today.',
          age: const Duration(days: 2, hours: 5)),
      row('mr9', 9, 'tool', 'refused', 120,
          note: 'Torque wrench.',
          reason: 'There is one in the store, pick it up.',
          age: const Duration(days: 4)),
      row('mr8', 8, 'job_part', 'sent', 350,
          approved: 300,
          sent: 300,
          job: true,
          shop: 'Al Attiyah Auto Parts',
          note: 'Alternator for the Land Cruiser. Customer agreed to the price.',
          financeNote: 'Our usual supplier has it for 300. Buy it there.',
          age: const Duration(days: 5)),
    ];
  }

  Map<String, dynamic>? _findJob(String id) {
    final all = <Map<String, dynamic>>[
      if (session['active_job'] is Map)
        Map<String, dynamic>.from(session['active_job'] as Map),
      for (final j in (session['active_jobs'] as List? ?? const []))
        Map<String, dynamic>.from(j as Map),
      ...history,
    ];
    for (final j in all) {
      if (j['_id']?.toString() == id) return j;
    }
    return null;
  }

  static Map<String, dynamic> get profile => {
        '_id': Sample.techId,
        'firstName': Sample.techFirst,
        'lastName': Sample.techLast,
        'phone': Sample.techPhone,
        'email': Sample.techEmail,
        'profilePicture': '',
        'status': 'Online',
      };

  static Map<String, dynamic> get dashboard => {
        'performance': {
          'totalEarnings': Sample.balance,
          'cashBalance': 1250,
          'weeklyOnlineHours': 38,
          'weeklyOnlineHoursChangePct': 6,
          'completedJobs': 46,
          'completedJobsChangePct': 12,
          'weeklyEarningsTotal': 1470,
          'weeklyCompletedJobs': 9,
          'weeklyRejectedJobs': 1,
          'weeklyCancelledJobs': 0,
          'completedJobsTrendPct': 12,
          'rejectedJobsTrendPct': -50,
          'cancelledJobsTrendPct': 0,
          'earningsData': [
            {'dayIndex': 0, 'amount': 320},
            {'dayIndex': 1, 'amount': 150},
            {'dayIndex': 2, 'amount': 200},
            {'dayIndex': 3, 'amount': 0},
            {'dayIndex': 4, 'amount': 320},
            {'dayIndex': 5, 'amount': 280},
            {'dayIndex': 6, 'amount': 200},
          ],
        },
      };

  static List<Map<String, dynamic>> notifications() {
    final now = DateTime.now();
    String ago(Duration d) => now.subtract(d).toUtc().toIso8601String();
    return [
      {
        'title': 'New job',
        'body': '${Sample.jobType} at ${Sample.place}. Open the app to accept.',
        'createdAt': ago(const Duration(minutes: 5)),
        'type': 'job_assigned',
        'read': false,
      },
      {
        'title': 'Job cancelled',
        'body': 'The customer cancelled the ${Sample.jobType} job in Al Waab.',
        'createdAt': ago(const Duration(hours: 3)),
        'type': 'job_cancelled',
        'read': false,
      },
      {
        'title': 'Job given to another technician',
        'body': 'Dispatch moved the Battery job in Bin Mahmoud to another '
            'technician.',
        'createdAt': ago(const Duration(days: 1, hours: 2)),
        'type': 'job_reassigned',
        'read': true,
      },
    ];
  }

  Map<String, dynamic> activityDetail(String id) {
    final job = _findJob(id) ??
        sampleJob(
          n: 11,
          status: 'completed',
          payment: 'paid',
          reference: 'SAN-4821',
          signed: true,
        );
    return {
      'job': {
        ...job,
        'task_description':
            'Front left tyre flat on the way to work. Tyre plugged and '
                'pressure checked on all four wheels.',
      },
      'repairs': [
        {
          'name': 'Tyre plug repair',
          'description': 'Plugged a puncture in the front left tyre.',
          'price': 150,
          'quantity': 1,
          'cost': 25,
        },
        {
          'name': 'Wheel balancing',
          'description': 'Balanced both front wheels.',
          'price': 200,
          'quantity': 1,
          'cost': 45,
        },
      ],
      'pricing': {'total': job['price'] ?? 320, 'costTotal': 70, 'profit': 250},
      if (job['payment_status'] == 'paid') 'receipt': receiptFor(id),
    };
  }

  Map<String, dynamic> receiptFor(String id) {
    final job = _findJob(id);
    return {
      'job_id': id,
      'job_reference': job?['job_reference'] ?? 'SAN-4821',
      'total_amount': job?['price'] ?? 320,
      'payment_method': job?['payment_method'] ?? 'cash',
      'payment_status': 'paid',
      'issued_at': (job?['completed_at'] ?? DateTime.now().toUtc().toIso8601String()),
      'items': [
        {'description': '${Sample.jobType} service', 'quantity': 1, 'price': 170},
        {'description': 'Tyre plug repair', 'quantity': 1, 'price': 150},
      ],
    };
  }

  static ResponseBody _json(int status, Object body) {
    return ResponseBody.fromString(
      jsonEncode(body),
      status,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}
