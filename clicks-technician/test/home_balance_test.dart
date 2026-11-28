import 'dart:async';
import 'dart:typed_data';

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';

/// A server whose answers the test hands over one by one, so it can decide
/// which request is answered first.
class HeldApi implements HttpClientAdapter {
  final Map<String, List<Completer<ResponseBody>>> _waiting = {};
  final List<String> asked = [];

  /// How many requests for [path] are still unanswered.
  int waitingFor(String path) => _waiting[path]?.length ?? 0;

  /// Answers the oldest unanswered request for [path].
  void answer(String path, ResponseBody body) =>
      _waiting[path]!.removeAt(0).complete(body);

  /// Answers the newest unanswered request for [path].
  void answerNewest(String path, ResponseBody body) =>
      _waiting[path]!.removeLast().complete(body);

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) {
    asked.add(options.path);
    final held = Completer<ResponseBody>();
    _waiting.putIfAbsent(options.path, () => []).add(held);
    return held.future;
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody balance(num total) => json(200, {
      'performance': {'totalEarnings': total},
    });

/// Lets requests reach the server and answers reach the app.
Future<void> settle() async {
  for (var i = 0; i < 20; i++) {
    await Future<void>.delayed(Duration.zero);
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late HeldApi api;
  late HomeCubit cubit;

  setUp(() async {
    await startFakeApi(FakeApi((_) => json(200, {})), token: 't');
    api = HeldApi();
    DioHelper.dio.httpClientAdapter = api;
    cubit = HomeCubit.detached();
    addTearDown(cubit.close);
  });

  test('the balance shows as soon as it arrives, before the unread count',
      () async {
    // ignore: discarded_futures
    cubit.fetchHomeMeta(force: true);
    await settle();

    api.answer(EndPoints.dashboard, balance(235));
    await settle();

    expect(api.waitingFor(EndPoints.technicianNotificationsUnread), 1,
        reason: 'unread count still out');
    expect(cubit.balanceQar, 235);
  });

  test('the refresh no longer downloads the profile (and its photo)',
      () async {
    // ignore: discarded_futures
    cubit.fetchHomeMeta(force: true);
    await settle();
    expect(api.asked, isNot(contains(EndPoints.profile)));
  });

  test('since 1.2.7 the home photo is read from its own address, by version',
      () async {
    // ignore: discarded_futures
    cubit.fetchHomeMeta(force: true);
    await settle();
    api.answer(
      EndPoints.dashboard,
      json(200, {
        'performance': {'totalEarnings': 10, 'homeHeroVersion': 'abc123'},
      }),
    );
    await settle();
    expect(cubit.homeHeroUrl, endsWith('${EndPoints.homeHero}?v=abc123'));
    expect(cubit.homeHeroUrl, startsWith('http'));
  });

  test('a server that still sends the photo itself keeps working', () async {
    // ignore: discarded_futures
    cubit.fetchHomeMeta(force: true);
    await settle();
    api.answer(
      EndPoints.dashboard,
      json(200, {
        'performance': {
          'totalEarnings': 10,
          'homeHeroUrl': 'data:image/png;base64,AAAA',
        },
      }),
    );
    await settle();
    expect(cubit.homeHeroUrl, 'data:image/png;base64,AAAA');
  });

  test('no photo: no address', () async {
    // ignore: discarded_futures
    cubit.fetchHomeMeta(force: true);
    await settle();
    api.answer(
      EndPoints.dashboard,
      json(200, {
        'performance': {'totalEarnings': 10, 'homeHeroVersion': null},
      }),
    );
    await settle();
    expect(cubit.homeHeroUrl, isNull);
  });

  test('an older answer does not replace the balance after a completed job',
      () async {
    // A refresh is out when the job is completed...
    // ignore: discarded_futures
    cubit.fetchHomeMeta(force: true);
    await settle();
    // ...and completing the job asks again.
    // ignore: discarded_futures
    cubit.fetchHomeMeta(force: true);
    await settle();
    expect(api.waitingFor(EndPoints.dashboard), 2);

    // The server answers the first one late, with the figure from before.
    api.answerNewest(EndPoints.dashboard, balance(235));
    await settle();
    api.answer(EndPoints.dashboard, balance(0));
    await settle();

    expect(cubit.balanceQar, 235);
  });

  test('a refresh that failed does not hold back the next one', () async {
    final first = cubit.fetchHomeMeta(force: true);
    await settle();
    api.answer(EndPoints.dashboard, json(502, {}));
    api.answer(EndPoints.technicianNotificationsUnread, json(200, {'count': 0}));
    await first;
    expect(cubit.balanceQar, isNull);

    // Not forced: this is what Home does when it comes back into view.
    // ignore: discarded_futures
    cubit.fetchHomeMeta();
    await settle();
    expect(api.waitingFor(EndPoints.dashboard), 1, reason: 'asked again');

    api.answer(EndPoints.dashboard, balance(235));
    await settle();
    expect(cubit.balanceQar, 235);
  });

  test('a refresh that worked is not repeated within 45 seconds', () async {
    final first = cubit.fetchHomeMeta(force: true);
    await settle();
    api.answer(EndPoints.dashboard, balance(235));
    api.answer(EndPoints.technicianNotificationsUnread, json(200, {'count': 2}));
    await first;
    expect(cubit.unreadNotifications, 2);

    await cubit.fetchHomeMeta();
    expect(api.asked.where((p) => p == EndPoints.dashboard), hasLength(1));
  });
}
