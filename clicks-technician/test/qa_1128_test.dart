// Technician QA of 28 Nov 2026: alarms that would not stop, a technician who
// could not come back Online, Start Job out of reach, the alert's Accept and
// the deactivated-account sign-out.
import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/notifications/job_notification_service.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

String _ago(Duration d) => DateTime.now().subtract(d).toIso8601String();

Map<String, dynamic> _job(String id, String status, {Duration? assignedAgo}) => {
      '_id': id,
      'job_status': status,
      'status': status,
      if (assignedAgo != null) 'assigned_at': _ago(assignedAgo),
      'locationCoordinates': {
        'type': 'Point',
        'coordinates': [51.531, 25.2854],
      },
    };

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('which waiting jobs keep the alarm going', () {
    test('a job assigned minutes ago does', () {
      expect(
        HomeCubit.isRingableAssignment(
            _job('a', 'assigned', assignedAgo: const Duration(minutes: 3))),
        isTrue,
      );
    });

    test('a job assigned months ago does not', () {
      expect(
        HomeCubit.isRingableAssignment(
            _job('a', 'assigned', assignedAgo: const Duration(days: 60))),
        isFalse,
      );
    });

    test('an accepted job never does', () {
      expect(
        HomeCubit.isRingableAssignment(
            _job('a', 'accepted', assignedAgo: const Duration(minutes: 3))),
        isFalse,
      );
    });

    test(
        'with only an old assigned job left, nothing keeps the alarm going '
        '(the ringing job was cancelled)', () {
      final cubit = HomeCubit.detached();
      addTearDown(cubit.close);
      cubit.activeJobs = [
        _job('old', 'assigned', assignedAgo: const Duration(days: 45)),
        _job('older', 'accepted', assignedAgo: const Duration(days: 80)),
      ];
      expect(cubit.hasIncomingAssignedJob, isTrue,
          reason: 'still listed as waiting');
      expect(cubit.hasRingableAssignedJob, isFalse,
          reason: 'but too old to ring');
    });

    test('a fresh assigned job next to old ones keeps it going', () {
      final cubit = HomeCubit.detached();
      addTearDown(cubit.close);
      cubit.activeJobs = [
        _job('old', 'assigned', assignedAgo: const Duration(days: 45)),
        _job('new', 'assigned', assignedAgo: const Duration(minutes: 1)),
      ];
      expect(cubit.hasRingableAssignedJob, isTrue);
    });
  });

  group('Online and Offline', () {
    test('an Offline technician who was given a job can still come Online', () {
      final cubit = HomeCubit.detached();
      addTearDown(cubit.close);
      cubit.isOnline = false;
      cubit.activeJobs = [
        _job('j', 'assigned', assignedAgo: const Duration(minutes: 5)),
      ];
      expect(cubit.canToggleOnlineStatus, isTrue);
    });

    test('an Online technician with a job waiting still cannot go Offline', () {
      final cubit = HomeCubit.detached();
      addTearDown(cubit.close);
      cubit.isOnline = true;
      cubit.activeJobs = [
        _job('j', 'assigned', assignedAgo: const Duration(minutes: 5)),
      ];
      expect(cubit.canToggleOnlineStatus, isFalse);
    });
  });

  group('Start Job at Arrived', () {
    test('no GPS reading yet: the button can be tapped (the server judges)', () {
      final cubit = HomeCubit.detached();
      addTearDown(cubit.close);
      cubit.activeJob = _job('j', 'arrived');
      cubit.lastLatitude = null;
      cubit.lastLongitude = null;
      expect(cubit.canStartJob, isTrue);
    });
  });

  group('Accept pressed on the alert', () {
    AlertAcceptOutcome of(int code, [Object? data]) =>
        JobNotificationService.alertAcceptOutcomeOf(code, data);

    test('accepted', () {
      expect(of(200), AlertAcceptOutcome.accepted);
    });

    test('a second tap finds it already accepted: still success', () {
      expect(of(400, {'error': 'Cannot accept job with status: accepted'}),
          AlertAcceptOutcome.accepted);
      expect(of(400, {'error': 'Cannot accept job with status: en_route'}),
          AlertAcceptOutcome.accepted);
    });

    test('cancelled or given to someone else: gone, no error', () {
      expect(of(400, {'error': 'Cannot accept job with status: cancelled'}),
          AlertAcceptOutcome.gone);
      expect(of(404, {'error': 'Job not found'}), AlertAcceptOutcome.gone);
    });

    test('no connection or a server fault: failed', () {
      expect(of(500, {'error': 'boom'}), AlertAcceptOutcome.failed);
      expect(of(400, {'error': 'Cannot accept job with current status'}),
          AlertAcceptOutcome.failed);
    });
  });

  group('when the session ends', () {
    final signed = RequestOptions(
      path: '/x',
      headers: {'Authorization': 'Bearer t'},
    );
    final unsigned = RequestOptions(path: '/x');

    test('a 401 on a signed request', () {
      expect(DioHelper.isSessionExpired(401, signed), isTrue);
      expect(DioHelper.isSessionExpired(401, unsigned), isFalse,
          reason: 'a wrong password must not wipe the form');
    });

    test('the office deactivated the account', () {
      expect(
        DioHelper.isSessionExpired(
            403, signed, {'error': 'This account has been deactivated'}),
        isTrue,
      );
    });

    test('an application still being reviewed is not a sign-out', () {
      expect(
        DioHelper.isSessionExpired(403, signed, {
          'error': 'Your application has not been approved yet',
          'applicationStatus': 'Pending',
        }),
        isFalse,
      );
    });
  });
}
