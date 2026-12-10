import 'dart:async';
import 'dart:typed_data';

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/money_requests/data/money_request.dart';
import 'package:clicks_technician/features/money_requests/data/money_requests_api.dart';
import 'package:clicks_technician/features/money_requests/logic/money_request_events.dart';
import 'package:clicks_technician/features/money_requests/logic/money_request_form.dart';
import 'package:clicks_technician/features/money_requests/logic/money_requests_cubit.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';

/// A request as the server sends it (docs/specs/money-requests.md).
Map<String, dynamic> requestJson({
  String id = 'r1',
  int number = 12,
  String purpose = 'job_part',
  String status = 'waiting',
  num requested = 350,
  num? approved,
  num? sent,
}) =>
    {
      'id': id,
      'number': number,
      'label': 'MR-$number',
      'purpose': purpose,
      'purpose_label': 'Part for a job',
      'status': status,
      'currency': 'QAR',
      'amount_requested': requested,
      'amount_approved': approved,
      'amount_sent': sent,
      'job': {'id': 'job1', 'reference': 'SAN-4821'},
      'shop': 'Al Attiyah Auto Parts',
      'vendor': {
        'id': 'v9',
        'name': 'Al Attiyah Auto Parts',
        'name_ar': 'العطية لقطع الغيار',
      },
      'note': 'Alternator for the Land Cruiser.',
      'has_photo': true,
      'finance_note': '',
      'refused_reason': '',
      'fawran_reference': sent == null ? '' : 'FW-30418827',
      'sent_date': '',
      'created_at': '2026-12-01T07:40:00.000Z',
      'approved_at': approved == null ? null : '2026-12-01T07:52:00.000Z',
      'sent_at': sent == null ? null : '2026-12-01T08:05:00.000Z',
      'refused_at': null,
      'cancelled_at': null,
    };

Map<String, dynamic> pageJson(List<Map<String, dynamic>> rows,
        {int page = 1, int limit = 20, int? total, int waiting = 1}) =>
    {
      'requests': rows,
      'page': page,
      'limit': limit,
      'total': total ?? rows.length,
      'summary': {'waiting': waiting, 'approved': 0, 'sent_this_week': 1},
    };

