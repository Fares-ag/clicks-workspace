import 'package:clicks_admin/features/partners/partner_logic.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('money and amount', () {
    expect(money(10000), 'QAR 10,000');
    expect(money('1234.5'), 'QAR 1,234.50');
    expect(money(null), 'QAR 0');
    expect(numText(12.0), '12');
    expect(numText(12.5), '12.5');
    expect(numText(null), '');
  });

  test('business cut label', () {
    expect(
      formatCut({'cutType': 'profit', 'cutPercent': 12.5}),
      'Profit 12.5%',
    );
    expect(formatCut({}), 'Revenue 0%');
  });

  test('partner terms', () {
    expect(
      formulaCap(investment: 10000, profitPerPeriod: 4000, period: 2),
      18000,
    );
    expect(periodEnd(DateTime(2026, 1, 31), 1), DateTime(2026, 3, 3));
    expect(periodEnd(DateTime(2026, 11, 15), 2), DateTime(2027, 1, 15));
    expect(capPercent(7000, 14000), 50);
    expect(capPercent(20000, 14000), 100);
    expect(capPercent(5, 0), 0);
    expect(withdrawalTypeLabel('both'), 'Both');
    expect(withdrawalTypeLabel(null), 'Earnings');
  });

  test('sources search and hidden names', () {
    final sources = [
      {
        'mainSourceName': 'Phone Call',
        'subSources': [
          {'name': 'Hotline'},
        ],
      },
      {'mainSourceName': 'WhatsApp', 'subSources': []},
    ];
    expect(filterSources(sources, 'hot').length, 1);
    expect(
      filterSources(sources, 'whats').single['mainSourceName'],
      'WhatsApp',
    );
    expect(filterSources(sources, '').length, 2);
    expect(isHiddenSourceName(' Historical Import '), isTrue);
  });
}
