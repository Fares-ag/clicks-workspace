import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/features/money_requests/logic/money_request_events.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Found on the emulator (1 Dec 2026): finance approved a request and then
/// sent it; the "approved" notice (it has an Open button) never closed, so
/// the "sent" notice never showed. Flutter keeps a bar with a button on
/// screen until it is tapped unless the bar says otherwise.
void main() {
  setUp(() {
    AppSnackBars.clear();
    MoneyRequestEvents.debugReset();
  });

  Future<void> pumpApp(WidgetTester tester) async {
    await tester.pumpWidget(MaterialApp(
      navigatorKey: AppContext.navigatorKey,
      home: const Scaffold(body: SizedBox.expand()),
    ));
  }

  /// Lets [seconds] pass in small steps, so animations end and the bar's
  /// own timer runs as on a phone.
  Future<void> wait(WidgetTester tester, int seconds) async {
    for (var i = 0; i < seconds * 10; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  testWidgets('approved then sent: each notice shows, then closes by itself',
      (tester) async {
    await pumpApp(tester);

    MoneyRequestEvents.receive({'request_id': 'r1', 'status': 'approved'});
    MoneyRequestEvents.receive({'request_id': 'r1', 'status': 'sent'});
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.text('Finance approved your money request.'), findsOneWidget);
    expect(find.text('Open'), findsOneWidget);

    await wait(tester, 4);
    expect(find.text('Finance approved your money request.'), findsNothing);
    expect(find.text('Finance sent your money by Fawran.'), findsOneWidget);

    await wait(tester, 5);
    expect(find.text('Finance sent your money by Fawran.'), findsNothing);
    expect(find.text('Open'), findsNothing);
  });
}
