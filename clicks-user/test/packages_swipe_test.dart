// Choosing a package: one card in view at a time. The card in view is the
// package Continue takes to the review step.
import 'dart:io';

import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:clicks_user/features/membership/membership_plans_screen.dart';
import 'package:clicks_user/features/membership/membership_ui.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

/// A cubit that already holds the packages and never calls the server.
class _SeededCubit extends MembershipCubit {
  _SeededCubit(MembershipState seeded) {
    emit(seeded);
  }

  @override
  Future<void> load() async {}
}

MembershipPlan _plan(
  String id, {
  required String code,
  required String category,
  required String service,
  num price = 100,
  bool yearly = false,
}) {
  return MembershipPlan(
    id: id,
    code: code,
    nameEn: id,
    nameAr: id,
    category: category,
    discountPercent: 0,
    eligibleServiceTypes: const [],
    intervals: [
      MembershipPlanInterval(
        interval: 'month',
        durationMonths: 1,
        priceQar: price,
        included: [
          MembershipIncluded(
            serviceTypes: [service],
            quota: 1,
            bucket: 'b',
            per: 'week',
          ),
        ],
      ),
      if (yearly)
        MembershipPlanInterval(
          interval: 'year',
          durationMonths: 12,
          priceQar: price * 10,
          included: [
            MembershipIncluded(
              serviceTypes: [service],
              quota: 1,
              bucket: 'b',
              per: 'week',
            ),
          ],
        ),
    ],
  );
}

/// Three packages as the server lists them: the recommended one ("plus") is
/// second, and only the last is also sold by the year.
MembershipState _catalog() => MembershipState(
  enabled: true,
  categories: const [
    MembershipCategory(code: 'wash', nameEn: 'Car wash', nameAr: 'غسيل'),
    MembershipCategory(
      code: 'maintenance',
      nameEn: 'Maintenance',
      nameAr: 'صيانة',
    ),
  ],
  plans: [
    _plan(
      'lite',
      code: 'wash-lite',
      category: 'wash',
      service: 'Car Wash - Exterior',
    ),
    _plan('weekly', code: 'plus', category: 'wash', service: 'Car Wash - Full'),
    _plan(
      'care',
      code: 'care',
      category: 'maintenance',
      service: 'Oil Change',
      yearly: true,
    ),
  ],
);

/// Where Continue went, and with what.
final List<RouteSettings> _opened = [];

Future<MembershipCubit> _open(
  WidgetTester tester, {
  Size phone = const Size(390, 844),
}) async {
  tester.view.physicalSize = phone;
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
  _opened.clear();
  final cubit = _SeededCubit(_catalog());
  await tester.pumpWidget(
    ScreenUtilInit(
      designSize: const Size(375, 812),
      builder:
          (_, __) => BlocProvider<MembershipCubit>.value(
            value: cubit,
            child: MaterialApp(
              home: const MembershipPlansScreen(),
              onGenerateRoute: (settings) {
                _opened.add(settings);
                return MaterialPageRoute<void>(
                  builder: (_) => const SizedBox(),
                );
              },
            ),
          ),
    ),
  );
  await tester.pump();
  await tester.pump();
  return cubit;
}

/// Presses Continue and says which package and length it carried.
Future<Map<String, dynamic>> _continue(WidgetTester tester) async {
  await tester.tap(find.byType(ElevatedButton));
  await tester.pumpAndSettle();
  final settings = _opened.last;
  expect(settings.name, Routes.membershipReview);
  return Map<String, dynamic>.from(settings.arguments! as Map);
}

Future<void> _swipeToNext(WidgetTester tester) async {
  await tester.drag(find.byType(PageView), const Offset(-300, 0));
  await tester.pumpAndSettle();
}

/// Taps a chip, scrolling the chip row to it first: with keys for labels
/// the row is wider than the phone.
Future<void> _choose(WidgetTester tester, String label) async {
  await tester.ensureVisible(find.text(label));
  await tester.pump();
  await tester.tap(find.text(label));
  await tester.pumpAndSettle();
}

Finder _card(String id) => find.byKey(ValueKey<String>('package-$id'));

