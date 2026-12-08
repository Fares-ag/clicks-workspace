import 'package:clicks_admin/features/money_requests/money_request_actions.dart';
import 'package:clicks_admin/features/payments/money_ui.dart';
import 'package:clicks_admin/features/payments/payments_api.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('money is written as QAR 1,234.50', () {
    expect(formatMoney(1234.5), 'QAR 1,234.50');
    expect(formatMoney('99'), 'QAR 99.00');
    expect(formatMoney(null), '—');
    expect(formatMoney('abc'), '—');
    expect(formatMoney(-12.3), 'QAR -12.30');
  });

  test('typed amounts must be above zero, two decimals', () {
    expect(parseAmount('1,250.555'), 1250.56);
    expect(parseAmount('0'), isNull);
    expect(parseAmount(''), isNull);
    expect(parseAmount('-5'), isNull);
  });

  test('who acted, as the website writes it', () {
    expect(
      actorLabel({
        'type': 'admin',
        'role': 'Super Admin',
        'id': 'abc123456',
      }, 'abc123456'),
      'Super Admin #123456 (you)',
    );
    expect(
      actorLabel({'type': 'finance', 'name': 'Sara', 'id': 'x'}, ''),
      'finance · Sara',
    );
    expect(actorLabel(null, ''), '—');
  });

  test('job labels', () {
    expect(
      jobLabel({
        'job': {'_id': '1', 'job_reference': 'QA-7001', 'clientName': 'Ahmed'},
      }),
      'QA-7001 · Ahmed',
    );
    expect(jobLabel({'job_id': '6b143076061fa27ee6c124e4'}), 'Job #c124e4');
    expect(jobLabel({'subscription_id': 'abcdef123456'}), 'Membership #123456');
  });

  test('refunds open for a decision', () {
    expect(isRefundOpen('requested'), isTrue);
    expect(isRefundOpen('failed'), isTrue);
    expect(isRefundOpen('processing'), isFalse);
    expect(refundStatus('processing').$2, 'Awaiting SkipCash');
  });

  test('money request labels', () {
    final r = {
      'number': 12,
      'purpose': 'job_part',
      'job': {'id': 'j', 'reference': 'QA-7001'},
      'technician': {'name': 'Khalid Hassan'},
      'status': 'sent',
    };
    expect(requestLabel(r), 'MR-12');
    expect(purposeWithJob(r), 'Parts for job QA-7001');
    expect(firstName(r), 'Khalid');
    expect(transferMethodLabel(r), 'Fawran');
  });
}