/// Lets requests reach the server and answers reach the app.
Future<void> settle() async {
  for (var i = 0; i < 20; i++) {
    await Future<void>.delayed(Duration.zero);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() {
    debugSetAppLanguage(null);
    MoneyRequestEvents.debugReset();
  });

  group('reading a request', () {
    test('every field of the contract', () {
      final r = MoneyRequest.tryParse(requestJson(approved: 300, sent: 300))!;
      expect(r.id, 'r1');
      expect(r.label, 'MR-12');
      expect(r.purpose, MoneyPurpose.jobPart);
      expect(r.status, MoneyStatus.waiting);
      expect(r.currency, 'QAR');
      expect(r.jobId, 'job1');
      expect(r.jobReference, 'SAN-4821');
      expect(r.hasPhoto, isTrue);
      expect(r.fawranReference, 'FW-30418827');
      expect(r.createdAt, DateTime.utc(2026, 12, 1, 7, 40));
      expect(r.currentAmount, 300);
      expect(r.amountChanged, isTrue);
    });

    test('an older purpose (petrol, tool, general) still shows, as Parts', () {
      for (final old in ['petrol', 'tool', 'other']) {
        final r = MoneyRequest.tryParse({'id': old, 'purpose': old})!;
        expect(r.purpose, MoneyPurpose.jobPart, reason: old);
      }
      expect(MoneyPurpose.values.map((p) => p.wire),
          ['job_part', 'battery_stock']);
    });

    test('no id is not a request; unknown words read safely', () {
      expect(MoneyRequest.tryParse({'number': 3}), isNull);
      expect(MoneyRequest.tryParse('nonsense'), isNull);
      final r = MoneyRequest.tryParse({
        'id': 'x',
        'number': 7,
        'purpose': 'something_new',
        'status': 'paused',
        'amount_requested': '120',
        'job': null,
      })!;
      expect(r.label, 'MR-7');
      expect(r.purpose, MoneyPurpose.jobPart);
      expect(r.status, MoneyStatus.waiting);
      expect(r.amountRequested, 120);
      expect(r.jobId, isNull);
      expect(r.amountChanged, isFalse);
      expect(r.canCancel, isTrue);
    });

    test('a page knows whether more follow, and keeps the counts', () {
      final page = MoneyRequestPage.parse(
        pageJson([requestJson(), {'broken': true}], limit: 1, total: 3),
        limit: 1,
      );
      expect(page.requests, hasLength(1));
      expect(page.hasMore, isTrue);
      expect(page.summary.waiting, 1);
      expect(page.summary.sentThisWeek, 1);
    });
  });

  group('the form rules', () {
    test('amount', () {
      expect(MoneyRequestForm.amountProblem(''), isNotNull);
      expect(MoneyRequestForm.amountProblem('0'), isNotNull);
      expect(MoneyRequestForm.amountProblem('abc'), isNotNull);
      expect(MoneyRequestForm.amountProblem('100001'), isNotNull);
      expect(MoneyRequestForm.amountProblem('350'), isNull);
      expect(MoneyRequestForm.amountProblem('350.50'), isNull);
      // Typed on an Arabic keyboard.
      expect(MoneyRequestForm.amountProblem('٣٥٠'), isNull);
      expect(MoneyRequestForm.parseAmount('٣٥٠'), 350);
    });

    test('note, purpose and photo', () {
      expect(MoneyRequestForm.noteProblem('ok'), isNotNull);
      expect(MoneyRequestForm.noteProblem('Alternator'), isNull);
      expect(MoneyRequestForm.noteProblem('x' * 501), isNotNull);
      expect(MoneyRequestForm.purposeProblem(null), isNotNull);
      expect(MoneyRequestForm.purposeProblem(MoneyPurpose.jobPart), isNull);
      // The Job ID may be left empty for now (owner, 10 Dec 2026).
      expect(MoneyRequestForm.jobRequired, isFalse);
      expect(MoneyRequestForm.jobProblem(''), isNull);
      expect(MoneyRequestForm.jobProblem('   '), isNull);
      expect(MoneyRequestForm.jobProblem('SAN-4821'), isNull);
      expect(MoneyRequestForm.jobProblem('x' * 61), isNotNull);
      // Typed on an Arabic keyboard, sent as the office searches it.
      expect(MoneyRequestForm.jobText(' SAN-٤٨٢١ '), 'SAN-4821');
      expect(MoneyRequestForm.purposeProblem(MoneyPurpose.batteryStock), isNull);
      expect(MoneyRequestForm.photoProblem(400 * 1024), isNull);
      expect(MoneyRequestForm.photoProblem(451 * 1024), isNotNull);
    });

    test('problems() lists every field at once', () {
      final problems =
          MoneyRequestForm.problems(purpose: null, amount: '', note: '');
      expect(problems.keys,
          unorderedEquals(['purpose', 'amount', 'note', 'vendor']));
      const vendor = MoneyVendor(id: 'v1', name: 'Al Noor Batteries');
      // The vendor is asked for a battery refill as much as for parts
      // (owner, 9 Dec 2026); the job is not asked for now (10 Dec 2026).
      for (final purpose in MoneyPurpose.values) {
        expect(
          MoneyRequestForm.problems(
              purpose: purpose, amount: '100', note: 'Two 70Ah'),
          {'vendor': 'Choose the vendor.'},
          reason: purpose.wire,
        );
        expect(
          MoneyRequestForm.problems(
              purpose: purpose,
              amount: '100',
              note: 'Two 70Ah',
              job: '6363',
              vendor: vendor),
          isEmpty,
          reason: purpose.wire,
        );
        expect(
          MoneyRequestForm.problems(
              purpose: purpose,
              amount: '100',
              note: 'Two 70Ah',
              vendor: vendor),
          isEmpty,
          reason: '${purpose.wire}, no job',
        );
      }
    });

    test('a vendor is found by either name, however it is typed', () {
      const vendor = MoneyVendor(
          id: 'v1', name: 'Al Noor Batteries', nameAr: 'بطاريات النور');
      for (final typed in [
        '',
        'noor',
        '  AL NOOR ',
        'batt',
        'النور',
        'بطاريات',
        // Marks and a different alef do not matter.
        'النُّور',
        'ألنور',
      ]) {
        expect(vendor.matches(typed), isTrue, reason: typed);
      }
      expect(vendor.matches('tyres'), isFalse);
      expect(vendor.matches('إطارات'), isFalse);
      // Ta marbuta and ha, alef maqsura and ya, are the same letter here.
      const other = MoneyVendor(id: 'v2', name: '', nameAr: 'ورشة المدينة');
      expect(other.matches('ورشه المدينه'), isTrue);
      expect(other.label, 'ورشة المدينة');
      expect(other.otherName, '');

      expect(vendor.label, 'Al Noor Batteries');
      expect(vendor.otherName, 'بطاريات النور');
      debugSetAppLanguage('ar');
      expect(vendor.label, 'بطاريات النور');
      expect(vendor.otherName, 'Al Noor Batteries');
      debugSetAppLanguage(null);
    });

    test('a request shows its vendor in the language of the app', () {
      final picked = MoneyRequest.tryParse(requestJson())!;
      expect(picked.vendorName, 'Al Attiyah Auto Parts');
      debugSetAppLanguage('ar');
      expect(picked.vendorName, 'العطية لقطع الغيار');
      debugSetAppLanguage(null);
      // From an older app: the shop's name as the technician typed it.
      final typed = MoneyRequest.tryParse(
          {...requestJson(), 'vendor': null, 'shop': 'Souq Al Haraj'})!;
      expect(typed.vendorName, 'Souq Al Haraj');
      final none = MoneyRequest.tryParse(
          {...requestJson(), 'vendor': null, 'shop': ''})!;
      expect(none.vendorName, '');
    });

    test('the vendor list skips rows that are not vendors', () {
      final vendors = MoneyVendor.parseList({
        'vendors': [
          {'id': 'v1', 'name': 'Al Noor Batteries', 'name_ar': 'بطاريات النور'},
          {'id': '', 'name': 'No id'},
          {'id': 'v3'},
          'not a vendor',
          {'id': 'v4', 'name': '', 'name_ar': 'ورشة المدينة', 'category': 'Garage'},
        ],
      });
      expect(vendors.map((v) => v.id), ['v1', 'v4']);
      expect(vendors.last.category, 'Garage');
      expect(MoneyVendor.parseList({'vendors': 'x'}), isEmpty);
      expect(MoneyVendor.parseList(null), isEmpty);
    });
  });

  group('calling the server', () {
    late FakeApi api;

    setUp(() async {
      api = FakeApi((_) => json(200, {}));
      await startFakeApi(api, token: 'token');
    });

    test('a request without a photo is sent as JSON, with its job', () async {
      api.answer = (_) => json(201, {'request': requestJson()});
      final result = await MoneyRequestsApi.create(const MoneyRequestDraft(
        purpose: MoneyPurpose.jobPart,
        amount: 350,
        note: ' Alternator ',
        vendorId: 'v1',
        job: 'SAN-4821',
        jobId: 'job1',
      ));
      expect(result.ok, isTrue);
      expect(result.value!.label, 'MR-12');
      final sent = api.to('/api/technicians/money-requests').single;
      expect(sent.method, 'POST');
      expect(sent.data, {
        'purpose': 'job_part',
        'amount': '350',
        'note': 'Alternator',
        'vendor_id': 'v1',
        'job': 'SAN-4821',
        'job_id': 'job1',
      });
    });

    test('a photo goes as multipart, in the field "photo"', () async {
      api.answer = (_) => json(201, {'request': requestJson()});
      await MoneyRequestsApi.create(MoneyRequestDraft(
        purpose: MoneyPurpose.batteryStock,
        amount: 1200,
        note: 'Six 70Ah',
        photo: Uint8List.fromList([1, 2, 3]),
      ));
      final sent = api.to('/api/technicians/money-requests').single;
      expect(sent.data, isA<FormData>());
      final form = sent.data as FormData;
      expect(form.files.single.key, 'photo');
      expect(form.fields.map((f) => f.key), isNot(contains('job_id')));
    });

    test('server codes become the technician\'s words', () async {
      api.answer = (_) => json(409, {
            'code': 'TOO_MANY_WAITING',
            'message': 'Too many',
            'error': 'Too many',
          });
      final result = await MoneyRequestsApi.create(const MoneyRequestDraft(
          purpose: MoneyPurpose.jobPart, amount: 20, note: 'Fuse'));
      expect(result.ok, isFalse);
      expect(result.code, 'TOO_MANY_WAITING');
      expect(result.error, contains('5 requests waiting'));

      api.answer = (_) => json(413, {'code': 'FILE_TOO_LARGE', 'error': 'x'});
      final big = await MoneyRequestsApi.create(const MoneyRequestDraft(
          purpose: MoneyPurpose.jobPart, amount: 20, note: 'Fuse'));
      expect(big.error, contains('too large'));
    });

    test('a server fault says try again, not its insides', () async {
      api.answer = (_) => json(500, {'message': 'Failed', 'error': 'E11000 dup key'});
      final result = await MoneyRequestsApi.list();
      expect(result.ok, isFalse);
      expect(result.error, isNot(contains('E11000')));
    });

    test('the list asks for the filter and the page', () async {
      api.answer = (_) => json(200, pageJson([requestJson()]));
      await MoneyRequestsApi.list(filter: MoneyFilter.refused, page: 2);
      final asked = api.to('/api/technicians/money-requests').single;
      expect(asked.queryParameters,
          {'status': 'refused', 'page': 2, 'limit': 20});
    });
  });

  group('the form', () {
    late FakeApi api;

    const noor = MoneyVendor(
        id: 'v1', name: 'Al Noor Batteries', nameAr: 'بطاريات النور');
    final vendorsJson = {
      'vendors': [
        {'id': 'v1', 'name': 'Al Noor Batteries', 'name_ar': 'بطاريات النور'},
        {'id': 'v2', 'name': 'Zed Tyres', 'name_ar': ''},
      ],
    };

    /// The server: the vendor list, and [create] for a request sent.
    void serve(ResponseBody Function(RequestOptions) create,
        {ResponseBody Function()? vendors}) {
      api.answer = (request) => request.path.endsWith('/vendors')
          ? (vendors?.call() ?? json(200, vendorsJson))
          : create(request);
    }

    /// The requests the form sent (the vendor list is read, not sent).
    List<RequestOptions> sent() =>
        api.requests.where((r) => r.method == 'POST').toList();

    /// A form with the vendor already picked.
    MoneyFormCubit form({String? jobId, String jobReference = ''}) =>
        MoneyFormCubit(jobId: jobId, jobReference: jobReference)
          ..chooseVendor(noor);

    setUp(() async {
      api = FakeApi((_) => json(200, {}));
      await startFakeApi(api, token: 'token');
      serve((_) => json(201, {'request': requestJson()}));
    });

    test('opened from a job, the part for that job is chosen', () {
      final fromJob = MoneyFormCubit(jobId: 'job1');
      expect(fromJob.state.purpose, MoneyPurpose.jobPart);
      final fromEarnings = MoneyFormCubit();
      expect(fromEarnings.state.purpose, isNull);
    });

    test('the vendor list is read when the form opens', () async {
      final cubit = MoneyFormCubit();
      expect(cubit.state.vendors, isNull);
      expect(cubit.state.vendorsLoading, isTrue);
      await settle();
      expect(cubit.state.vendorsLoading, isFalse);
      expect(cubit.state.vendors!.map((v) => v.name),
          ['Al Noor Batteries', 'Zed Tyres']);
      expect(api.to('/api/technicians/money-requests/vendors').single.method,
          'GET');
    });

    test('a list that did not load says so, and Retry reads it again',
        () async {
      serve((_) => json(201, {'request': requestJson()}),
          vendors: () => json(500, {'message': 'Failed', 'error': 'boom'}));
      final cubit = MoneyFormCubit();
      await settle();
      expect(cubit.state.vendors, isNull);
      expect(cubit.state.vendorsError, contains('Could not load the vendors'));
      expect(cubit.state.vendorsError, isNot(contains('boom')));

      serve((_) => json(201, {'request': requestJson()}));
      await cubit.loadVendors();
      expect(cubit.state.vendorsError, isNull);
      expect(cubit.state.vendors, hasLength(2));
    });

    test('mistakes are shown and nothing is sent', () async {
      final cubit = MoneyFormCubit();
      final ok = await cubit.submit(amount: '', note: 'x');
      expect(ok, isFalse);
      expect(cubit.state.problems.keys,
          unorderedEquals(['purpose', 'amount', 'note', 'vendor']));
      expect(sent(), isEmpty);
      // Choosing a purpose clears that problem only.
      cubit.choose(MoneyPurpose.batteryStock);
      expect(cubit.state.problems.containsKey('purpose'), isFalse);
      expect(cubit.state.problems.containsKey('amount'), isTrue);
      // And picking the vendor clears the vendor's.
      cubit.chooseVendor(noor);
      expect(cubit.state.problems.containsKey('vendor'), isFalse);
      expect(cubit.state.vendor!.id, 'v1');
    });

    test('without a vendor nothing is sent', () async {
      final cubit = MoneyFormCubit(jobId: 'job1', jobReference: 'SAN-4821');
      final ok = await cubit.submit(
          amount: '350', note: 'Alternator', job: 'SAN-4821');
      expect(ok, isFalse);
      expect(cubit.state.problems, {'vendor': 'Choose the vendor.'});
      expect(sent(), isEmpty);
    });

    test('from a job, its ID left as it was: the job goes with its id',
        () async {
      final cubit = form(jobId: 'job1', jobReference: 'SAN-4821');
      await cubit.submit(amount: '350', note: 'Alternator', job: ' SAN-4821 ');
      final data = sent().single.data as Map;
      expect(data['job'], 'SAN-4821');
      expect(data['job_id'], 'job1');
      // The vendor goes by its id; no shop name is typed any more.
      expect(data['vendor_id'], 'v1');
      expect(data.containsKey('shop'), isFalse);
    });

    test('a job ID typed or changed goes as text only', () async {
      final fromJob = form(jobId: 'job1', jobReference: 'SAN-4821');
      await fromJob.submit(amount: '350', note: 'Alternator', job: '#c60013');
      final changed = sent().last.data as Map;
      expect(changed['job'], '#c60013');
      expect(changed.containsKey('job_id'), isFalse);

      final fromEarnings = form()..choose(MoneyPurpose.jobPart);
      await fromEarnings.submit(amount: '85', note: 'Fuses', job: 'SAN-4790');
      final typed = sent().last.data as Map;
      expect(typed['purpose'], 'job_part');
      expect(typed['job'], 'SAN-4790');
      expect(typed.containsKey('job_id'), isFalse);
    });

    test('a cleared job ID is not sent; a battery refill sends its job',
        () async {
      final cleared = form(jobId: 'job1', jobReference: 'SAN-4821');
      final ok =
          await cleared.submit(amount: '350', note: 'Alternator', job: '');
      // Sent without a job (owner, 10 Dec 2026): neither the typed ID nor
      // the id of the job the form was opened from.
      expect(ok, isTrue);
      final bare = sent().single.data as Map;
      expect(bare.containsKey('job'), isFalse);
      expect(bare.containsKey('job_id'), isFalse);
      expect(bare['vendor_id'], 'v1');

      final battery = form(jobId: 'job1', jobReference: 'SAN-4821')
        ..choose(MoneyPurpose.batteryStock);
      await battery.submit(amount: '1200', note: 'Six 70Ah', job: 'SAN-4821');
      final data = sent().last.data as Map;
      expect(data['purpose'], 'battery_stock');
      expect(data['job'], 'SAN-4821');
      expect(data['job_id'], 'job1');
      expect(data['vendor_id'], 'v1');
    });

    test('the server asking for a Job ID is shown at the Job ID box',
        () async {
      serve((_) => json(400, {'code': 'JOB_REQUIRED', 'error': 'x'}));
      final cubit = form()..choose(MoneyPurpose.batteryStock);
      await cubit.submit(amount: '20', note: 'Fuse', job: 'SAN-1');
      expect(cubit.state.problems['job'], 'Enter the Job ID.');
      expect(cubit.state.error, isNull);
    });

    test('a job ID that is not theirs is shown at the Job ID box', () async {
      serve((_) => json(404, {'code': 'JOB_NOT_FOUND', 'error': 'x'}));
      final cubit = form()..choose(MoneyPurpose.jobPart);
      await cubit.submit(amount: '20', note: 'Fuse', job: 'SAN-9999');
      expect(cubit.state.problems['job'], contains('not one of your jobs'));
      expect(cubit.state.error, isNull);
    });

    test('a vendor finance removed is un-picked and the list read again',
        () async {
      serve((_) => json(404, {'code': 'VENDOR_NOT_FOUND', 'error': 'x'}));
      final cubit = form()..choose(MoneyPurpose.jobPart);
      await settle();
      final ok = await cubit.submit(amount: '20', note: 'Fuse', job: 'SAN-1');
      expect(ok, isFalse);
      expect(cubit.state.problems['vendor'], contains('no longer on the list'));
      expect(cubit.state.vendor, isNull);
      expect(cubit.state.error, isNull);
      await settle();
      expect(api.to('/api/technicians/money-requests/vendors'), hasLength(2));
    });

    test('a good form is sent once and the request kept', () async {
      final cubit = form(jobId: 'job1');
      final ok = await cubit.submit(
          amount: '350', note: 'Alternator', job: 'SAN-4821');
      expect(ok, isTrue);
      expect(cubit.state.created!.id, 'r1');
      // A second tap does nothing.
      expect(
        await cubit.submit(amount: '350', note: 'Alternator', job: 'SAN-4821'),
        isFalse,
      );
      expect(sent(), hasLength(1));
    });

    test('a field code from the server is shown at the field', () async {
      serve((_) => json(400, {'code': 'NOTE_REQUIRED', 'error': 'x'}));
      final cubit = form()..choose(MoneyPurpose.batteryStock);
      await cubit.submit(amount: '20', note: 'Battery', job: 'SAN-4821');
      expect(cubit.state.problems['note'], contains('short note'));
      expect(cubit.state.error, isNull);
      expect(cubit.state.sending, isFalse);
    });

    test('a photo over the limit is refused with the reason', () {
      final cubit = MoneyFormCubit();
      final problem = cubit.setPhoto(Uint8List(460 * 1024));
      expect(problem, isNotNull);
      expect(cubit.state.photo, isNull);
      expect(cubit.setPhoto(Uint8List(10)), isNull);
      expect(cubit.state.photo, hasLength(10));
    });
  });

  group('the list', () {
    late FakeApi api;

    setUp(() async {
      api = FakeApi((request) {
        final page = request.queryParameters['page'] as int? ?? 1;
        final status = request.queryParameters['status'];
        if (status == 'sent') {
          return json(200, pageJson([requestJson(id: 's1', status: 'sent', sent: 300)]));
        }
        return json(
          200,
          pageJson([requestJson(id: 'p$page')], page: page, limit: 1, total: 2),
        );
      });
      await startFakeApi(api, token: 'token');
    });

    test('loads, pages and filters', () async {
      final cubit = MoneyListCubit(pageSize: 1);
      await cubit.load();
      expect(cubit.state.requests.map((r) => r.id), ['p1']);
      expect(cubit.state.hasMore, isTrue);
      await cubit.loadMore();
      expect(cubit.state.requests.map((r) => r.id), ['p1', 'p2']);
      expect(cubit.state.hasMore, isFalse);
      await cubit.setFilter(MoneyFilter.sent);
      expect(cubit.state.filter, MoneyFilter.sent);
      expect(cubit.state.requests.single.status, MoneyStatus.sent);
      await cubit.close();
    });

    test('an answer to an older filter is dropped', () async {
      final held = <Completer<ResponseBody>>[];
      DioHelper.dio.httpClientAdapter = _HeldApi(held);
      final cubit = MoneyListCubit();
      final first = cubit.load(filter: MoneyFilter.all);
      final second = cubit.load(filter: MoneyFilter.sent);
      await settle();
      // The newer one answers first, then the older one.
      held[1].complete(json(200, pageJson([requestJson(id: 'new', status: 'sent')])));
      held[0].complete(json(200, pageJson([requestJson(id: 'old')])));
      await Future.wait([first, second]);
      expect(cubit.state.filter, MoneyFilter.sent);
      expect(cubit.state.requests.single.id, 'new');
      await cubit.close();
    });

    test('reads again when finance answers', () async {
      final cubit = MoneyListCubit();
      await cubit.load();
      final before = api.requests.length;
      MoneyRequestEvents.receive({'request_id': 'p1', 'status': 'sent'},
          notice: false);
      await settle();
      expect(api.requests.length, before + 1);
      await cubit.close();
    });
  });

  group('one request', () {
    late FakeApi api;

    setUp(() async {
      api = FakeApi((request) {
        if (request.path.endsWith('/cancel')) {
          return json(409, {'code': 'NOT_WAITING', 'error': 'x'});
        }
        return json(200, {
          'request': requestJson(status: 'approved', approved: 300),
        });
      });
      await startFakeApi(api, token: 'token');
    });

    test('a cancel refused because finance answered shows the answer',
        () async {
      final cubit = MoneyDetailCubit('r1',
          initial: MoneyRequest.tryParse(requestJson()));
      expect(cubit.state.request!.status, MoneyStatus.waiting);
      final ok = await cubit.cancel();
      expect(ok, isFalse);
      expect(cubit.state.actionError, contains('already answered'));
      // Read again: it is approved now.
      expect(cubit.state.request!.status, MoneyStatus.approved);
      await cubit.close();
    });

    test('follows finance only for its own request', () async {
      final cubit = MoneyDetailCubit('r1');
      await cubit.load();
      final before = api.requests.length;
      MoneyRequestEvents.receive({'request_id': 'other', 'status': 'sent'},
          notice: false);
      await settle();
      expect(api.requests.length, before);
      MoneyRequestEvents.receive({'request_id': 'r1', 'status': 'sent'},
          notice: false);
      await settle();
      expect(api.requests.length, before + 1);
      await cubit.close();
    });

    test('the Earnings counts', () async {
      api.answer = (_) => json(200, pageJson([requestJson()], waiting: 2));
      final cubit = MoneySummaryCubit();
      await cubit.load();
      expect(cubit.state.loaded, isTrue);
      expect(cubit.state.summary.waiting, 2);
      expect(api.requests.single.queryParameters['limit'], 1);
      await cubit.close();
    });
  });

  group('finance\'s answers reaching the app', () {
    test('the same news from the connection and the push is one update each',
        () async {
      final seen = <MoneyRequestUpdate>[];
      final sub = MoneyRequestEvents.updates.listen(seen.add);
      MoneyRequestEvents.receive({'request_id': 'r1', 'status': 'sent'});
      MoneyRequestEvents.receive({'request_id': 'r1', 'status': 'sent'});
      MoneyRequestEvents.receive({'nothing': true});
      await settle();
      // Both refresh the screens; the notice is told once (checked by the
      // notice words being the same and the second being a repeat).
      expect(seen, hasLength(2));
      expect(seen.first.status, MoneyStatus.sent);
      await sub.cancel();
    });

    test('notice words per status', () {
      expect(MoneyRequestEvents.noticeFor(MoneyStatus.sent), contains('Fawran'));
      expect(MoneyRequestEvents.noticeFor(MoneyStatus.refused), contains('refused'));
      expect(MoneyRequestEvents.noticeFor(MoneyStatus.cancelled), isNull);
    });

    test('a push tapped before the app is up opens the request later', () {
      MoneyRequestEvents.openScreen = null;
      MoneyRequestEvents.open('r9');
      expect(MoneyRequestEvents.debugPending, 'r9');
      MoneyRequestEvents.openLater('r10');
      expect(MoneyRequestEvents.debugPending, 'r10');
    });
  });
}

/// Answers each request only when the test says so, in any order.
class _HeldApi implements HttpClientAdapter {
  _HeldApi(this.held);

  final List<Completer<ResponseBody>> held;

  @override
  Future<ResponseBody> fetch(RequestOptions options,
      Stream<Uint8List>? requestStream, Future<void>? cancelFuture) {
    final c = Completer<ResponseBody>();
    held.add(c);
    return c.future;
  }

  @override
  void close({bool force = false}) {}
}