void main() {
  testWidgets('opens on the recommended package, and Continue takes it', (
    tester,
  ) async {
    await _open(tester);
    // The recommended package leads the row although the server lists it
    // second: its card starts at the screen's edge, the next one after it.
    expect(tester.getTopLeft(_card('weekly')).dx, lessThan(40));
    expect(
      tester.getTopLeft(_card('lite')).dx,
      greaterThan(tester.getTopLeft(_card('weekly')).dx),
    );
    expect((await _continue(tester))['planId'], 'weekly');
  });

  testWidgets('the edge of the next card shows beside the one in view', (
    tester,
  ) async {
    await _open(tester);
    final next = tester.getTopLeft(_card('lite')).dx;
    expect(next, greaterThan(300));
    expect(next, lessThan(390));
  });

  testWidgets('a swipe changes the package Continue takes', (tester) async {
    await _open(tester);
    await _swipeToNext(tester);
    expect((await _continue(tester))['planId'], 'lite');
  });

  testWidgets('the last card keeps a margin from the screen edge', (
    tester,
  ) async {
    await _open(tester);
    await _swipeToNext(tester);
    await _swipeToNext(tester);
    expect(tester.getTopRight(_card('care')).dx, lessThanOrEqualTo(390 - 15));
    expect((await _continue(tester))['planId'], 'care');
  });

  testWidgets('tapping the card at the edge brings it into view', (
    tester,
  ) async {
    await _open(tester);
    await tester.tapAt(tester.getTopLeft(_card('lite')) + const Offset(10, 40));
    await tester.pumpAndSettle();
    expect((await _continue(tester))['planId'], 'lite');
  });

  testWidgets('choosing a kind starts again at that kind\'s first package', (
    tester,
  ) async {
    await _open(tester);
    await _swipeToNext(tester);
    await _choose(tester, 'Maintenance');
    expect(_card('care'), findsOneWidget);
    expect(_card('weekly'), findsNothing);
    expect(_card('lite'), findsNothing);
    expect(tester.getTopLeft(_card('care')).dx, lessThan(40));
    // The only package of its kind: nothing to swipe to, so it fills the
    // width between the margins.
    expect(tester.getSize(_card('care')).width, greaterThan(350));
    expect((await _continue(tester))['planId'], 'care');

    // Back to every kind: the recommended package again.
    tester.state<NavigatorState>(find.byType(Navigator)).pop();
    await tester.pumpAndSettle();
    await _choose(tester, 'membership.filter_all');
    expect((await _continue(tester))['planId'], 'weekly');
  });

  testWidgets('a length shows only the packages sold for it', (tester) async {
    final cubit = await _open(tester);
    await _swipeToNext(tester);
    cubit.setInterval('year');
    await tester.pumpAndSettle();
    expect(_card('care'), findsOneWidget);
    expect(_card('weekly'), findsNothing);
    final sent = await _continue(tester);
    expect(sent['planId'], 'care');
    expect(sent['interval'], 'year');
  });

  testWidgets('a kind with nothing sold for the length says so', (
    tester,
  ) async {
    final cubit = await _open(tester);
    cubit.setInterval('year');
    await tester.pumpAndSettle();
    await _choose(tester, 'Car wash');
    expect(find.text('membership.unavailable'), findsOneWidget);
    final button = tester.widget<ElevatedButton>(find.byType(ElevatedButton));
    expect(button.onPressed, isNull);
  });

  testWidgets('a card cut short by a small phone shows there is more below', (
    tester,
  ) async {
    double cue() =>
        tester
            .widget<AnimatedOpacity>(
              find.byKey(const ValueKey<String>('package-more-weekly')),
            )
            .opacity;

    await _open(tester, phone: const Size(390, 540));
    await tester.pumpAndSettle();
    expect(cue(), 1);

    // Scrolled to its end, the card has nothing more to show.
    await tester.drag(_card('weekly'), const Offset(0, -400));
    await tester.pumpAndSettle();
    expect(cue(), 0);
  });

  testWidgets('a card that fits shows no such cue', (tester) async {
    await _open(tester);
    await tester.pumpAndSettle();
    final cue = tester.widget<AnimatedOpacity>(
      find.byKey(const ValueKey<String>('package-more-weekly')),
    );
    expect(cue.opacity, 0);
  });

  group('the photo on a package card', () {
    test('is the photo of the first service the package includes', () {
      final wash = _plan(
        'a',
        code: 'a',
        category: 'wash',
        service: 'Car Wash - Exterior',
      );
      final oil = _plan(
        'b',
        code: 'b',
        category: 'maintenance',
        service: 'Oil Change',
      );
      expect(
        packagePhoto(wash, wash.skuFor('month')),
        endsWith('service_wash_exterior.jpg'),
      );
      expect(
        packagePhoto(oil, oil.skuFor('month')),
        endsWith('service_oil.jpg'),
      );
    });

    test('falls back to one for its kind', () {
      final wash = _plan(
        'a',
        code: 'a',
        category: 'wash',
        service: 'Steam Wash',
      );
      final other = _plan(
        'b',
        code: 'b',
        category: 'general',
        service: 'Inspection',
      );
      expect(
        packagePhoto(wash, wash.skuFor('month')),
        endsWith('service_wash_full.jpg'),
      );
      expect(
        packagePhoto(other, other.skuFor('month')),
        endsWith('service_full_service.jpg'),
      );
      expect(packagePhoto(other, null), endsWith('service_full_service.jpg'));
    });

    test('every photo is really in the app', () {
      for (final photo in packagePhotos) {
        expect(File(photo).existsSync(), isTrue, reason: photo);
      }
    });
  });
}
