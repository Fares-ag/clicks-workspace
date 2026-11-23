// The SOS inspection fee as the app reads it from a job.
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/services/session_resume.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/features/activity/models/job_history_response.dart';
import 'package:clicks_user/features/home/inspection_fee.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('a job without a fee has none (every older server, most jobs)', () {
    expect(InspectionFee.fromJob(const {'job_status': 'pending'}), isNull);
    expect(
      InspectionFee.fromJob(const {
        'inspection_fee': {'status': 'none', 'amount': 0},
      }),
      isNull,
    );
    expect(InspectionFee.fromJob(null), isNull);
  });

  test('a fee that is due is waiting for payment, with its deadline', () {
    final fee = InspectionFee.fromJob(const {
      'inspection_fee': {
        'status': 'due',
        'amount': 100,
        'due_until': '2026-11-20T10:10:00.000Z',
      },
    })!;
    expect(fee.awaitingPayment, isTrue);
    expect(fee.expired, isFalse);
    expect(fee.amountLabel, '100');
    final now = DateTime.parse('2026-11-20T10:00:55.000Z');
    expect(formatFeeTimeLeft(fee.timeLeft(now)!), '9:05');
    // Past the deadline the countdown stops at zero, it never goes negative.
    expect(fee.timeLeft(DateTime.parse('2026-11-20T11:00:00.000Z')), Duration.zero);
  });

  test('expired can still be paid; paid and waived are not waiting', () {
    InspectionFee of(String status) => InspectionFee.fromJob({
          'inspection_fee': {'status': status, 'amount': 99.5},
        })!;
    expect(of('expired').awaitingPayment, isTrue);
    expect(of('expired').expired, isTrue);
    expect(of('paid').awaitingPayment, isFalse);
    expect(of('paid').paid, isTrue);
    expect(of('waived').awaitingPayment, isFalse);
    expect(of('due').amountLabel, '99.50');
  });

  test('only a fee paid by card has a receipt of its own', () {
    InspectionFee of(Map<String, dynamic> fee) =>
        InspectionFee.fromJob({'inspection_fee': fee})!;
    expect(of({'status': 'paid', 'amount': 100, 'receipt': true}).hasReceipt, isTrue);
    final refunded = of({'status': 'refunded', 'amount': 100, 'receipt': true});
    expect(refunded.hasReceipt, isTrue);
    expect(refunded.refunded, isTrue);
    // Put on the bill by dispatch: it is on the job's receipt, not its own.
    expect(of({'status': 'waived', 'amount': 100, 'collect_on_site': true}).hasReceipt, isFalse);
    // An older server never sends the field.
    expect(of({'status': 'paid', 'amount': 100}).hasReceipt, isFalse);
  });

  test('a past job carries its fee, and one without a fee carries none', () {
    Map<String, dynamic> job([Map<String, dynamic>? fee]) => {
          '_id': 'j1',
          'dateTime': '2026-11-20T09:00:00.000Z',
          'jobType': 'Jump Start',
          'issue': 'Car will not start',
          'location': 'Doha',
          'job_status': 'cancelled',
          if (fee != null) 'inspection_fee': fee,
        };
    final withFee = JobDto.fromJson(
      job({'status': 'refunded', 'amount': 100, 'receipt': true}),
    );
    expect(withFee.inspectionFee?.hasReceipt, isTrue);
    expect(withFee.inspectionFee?.refunded, isTrue);
    expect(JobDto.fromJson(job()).inspectionFee, isNull);
  });

  // Phone test 22 Nov: dispatch turned an SOS into a job held for the fee and
  // the customer stayed on "Help is on its way" until the app was reopened.
  group('a fee that falls due moves the customer off the SOS screens', () {
    const feeHeld = <String, dynamic>{
      'active_sos': null,
      'live_job': {
        '_id': 'job-1',
        'job_status': 'pending',
        'inspection_fee': {
          'status': 'due',
          'amount': 100,
          'due_until': '2026-11-22T19:10:00.000Z',
        },
      },
    };

    test('the session for a fee-held job opens the screen that asks for it', () {
      final target = SessionResume.resolve(feeHeld);
      expect(target.route, Routes.findingTechnician);
      expect(target.jobId, 'job-1');
      expect(SessionSync.pollMayOpen(target), isTrue);
    });

    test('the app listens for the fee events the server sends', () {
      expect(
        CustomerSocketService.sessionMoveEvents,
        containsAll(<String>[
          'inspectionFeeDue',
          'inspectionFeePaid',
          'inspectionFeeExpired',
        ]),
      );
    });

    test('a waiting screen is polled often enough to leave time to pay', () {
      // The fee is held for 10 minutes; a missed event costs one poll.
      expect(SessionSync.waitPollEvery, lessThanOrEqualTo(const Duration(seconds: 20)));
    });

    test('the poll only moves forward: never Home, never back to the countdown', () {
      SessionTarget of(Map<String, dynamic> session) => SessionResume.resolve(session);
      // An answer with nothing live in it (request still saving, server fault).
      expect(SessionSync.pollMayOpen(of(const {})), isFalse);
      expect(
        SessionSync.pollMayOpen(of(const {
          'active_sos': {'_id': 'sos-1', 'status': 'pending'},
        })),
        isFalse,
      );
      // Unpaid or parked jobs are cards on Home, not somewhere a poll goes.
      expect(
        SessionSync.pollMayOpen(of(const {
          'session_kind': 'unpaid',
          'unpaid_job': {'_id': 'job-9', 'job_status': 'completed'},
        })),
        isFalse,
      );
      // Dispatch took the call, or a technician is assigned: move on.
      expect(
        SessionSync.pollMayOpen(of(const {
          'active_sos': {'_id': 'sos-1', 'status': 'in_call'},
        })),
        isTrue,
      );
      expect(
        SessionSync.pollMayOpen(of(const {
          'live_job': {'_id': 'job-1', 'job_status': 'assigned'},
        })),
        isTrue,
      );
    });
  });
}
