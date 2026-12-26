import 'package:clicks_technician/features/job_papers/logic/receipt_text.dart';
import 'package:flutter_test/flutter_test.dart';

ReadLine _at(String text, double x, double y, {double height = 20, double slope = 0}) {
  final x2 = x + text.length * 10;
  return ReadLine(text,
      x1: x, y1: y + x * slope, x2: x2, y2: y + x2 * slope, height: height);
}

/// A receipt as rows of (left, right) words.
List<ReadLine> _receipt(List<(String, String)> rows, {double slope = 0}) => [
      for (final (i, row) in rows.indexed) ...[
        _at(row.$1, 40, 60 + i * 34, slope: slope),
        if (row.$2.isNotEmpty) _at(row.$2, 420, 60 + i * 34, slope: slope),
      ],
    ];

void main() {
  group('the total on a receipt', () {
    num? total(List<(String, String)> rows, {double slope = 0}) =>
        readTotal(_receipt(rows, slope: slope));

    test('is the number at the other end of the TOTAL line', () {
      expect(
          total([('BATTERY SHOP', ''), ('Battery 70Ah', '260.00'), ('TOTAL', '260.00')]),
          260);
    });

    test('is found on a photo that is not straight', () {
      for (final slope in [-0.12, -0.05, 0.05, 0.12]) {
        expect(
            total([
              ('Battery 70Ah', '250.00'),
              ('Old battery', '10.00'),
              ('TOTAL', '240.00'),
              ('Cash', '300.00'),
            ], slope: slope),
            240,
            reason: 'slope $slope');
      }
    });

    test('is not the subtotal, the VAT or the change', () {
      expect(
          total([
            ('Sub Total', '100.00'),
            ('Total VAT', '5.00'),
            ('Grand Total', '105.00'),
            ('Cash', '200.00'),
            ('Change', '95.00'),
          ]),
          105);
    });

    test('can have thousands, a currency or a comma for the point', () {
      expect(total([('TOTAL', '4,100.00')]), 4100);
      expect(total([('TOTAL', 'QAR 1,234.50')]), 1234.5);
      expect(total([('Total Amount', '260,00')]), 260);
    });

    test('can stand alone under its word', () {
      expect(total([('TOTAL', ''), ('QAR 75.00', '')]), 75);
    });

    test('is nothing when no line says so: the technician types it', () {
      expect(total([('Battery', '260.00'), ('Phone', '44441234')]), isNull);
      expect(readTotal(const []), isNull);
      expect(total([('Total Items', '3')]), isNull);
    });
  });

  group('the red number', () {
    String number(List<ReadLine> lines, [String typed = '4821']) =>
        readNumber(lines, typed);

    test('that was typed is taken wherever it is on the paper', () {
      expect(number([_at('JOB CARD', 10, 10), _at('4821', 300, 10)]), '4821');
    });

    test('is another one only right after "NO."', () {
      expect(number([_at('NO. 4812', 300, 10, height: 30)]), '4812');
      expect(number([_at('NO: 4812', 300, 10, height: 30)]), '4812');
      expect(number([_at('4812', 300, 10)]), '');
    });

    test('is never a plate, a phone number or a number of another length', () {
      expect(number([_at('Car No 1234', 10, 10)]), '');
      expect(number([_at('Mobile No. 5550', 10, 10)]), '');
      expect(number([_at('NO. 48213', 10, 10)]), '');
    });

    test('is not guessed when the Job ID is not a number', () {
      expect(number([_at('NO. 4812', 10, 10)], 'JOB-A'), '');
      expect(number([_at('NO. 4812', 10, 10)], ''), '');
    });
  });

  test('the shop, the receipt number and the day', () {
    final read = readReceipt(
      _receipt([
        ('SAMPLE AUTO PARTS', ''),
        ('Receipt No: A-1093', ''),
        ('Date: 24/12/2026 14:20', ''),
        ('TOTAL', '260.00'),
      ]),
      now: DateTime(2026, 12, 26),
    );
    expect(read.shop, 'SAMPLE AUTO PARTS');
    expect(read.receiptNo, 'A-1093');
    expect(read.date, '2026-12-24');
    expect(read.total, 260);
  });

  test('a day that cannot be right is left out', () {
    String day(String text) =>
        readDate([_at(text, 0, 0)], now: DateTime(2026, 12, 26));
    expect(day('24 Dec 2026'), '2026-12-24');
    expect(day('2026-12-20'), '2026-12-20');
    expect(day('31/02/2026'), '');
    expect(day('01/01/2019'), '');
    expect(day('05/01/2027'), '');
  });
}
