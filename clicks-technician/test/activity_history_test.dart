// The owner, watching the QA run of 27 Nov 2026: a job that had just been
// completed still read "In progress" in Activity.
//
// Opening Activity reloads the list and, in the same moment, the list asked
// for "older jobs". The second request became the newest one, so the
// reload's answer was thrown away as out of date and the old statuses stayed.
import 'dart:async';
import 'dart:typed_data';

import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';
import 'support/test_app.dart';

/// A server that does not answer until [gate] is completed.
class _HeldApi extends FakeApi {
  _HeldApi(super.answer);

  final Completer<void> gate = Completer<void>();

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    await gate.future;
    return answer(options);
  }
}

Map<String, dynamic> _job(String id, String status) => {
      '_id': id,
      'job_status': status,
      'payment_status': status == 'completed' ? 'paid' : 'unpaid',
      'clientName': 'Khalid Hassan',
      'issue': 'Flat tyre',
    };

String _page(RequestOptions request) =>
    (request.queryParameters['page'] ?? '').toString();

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUp(mockPhonePlugins);

  test('a job just completed reads Completed in Activity, although older '
      'jobs were asked for in the same moment', () async {
    final api = _HeldApi((request) {
      if (_page(request) == '1') {
        return json(200, {
          'jobs': [_job('job-1', 'completed')],
          'has_more': false,
        });
      }
      return json(200, {'jobs': <Object>[], 'has_more': false});
    });
    await startFakeApi(api, token: 't');
    final cubit = HomeCubit.detached();
    // What the list held before the job was completed.
    cubit.jobHistory = [_job('job-1', 'in_progress')];
    cubit.historyHasMore = true;

    // Opening Activity: the reload, and the list reaching for older jobs.
    final reload = cubit.fetchHistory();
    final older = cubit.loadMoreHistory();
    api.gate.complete();
    await reload;
    await older;

    expect(cubit.jobHistory, hasLength(1));
    expect(cubit.jobHistory.single['job_status'], 'completed');
    // Older jobs were not asked for while the reload was out.
    expect(api.requests.where((r) => _page(r) == '2'), isEmpty);
    expect(cubit.historyHasMore, isFalse);
    await cubit.close();
  });

  test('two reloads at once: the later answer is the one kept', () async {
    var call = 0;
    final api = FakeApi((request) {
      call++;
      return json(200, {
        'jobs': [_job('job-1', call == 1 ? 'in_progress' : 'completed')],
        'has_more': false,
      });
    });
    await startFakeApi(api, token: 't');
    final cubit = HomeCubit.detached();

    final first = cubit.fetchHistory();
    final second = cubit.fetchHistory();
    await first;
    await second;

    expect(cubit.jobHistory.single['job_status'], 'completed');
    await cubit.close();
  });

  test('older jobs still load once the reload has answered', () async {
    final api = FakeApi((request) {
      if (_page(request) == '1') {
        return json(200, {
          'jobs': [_job('job-2', 'completed')],
          'has_more': true,
        });
      }
      return json(200, {
        'jobs': [_job('job-1', 'completed')],
        'has_more': false,
      });
    });
    await startFakeApi(api, token: 't');
    final cubit = HomeCubit.detached();

    await cubit.fetchHistory();
    expect(cubit.historyHasMore, isTrue);
    await cubit.loadMoreHistory();

    expect(cubit.jobHistory.map((j) => j['_id']), ['job-2', 'job-1']);
    expect(cubit.historyHasMore, isFalse);
    await cubit.close();
  });

  test('a reload that fails leaves the list and lets older jobs load later',
      () async {
    var fail = true;
    final api = FakeApi((request) {
      if (fail) return json(503, {'error': 'Service unavailable'});
      return json(200, {'jobs': [_job('job-1', 'completed')], 'has_more': false});
    });
    await startFakeApi(api, token: 't');
    final cubit = HomeCubit.detached();
    cubit.jobHistory = [_job('job-1', 'in_progress')];

    expect(await cubit.fetchHistory(), isFalse);
    expect(cubit.jobHistory.single['job_status'], 'in_progress');
    expect(cubit.historyLoadFailed, isTrue);

    fail = false;
    expect(await cubit.fetchHistory(), isTrue);
    expect(cubit.jobHistory.single['job_status'], 'completed');
    await cubit.close();
  });
}
