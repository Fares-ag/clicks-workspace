import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/job_price_field.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

/// The Active Job screen redraws on every GPS move and every refresh. Each
/// `pump(...)` of the same field below is one such redraw.
void main() {
  late List<double> saved;
  late List<(String, bool)> notices;
  late PriceDraftController draft;
  String? saveProblem;

  setUp(() {
    saved = [];
    notices = [];
    draft = PriceDraftController();
    saveProblem = null;
  });

  Widget field({double? price = 150, bool canEdit = true}) {
    return ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MaterialApp(
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.all(16),
            child: JobPriceField(
              savedPrice: price,
              canEdit: canEdit,
              draft: draft,
              onSave: (p) async {
                saved.add(p);
                return saveProblem;
              },
              onNotice: (message, {required isError}) =>
                  notices.add((message, isError)),
            ),
          ),
        ),
      ),
    );
  }

  String boxText(WidgetTester tester) =>
      tester.widget<EditableText>(find.byType(EditableText)).controller.text;

  testWidgets('what is being typed survives the screen redrawing', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '2');

    // GPS moved, the 45 s refresh landed, the connection dropped and returned.
    for (var i = 0; i < 5; i += 1) {
      await tester.pumpWidget(field());
    }
    expect(boxText(tester), '2');

    await tester.enterText(find.byType(TextField), '200');
    await tester.pumpWidget(field());
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(saved, [200]);
    expect(notices.last, ('Price updated to QAR 200', false));
    expect(boxText(tester), '200');
  });

  testWidgets('tapping the box selects the old price, so typing replaces it', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pumpAndSettle();

    final selection =
        tester.widget<EditableText>(find.byType(EditableText)).controller.selection;
    expect(selection.baseOffset, 0);
    expect(selection.extentOffset, 3);
  });

  testWidgets('saving the price the job already has sends nothing and says so', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '0150');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(saved, isEmpty);
    expect(notices.last, ('Price is already QAR 150', false));
    expect(boxText(tester), '150');
  });

  testWidgets('a price changed elsewhere shows when the box is not being edited', (tester) async {
    await tester.pumpWidget(field(price: 150));
    await tester.pumpWidget(field(price: 180));
    expect(boxText(tester), '180');
  });

  testWidgets('a price changed elsewhere does not overwrite what is being typed', (tester) async {
    await tester.pumpWidget(field(price: 150));
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '2');
    await tester.pumpWidget(field(price: 180));
    expect(boxText(tester), '2');
  });

  testWidgets('a typed price left unsaved is kept and flagged', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '250');
    FocusManager.instance.primaryFocus?.unfocus();
    await tester.pumpAndSettle();
    await tester.pumpWidget(field());

    expect(boxText(tester), '250');
    expect(find.text('Not saved yet. Tap Save.'), findsOneWidget);
    expect(saved, isEmpty);
  });

  testWidgets('Start Job / Collect Payment save a typed price first', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '250');

    late bool ok;
    await tester.runAsync(() async => ok = await draft.flush());
    await tester.pumpAndSettle();

    expect(ok, isTrue);
    expect(saved, [250]);
    expect(boxText(tester), '250');
  });

  testWidgets('nothing typed: the action goes ahead without a save', (tester) async {
    await tester.pumpWidget(field());
    late bool ok;
    await tester.runAsync(() async => ok = await draft.flush());
    expect(ok, isTrue);
    expect(saved, isEmpty);
    expect(notices, isEmpty);
  });

  testWidgets('a typed price that is not an amount stops the action', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '1.2.3');

    late bool ok;
    await tester.runAsync(() async => ok = await draft.flush());
    await tester.pumpAndSettle();

    expect(ok, isFalse);
    expect(saved, isEmpty);
    expect(notices.last.$2, isTrue);
  });

  testWidgets('a refused save keeps the typed price and gives the reason', (tester) async {
    saveProblem = 'The customer has an open card payment.';
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '300');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    await tester.pumpWidget(field());

    expect(saved, [300]);
    expect(notices.last, ('The customer has an open card payment.', true));
    expect(boxText(tester), '300');

    late bool ok;
    await tester.runAsync(() async => ok = await draft.flush());
    expect(ok, isFalse);
  });

  testWidgets('a price over the limit is refused before it is sent', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '150200');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();

    expect(saved, isEmpty);
    expect(notices.last, ('Price cannot be more than QAR 100000', true));
  });

  testWidgets('Arabic digits are accepted', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '٢٠٠');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(saved, [200]);
  });

  testWidgets('a comma cannot be typed', (tester) async {
    await tester.pumpWidget(field());
    await tester.tap(find.byType(TextField));
    await tester.pump();
    await tester.enterText(find.byType(TextField), '1,500');
    expect(boxText(tester), '1500');
  });

  testWidgets('after payment the price is shown, not editable', (tester) async {
    await tester.pumpWidget(field(price: 250, canEdit: false));
    expect(find.byType(TextField), findsNothing);
    expect(find.text('QAR 250'), findsOneWidget);
  });
}
