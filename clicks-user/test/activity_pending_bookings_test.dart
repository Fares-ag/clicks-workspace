// Activity lists bookings still waiting for a technician above the jobs.
// They are not jobs yet, so the job list alone left them out. The server
// sends them with the first page of the history (deployed 25 Nov 2026).
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/features/activity/activity_screen.dart';
import 'package:clicks_user/features/activity/cubit/activity_cubit.dart';
import 'package:clicks_user/features/activity/models/activity_repos.dart';
import 'package:clicks_user/features/activity/models/job_history_response.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _job(
  String id, {
  String status = 'completed',
  Object? technician,
}) =>
    {
      '_id': id,
      'dateTime': '2026-11-13T12:08:00.000Z',
      'jobType': 'Jump Start',
      'issue': 'test',
      'location': 'West Bay',
      'job_status': status,
      'price': 150,
      if (technician != null) 'assignedTechnician': technician,
    };

Map<String, dynamic> _booking(String id) => {
      'id': id,
      'service_type': 'Battery Change',
      'status': 'pending',
      'createdAt': '2026-11-25T08:00:00.000Z',
      'location': {'address': 'The Pearl'},
    };

class _FakeRepo extends ActivityRepository {
  _FakeRepo(this.pages);

  final Map<int, JobsHistoryResponse> pages;

  @override
  Future<JobsHistoryResponse> getJobsHistory({int page = 1, int limit = 20}) async =>
      pages[page]!;
}

void main() {
  group('reading the history', () {
    test('waiting bookings come with the first page', () {
      final res = JobsHistoryResponse.fromJson({
        'jobs': [_job('j1')],
        'pending_bookings': [_booking('b1'), 'not a booking'],
        'has_more': false,
      });
      expect(res.jobs.single.id, 'j1');
      expect(res.pendingBookings.single['id'], 'b1');
    });

    test('a server that does not send them: none, and nothing breaks', () {
      final res = JobsHistoryResponse.fromJson({'jobs': [_job('j1')]});
      expect(res.pendingBookings, isEmpty);
    });

    test('a job nobody has been given yet is "pending", not "ongoing"', () {
      expect(JobDto.fromJson(_job('j1', status: 'pending')).awaitingTechnician, isTrue);
      expect(
        JobDto.fromJson(_job('j2', status: 'pending', technician: 'tech1')).awaitingTechnician,
        isFalse,
      );
      expect(JobDto.fromJson(_job('j3', status: 'ongoing')).awaitingTechnician, isFalse);
      expect(JobDto.fromJson(_job('j4')).awaitingTechnician, isFalse);
    });
  });

  group('the list keeps them', () {
    test('a later page of jobs does not wipe the waiting bookings', () async {
      final cubit = ActivityCubit(_FakeRepo({
        1: JobsHistoryResponse.fromJson({
          'jobs': [_job('j1')],
          'pending_bookings': [_booking('b1')],
          'has_more': true,
        }),
        // Later pages carry jobs only.
        2: JobsHistoryResponse.fromJson({
          'jobs': [_job('j2')],
          'has_more': false,
        }),
      }));
      await cubit.loadHistory();
      expect((cubit.state as ActivitySuccess).pendingBookings.single['id'], 'b1');

      await cubit.loadMore();
      final state = cubit.state as ActivitySuccess;
      expect(state.jobs.map((j) => j.id), ['j1', 'j2']);
      expect(state.pendingBookings.single['id'], 'b1');
      await cubit.close();
    });

    test('a refresh takes the fresh list: a booking that got its technician goes', () async {
      final repo = _FakeRepo({
        1: JobsHistoryResponse.fromJson({
          'jobs': <Map<String, dynamic>>[],
          'pending_bookings': [_booking('b1')],
        }),
      });
      final cubit = ActivityCubit(repo);
      await cubit.loadHistory();
      expect((cubit.state as ActivitySuccess).pendingBookings, hasLength(1));

      repo.pages[1] = JobsHistoryResponse.fromJson({
        'jobs': [_job('j1', status: 'ongoing', technician: 'tech1')],
        'pending_bookings': <Map<String, dynamic>>[],
      });
      await cubit.refresh();
      final state = cubit.state as ActivitySuccess;
      expect(state.pendingBookings, isEmpty);
      expect(state.jobs.single.id, 'j1');
      await cubit.close();
    });
  });

  group('on the screen', () {
    testWidgets('a waiting booking is a "Pending" row that opens its waiting screen',
        (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);
      final booking = _booking('b1');
      final job = JobDto.fromJson(_job('j1'));
      final opened = <RouteSettings>[];

      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => MaterialApp(
            home: Scaffold(
              body: JobsExactScreenFromApi(
                items: [
                  pendingBookingCard(booking),
                  JobCardData(
                    dateTime: job.dateTime,
                    title: job.jobType,
                    jobId: null,
                    priceQar: job.price,
                    status: job.status,
                    paid: true,
                    technician: '',
                    vehicle: '',
                    location: job.location,
                    imageAsset: 'assets/images/car_example2.png',
                  ),
                ],
                jobs: [null, job],
                bookings: [booking, null],
              ),
            ),
            onGenerateRoute: (settings) {
              opened.add(settings);
              return MaterialPageRoute<void>(builder: (_) => const SizedBox());
            },
          ),
        ),
      );
      await tester.pump();

      // The booking's row says "Pending" and offers "View"; the job's row
      // keeps its own status.
      expect(find.text('home.booking_pending'), findsOneWidget);
      expect(find.text('home.view_request'), findsOneWidget);
      expect(find.text('activity.completed_jobs'), findsOneWidget);

      await tester.tap(find.text('home.view_request'));
      await tester.pumpAndSettle();
      expect(opened.single.name, Routes.serviceWaiting);
    });

    test('the card is built from the booking: service, place, no price yet', () {
      final card = pendingBookingCard(_booking('b1'));
      expect(card.awaitingTechnician, isTrue);
      expect(card.status, JobStatus.ongoing);
      expect(card.location, 'The Pearl');
      expect(card.priceQar, isNull);
      expect(card.jobId, isNull);
      expect(card.title, isNotEmpty);
    });
  });
}
