import 'package:clicks_technician/features/home/ui/view/widgets/collect_payment_sheet.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  late List<(String, bool)> recorded;
  late int rechecks;

  setUp(() {
    recorded = [];
    rechecks = 0;
  });

  Widget app(double? total) {
    return ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => Center(
              child: ElevatedButton(
                onPressed: () => showCollectPaymentSheet(
                  context,
                  total: Future.value(total),
                  onConfirm: (method, {required cancelCard}) =>
                      recorded.add((method, cancelCard)),
                  onRecheck: () => rechecks += 1,
                ),
                child: const Text('open'),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Future<void> open(WidgetTester tester, double? total, {Size size = const Size(390, 844)}) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(app(total));
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
  }

  testWidgets('one tap on a method records nothing; Confirm does', (tester) async {
    await open(tester, 250);

    await tester.tap(find.text('Cash'));
    await tester.pumpAndSettle();
    expect(find.text('Confirm payment'), findsOneWidget);
    expect(find.text('QAR 250.00'), findsOneWidget);
    expect(find.text('by Cash'), findsOneWidget);
    expect(recorded, isEmpty);

    await tester.tap(find.text('Back'));
    await tester.pumpAndSettle();
    expect(recorded, isEmpty);
    expect(find.text('Collect your Payment'), findsOneWidget);

    await tester.tap(find.text('Fawran'));
    await tester.pumpAndSettle();
    expect(find.text('by Fawran'), findsOneWidget);
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();

    expect(recorded, [('fawran', false)]);
    expect(find.text('Collect your Payment'), findsNothing);
  });

  testWidgets('a price of 0 is called out before it can be confirmed', (tester) async {
    await open(tester, 0);
    await tester.tap(find.text('Cash'));
    await tester.pumpAndSettle();

    expect(find.textContaining('The price is QAR 0'), findsOneWidget);
    expect(find.text('Confirm'), findsNothing);
    await tester.tap(find.text('Confirm QAR 0'));
    await tester.pumpAndSettle();
    expect(recorded, [('cash', false)]);
  });

  testWidgets('on a small phone every choice can be reached, the last one too', (tester) async {
    // 320 x 480 is smaller than any phone a technician carries; before the
    // fix the list overflowed its sheet even on a 6.5 inch screen.
    await open(tester, 250, size: const Size(320, 480));
    expect(tester.takeException(), isNull);

    final last = find.text('Cancel card payment, take cash');
    await tester.scrollUntilVisible(
      last,
      80,
      scrollable: find.descendant(
        of: find.byType(CollectPaymentSheet),
        matching: find.byType(Scrollable),
      ),
    );
    await tester.tap(last);
    await tester.pumpAndSettle();

    expect(find.text('by Cash'), findsOneWidget);
    expect(find.textContaining('card payment is cancelled first'), findsOneWidget);
    await tester.tap(find.text('Confirm'));
    await tester.pumpAndSettle();
    expect(recorded, [('cash', true)]);
    expect(tester.takeException(), isNull);
  });

  testWidgets('re-check asks SkipCash and records no payment', (tester) async {
    await open(tester, 250);
    await tester.tap(find.text('Re-check card payment'));
    await tester.pumpAndSettle();
    expect(rechecks, 1);
    expect(recorded, isEmpty);
    expect(find.text('Confirm payment'), findsNothing);
  });
}
