// The SOS inspection fee as the app reads it from a job.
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
}
