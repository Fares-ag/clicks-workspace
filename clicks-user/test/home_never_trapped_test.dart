import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/session_resume.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/features/activity/models/job_history_response.dart';
import 'package:clicks_user/features/home/home_session_cards.dart';
import 'package:clicks_user/features/home/skipcash_api.dart';
import 'package:flutter_test/flutter_test.dart';

Map<String, dynamic> _job(String status, {Map? garage, Map? pricing}) => {
      '_id': 'job1',
      'job_status': status,
      'payment_status': 'unpaid',
      'price': 100,
      if (garage != null) 'garage': garage,
      if (pricing != null) 'pricing': pricing,
    };

void main() {
  group('parked and unpaid jobs never take Home away', () {
    test('on hold, at the garage and unpaid are opened over Home', () {
      final held = SessionResume.resolve({'live_job': _job('on_hold')});
      final garage = SessionResume.resolve({
        'live_job': _job('on_hold', garage: {'phase': 'at_garage'}),
      });
      final unpaid = SessionResume.resolve({
        'session_kind': 'unpaid',
        'unpaid_job': _job('completed'),
      });
      expect(held.overHome, isTrue);
      expect(garage.overHome, isTrue);
      expect(unpaid.overHome, isTrue);
    });

    test('live screens and Home itself are not', () {
      expect(SessionResume.resolve({'live_job': _job('en_route')}).overHome, isFalse);
      expect(SessionResume.resolve({'live_job': _job('in_progress')}).overHome, isFalse);
      expect(SessionResume.resolve(const {}).overHome, isFalse);
      expect(SessionResume.resolve(const {}).route, Routes.home);
    });
  });

  group('what Home shows from the session', () {
    test('a service request still with dispatch', () {
      final session = {
        'active_service_request': {'_id': 'sr1', 'status': 'pending', 'service_type': 'battery_change'},
      };
      expect(HomeSessionInfo.activeServiceRequest(session)?['_id'], 'sr1');
      expect(
        HomeSessionInfo.activeServiceRequest({
          'active_service_request': {'_id': 'sr1', 'status': 'cancelled'},
        }),
        isNull,
      );
      expect(HomeSessionInfo.activeServiceRequest(const {}), isNull);
    });

    test('a job on hold, but not one the garage card already covers', () {
      expect(HomeSessionInfo.heldJob({'live_job': _job('on_hold')})?['_id'], 'job1');
      expect(
        HomeSessionInfo.heldJob({
          'live_job': _job('on_hold', garage: {'phase': 'at_garage'}),
        }),
        isNull,
      );
      expect(HomeSessionInfo.heldJob({'live_job': _job('en_route')}), isNull);
    });

    test('an unpaid job', () {
      expect(HomeSessionInfo.unpaidJob({'unpaid_job': _job('completed')})?['_id'], 'job1');
      expect(HomeSessionInfo.unpaidJob(const {}), isNull);
    });
  });

  group('Home stays the registered screen', () {
    setUp(ActiveSessionScreen.resetForTest);
    tearDown(ActiveSessionScreen.resetForTest);

    test('a replacement Home is not unregistered by the old one leaving', () {
      final oldHome = Object();
      final newHome = Object();
      ActiveSessionScreen.enterHome(oldHome, () => true);
      // The new Home's initState runs before the old Home's dispose.
      ActiveSessionScreen.enterHome(newHome, () => true);
      ActiveSessionScreen.leaveHome(oldHome);
      expect(ActiveSessionScreen.route, Routes.home);
      expect(ActiveSessionScreen.isOnTop, isTrue);
    });

    test('Home is registered again as soon as a session screen leaves', () {
      final home = Object();
      ActiveSessionScreen.enterHome(home, () => true);
      ActiveSessionScreen.enter(Routes.technicianTracking, 'job1', () => true);
      expect(ActiveSessionScreen.route, Routes.technicianTracking);
      ActiveSessionScreen.leave(Routes.technicianTracking, 'job1');
      expect(ActiveSessionScreen.route, Routes.home);
      expect(ActiveSessionScreen.key, Routes.home);
    });

    test('nothing is registered when no Home is mounted', () {
      expect(ActiveSessionScreen.route, isNull);
      expect(ActiveSessionScreen.isOnTop, isFalse);
    });
  });

  group('amounts', () {
    test('history shows what was charged, with decimals, not the base price', () {
      final dto = JobDto.fromJson({
        '_id': 'job1',
        'dateTime': '2026-11-13T10:00:00.000Z',
        'job_status': 'completed',
        'payment_status': 'paid',
        'price': 100,
        'pricing': {'total': 187.5},
      });
      expect(dto.price, 100);
      expect(dto.total, 187.5);
    });

    test('an old server without pricing still shows the base price', () {
      final dto = JobDto.fromJson({
        '_id': 'job1',
        'dateTime': '2026-11-13T10:00:00.000Z',
        'job_status': 'completed',
        'price': 100,
      });
      expect(dto.total, 100);
    });
  });

  test('a refused card checkout is recognised by its code, not its wording', () {
    expect(
      const SkipcashException('SKIPCASH_DISABLED', 'تعذّر بدء الدفع بالبطاقة').cardPaymentOff,
      isTrue,
    );
    expect(const SkipcashException('SERVER_ERROR', 'x').cardPaymentOff, isFalse);
    expect(const SkipcashException(null, 'x').cardPaymentOff, isFalse);
  });
}
