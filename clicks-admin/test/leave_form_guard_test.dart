import 'package:clicks_admin/core/components/dispatch_ui.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Opens a guarded form from a home page; returns after it is on screen.
Future<void> _openForm(WidgetTester tester) async {
  await tester.pumpWidget(
    MaterialApp(
      home: Builder(
        builder:
            (context) => Scaffold(
              body: Center(
                child: TextButton(
                  onPressed:
                      () => Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder:
                              (_) => const LeaveFormGuard(
                                child: Scaffold(
                                  body: Padding(
                                    padding: EdgeInsets.all(40),
                                    child: TextField(key: Key('field')),
                                  ),
                                ),
                              ),
                        ),
                      ),
                  child: const Text('open'),
                ),
              ),
            ),
      ),
    ),
  );
  await tester.tap(find.text('open'));
  await tester.pumpAndSettle();
  expect(find.byKey(const Key('field')), findsOneWidget);
}

void main() {
  testWidgets('an untouched form is left without asking', (tester) async {
    await _openForm(tester);
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Leave this form?'), findsNothing);
    expect(find.text('open'), findsOneWidget);
  });

  testWidgets('a touched form asks before leaving', (tester) async {
    await _openForm(tester);
    await tester.tap(find.byKey(const Key('field')));
    await tester.enterText(find.byKey(const Key('field')), 'typed');
    await tester.pumpAndSettle();
    await tester.binding.handlePopRoute();
    await tester.pumpAndSettle();
    expect(find.text('Leave this form?'), findsOneWidget);
    await tester.tap(find.text('Stay'));
    await tester.pumpAndSettle();
    expect(find.text('typed'), findsOneWidget);
  });
}
