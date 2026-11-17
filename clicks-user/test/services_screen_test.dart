// The Services tab: every service the server accepts is offered, the chips
// narrow the list, and each photo it shows is really in the app.
import 'dart:io';

import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/services/services_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

/// Without the translation files loaded, a text shows its key.
const _allServices = [
  'Battery Change',
  'Oil Change',
  'Tyre Change',
  'Full Service',
  'Car Wash - Interior',
  'Car Wash - Exterior',
  'Car Wash - Full',
  'Car Wash - Full Polish',
  'Car Tinting',
  'Breakdown Vehicle',
];

Finder _card(String serviceType) =>
    find.byKey(ValueKey<String>('service-$serviceType'));

/// Taps a chip, scrolling the chip row to it first: with keys for labels
/// the row is wider than the phone.
Future<void> _choose(WidgetTester tester, String label) async {
  await tester.ensureVisible(find.text(label));
  await tester.pump();
  await tester.tap(find.text(label));
  await tester.pump();
}

Future<void> _open(WidgetTester tester) async {
  tester.view.physicalSize = const Size(390, 844);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(
    ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => BlocProvider(
        create: (_) => MembershipCubit(),
        child: const MaterialApp(home: ServicesScreen()),
      ),
    ),
  );
  await tester.pump();
}

void main() {
  testWidgets('offers all ten services', (tester) async {
    await _open(tester);
    for (final type in _allServices) {
      expect(_card(type), findsOneWidget, reason: type);
    }
  });

  testWidgets('a chip narrows the list to its group, and All brings it back',
      (tester) async {
    await _open(tester);

    await _choose(tester, 'services.group_wash');
    for (final type in _allServices) {
      expect(
        _card(type),
        type.startsWith('Car Wash') ? findsOneWidget : findsNothing,
        reason: type,
      );
    }

    await _choose(tester, 'services.filter_other');
    expect(_card('Car Tinting'), findsOneWidget);
    expect(_card('Breakdown Vehicle'), findsOneWidget);
    expect(_card('Battery Change'), findsNothing);

    await _choose(tester, 'services.filter_all');
    for (final type in _allServices) {
      expect(_card(type), findsOneWidget, reason: type);
    }
  });

  test('every service photo the screen names is in the app', () {
    final source =
        File('lib/features/services/services_screen.dart').readAsStringSync();
    final photos = RegExp(r"'(assets/images/service_[a-z_]+\.jpg)'")
        .allMatches(source)
        .map((m) => m.group(1)!)
        .toList();
    expect(photos, hasLength(10));
    for (final photo in photos) {
      expect(File(photo).existsSync(), isTrue, reason: photo);
    }
  });
}
