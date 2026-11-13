import 'package:clicks_user/features/activity/cubit/activity_cubit.dart';
import 'package:clicks_user/features/activity/models/activity_repos.dart';
import 'package:clicks_user/features/activity/models/job_history_response.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _job(String id, {int? rating}) => {
      '_id': id,
      'dateTime': '2026-11-13T12:08:00.000Z',
      'jobType': 'Jump Start',
      'issue': 'test',
      'location': '25.28, 51.53',
      'job_status': 'completed',
      'price': 150,
      if (rating != null) 'rating': rating,
    };

class _FakeRepo extends ActivityRepository {
  final List<Object> answers; // JobsHistoryResponse or Exception, in order
  int calls = 0;
  _FakeRepo(this.answers);

  @override
  Future<JobsHistoryResponse> getJobsHistory({int page = 1, int limit = 20}) async {
    final answer = answers[calls < answers.length ? calls : answers.length - 1];
    calls += 1;
    if (answer is Exception) throw answer;
    return answer as JobsHistoryResponse;
  }
}

JobsHistoryResponse _page(List<Map<String, dynamic>> jobs) =>
    JobsHistoryResponse.fromJson({'jobs': jobs, 'has_more': false});

void main() {
  group('ActivityCubit.refresh (QA 2026-11-13: rating shown as empty stars)', () {
    test('a rating saved after the first load appears after refresh', () async {
      final repo = _FakeRepo([
        _page([_job('j1')]),
        _page([_job('j1', rating: 5)]),
      ]);
      final cubit = ActivityCubit(repo);
      await cubit.loadHistory();
      expect((cubit.state as ActivitySuccess).jobs.single.rating, isNull);

      final seen = <ActivityState>[];
      final sub = cubit.stream.listen(seen.add);
      await cubit.refresh();
      await Future<void>.delayed(Duration.zero);
      await sub.cancel();

      expect((cubit.state as ActivitySuccess).jobs.single.rating, 5);
      // No loading flash: the list stays on screen while the new one loads.
      expect(seen.whereType<ActivityLoading>(), isEmpty);
      await cubit.close();
    });

    test('a failed refresh keeps the list already shown', () async {
      final repo = _FakeRepo([
        _page([_job('j1', rating: 4)]),
        Exception('offline'),
      ]);
      final cubit = ActivityCubit(repo);
      await cubit.loadHistory();
      await cubit.refresh();
      final state = cubit.state;
      expect(state, isA<ActivitySuccess>());
      expect((state as ActivitySuccess).jobs.single.rating, 4);
      await cubit.close();
    });

    test('refresh before any successful load does a normal load', () async {
      final repo = _FakeRepo([_page([_job('j1')])]);
      final cubit = ActivityCubit(repo);
      await cubit.refresh();
      expect(cubit.state, isA<ActivitySuccess>());
      expect(repo.calls, 1);
      await cubit.close();
    });
  });
}
