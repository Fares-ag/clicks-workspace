import 'package:clicks_technician/features/home/ui/view/notifications_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/test_app.dart';

const _long = 'Flat tire · Ahmed Mohamed · Building 12, Street 840, Zone 33, '
    'Al Markhiya, Doha, next to the petrol station on the service road, '
    'white Toyota Land Cruiser parked on the right-hand side';

void main() {
  setUpAll(loadAppFont);

  final items = [
    {
      'title': 'New job',
      'body': 'Flat tire · Ahmed Mohamed',
      'createdAt': DateTime.now().toUtc().toIso8601String(),
    },
  ];

  Future<void> show(WidgetTester tester, Widget card) async {
    usePhoneScreen(tester);
    await tester.pumpWidget(
      testApp(
        home: Scaffold(
          body: Padding(padding: const EdgeInsets.all(16), child: card),
        ),
      ),
    );
    await tester.pump();
  }

  testWidgets('the bell list says which job, not only "New job"',
      (tester) async {
    await show(
      tester,
      NotificationsCard(items: items, showBody: true, bodyMaxLines: 2),
    );

    expect(find.text('New job'), findsOneWidget);
    expect(find.text('Flat tire · Ahmed Mohamed'), findsOneWidget);
  });

  testWidgets('a long message is cut to two lines in the bell list',
      (tester) async {
    await show(
      tester,
      NotificationsCard(
        items: [
          {...items.first, 'body': _long},
        ],
        showBody: true,
        bodyMaxLines: 2,
      ),
    );

    final text = tester.widget<Text>(find.text(_long));
    expect(text.maxLines, 2);
    expect(text.overflow, TextOverflow.ellipsis);
    expect(tester.takeException(), isNull);
  });

  testWidgets('the full page shows the whole message', (tester) async {
    await show(
      tester,
      NotificationsCard(
        items: [
          {...items.first, 'body': _long},
        ],
        showBody: true,
      ),
    );

    expect(tester.widget<Text>(find.text(_long)).maxLines, isNull);
  });
}
