import 'package:clicks_technician/features/home/ui/view/active_job_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  Future<String?> openAnd(WidgetTester tester, Future<void> Function() act) async {
    String? result = 'not closed';
    await tester.pumpWidget(
      ScreenUtilInit(
        designSize: const Size(375, 812),
        builder: (_, __) => MaterialApp(
          home: Builder(
            builder: (context) => TextButton(
              onPressed: () async {
                result = await showDialog<String>(
                  context: context,
                  builder: (_) => const HoldReasonDialog(),
                );
              },
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
    await act();
    await tester.pumpAndSettle();
    return result;
  }

  testWidgets('Submit returns the reason and closes without an error', (tester) async {
    final r = await openAnd(tester, () async {
      await tester.enterText(find.byType(TextField), '  Waiting for a part  ');
      await tester.tap(find.text('Submit'));
    });
    expect(r, 'Waiting for a part');
    expect(find.byType(HoldReasonDialog), findsNothing);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Cancel closes with nothing, after text was typed', (tester) async {
    final r = await openAnd(tester, () async {
      await tester.enterText(find.byType(TextField), 'something');
      await tester.tap(find.text('Cancel'));
    });
    expect(r, isNull);
    expect(tester.takeException(), isNull);
  });

  testWidgets('Submit with an empty reason keeps the dialog open', (tester) async {
    await openAnd(tester, () async {
      await tester.tap(find.text('Submit'));
    });
    expect(find.byType(HoldReasonDialog), findsOneWidget);
  });
}
