// Packages bought by card renew by themselves since the server deployed on
// 25 Nov 2026: SkipCash charges the card again each period until the customer
// cancels. The app must say so before the customer pays, show "Renews" on a
// package that will be charged again, and say what cancelling stops.
import 'dart:convert';
import 'dart:io';

import 'package:clicks_user/features/membership/membership_api.dart';
import 'package:clicks_user/features/membership/membership_cubit.dart';
import 'package:clicks_user/features/membership/membership_hub_screen.dart';
import 'package:clicks_user/features/membership/membership_models.dart';
import 'package:clicks_user/features/membership/membership_plans_screen.dart';
import 'package:clicks_user/features/membership/membership_review_screen.dart';
import 'package:clicks_user/features/membership/membership_ui.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/my_cars/models/car_response_model.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';

const _planId = 'aaaaaaaaaaaaaaaaaaaaaaa1';

/// A cubit that already holds the packages and never calls the server.
class _SeededCubit extends MembershipCubit {
  _SeededCubit(MembershipState seeded) {
    emit(seeded);
  }

  @override
  Future<void> load() async {}
}

MembershipPlan _plan({int months = 1}) => MembershipPlan(
      id: _planId,
      code: 'plus',
      nameEn: 'Weekly Wash',
      nameAr: 'غسيل أسبوعي',
      category: 'wash',
      discountPercent: 0,
      eligibleServiceTypes: const [],
      intervals: [
        MembershipPlanInterval(
          interval: 'month',
          durationMonths: months,
          priceQar: 249,
          included: const [],
        ),
      ],
    );

CustomerMembership _held({
  bool autoRenew = false,
  bool cancelled = false,
}) =>
    CustomerMembership(
      id: 'sub1',
      status: 'active',
      interval: 'month',
      planCode: 'plus',
      planName: 'Weekly Wash',
      priceQar: 249,
      discountPercent: 0,
      included: const [],
      eligibleServiceTypes: const [],
      usage: const [],
      endDate: '2026-12-18T09:00:00.000Z',
      autoRenew: autoRenew,
      cancelAtPeriodEnd: cancelled,
    );

MembershipState _state({
  required bool autoRenew,
  List<CustomerMembership> mine = const [],
}) =>
    MembershipState(
      enabled: true,
      skipcashEnabled: true,
      autoRenew: autoRenew,
      plans: [_plan()],
      mine: mine,
    );

Future<void> _open(
  WidgetTester tester,
  Widget screen,
  MembershipState state,
) async {
  // Tall: without the translation files the labels are their long keys,
  // which wrap into many lines and push the rest of a screen far down.
  tester.view.physicalSize = const Size(390, 4000);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.reset);
  // Without the translation files the labels are their long keys, which
  // do not fit: that is the test's doing, not the screen's.
  final previous = FlutterError.onError;
  FlutterError.onError = (details) {
    if (details.exceptionAsString().contains('overflowed')) return;
    previous?.call(details);
  };
  addTearDown(() => FlutterError.onError = previous);
  final cars = MyCarsCubit()
    ..cars = [
      CarResponseModel.fromJson({
        '_id': 'car1',
        'vehicle_make': {'_id': 'm1', 'makeName': 'Audi'},
        'vehicle_model': {'_id': 'mo1', 'modelName': 'A6'},
        'plate_number': '129874',
      }),
    ];
  await tester.pumpWidget(
    ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MultiBlocProvider(
        providers: [
          BlocProvider<MembershipCubit>.value(value: _SeededCubit(state)),
          BlocProvider<MyCarsCubit>.value(value: cars),
        ],
        child: MaterialApp(
          home: screen,
          onGenerateRoute: (_) =>
              MaterialPageRoute<void>(builder: (_) => const SizedBox()),
        ),
      ),
    ),
  );
  await tester.pump();
  await tester.pump();
}

const _review = MembershipReviewScreen(
  args: MembershipReviewArgs(planId: _planId, interval: 'month'),
);

String _periodLine(WidgetTester tester) => tester
    .widget<Text>(find.byKey(const Key('membership-period-line')))
    .data!;

void main() {
  setUpAll(() => initializeDateFormatting());

  group('what a new purchase will do (the server\'s switches)', () {
    test('the server says packages renew, or says they do not', () {
      final on = LaunchFlags.fromJson({
        'customerMembership': true,
        'skipcash': false,
        'membershipCard': true,
        'membershipAutoRenew': true,
      });
      expect(on.membershipAutoRenew, isTrue);

      final off = LaunchFlags.fromJson({
        'customerMembership': true,
        'membershipCard': true,
        'membershipAutoRenew': false,
      });
      expect(off.membershipCard, isTrue);
      expect(off.membershipAutoRenew, isFalse);
    });

    test(
        'a server that renews but does not say so yet: card packages are '
        'taken to renew', () {
      // What production answered on 25 Nov 2026.
      final flags = LaunchFlags.fromJson({
        'customerMembership': true,
        'skipcash': true,
        'membershipCard': true,
      });
      expect(flags.membershipAutoRenew, isTrue);
    });

    test('no card payment for packages: nothing renews', () {
      final flags = LaunchFlags.fromJson({
        'customerMembership': true,
        'skipcash': false,
        'membershipCard': false,
      });
      expect(flags.membershipAutoRenew, isFalse);
      expect(LaunchFlags.off.membershipAutoRenew, isFalse);
    });
  });

  group('what this package will do', () {
    Map<String, dynamic> sub(Map<String, dynamic> extra) => {
          '_id': 's1',
          'status': 'active',
          'interval': 'month',
          'priceQar': 249,
          'endDate': '2026-12-18T09:00:00.000Z',
          ...extra,
        };

    test('the server says it in so many words', () {
      expect(
        CustomerMembership.fromJson(sub({'auto_renew': true})).autoRenew,
        isTrue,
      );
      // Its word wins over a card plan that is still on record.
      expect(
        CustomerMembership.fromJson(sub({
          'auto_renew': false,
          'skipcash': {'recurring_subscription_id': 'rec-1'},
        })).autoRenew,
        isFalse,
      );
    });

    test(
        'a server that does not say it: a card plan nobody stopped means it '
        'renews', () {
      expect(
        CustomerMembership.fromJson(sub({
          'skipcash': {
            'recurring_subscription_id': 'rec-1',
            'recurring_cancelled_at': null,
          },
        })).autoRenew,
        isTrue,
      );
    });

    test('no card plan behind it (given by staff, bought before renewal)', () {
      expect(CustomerMembership.fromJson(sub({})).autoRenew, isFalse);
      expect(
        CustomerMembership.fromJson(sub({
          'skipcash': {'recurring_subscription_id': ''},
        })).autoRenew,
        isFalse,
      );
    });

    test('cancelled, stopped at the card provider, or no longer active', () {
      const plan = {'recurring_subscription_id': 'rec-1'};
      expect(
        CustomerMembership.fromJson(sub({
          'cancel_at_period_end': true,
          'auto_renew': true,
          'skipcash': plan,
        })).autoRenew,
        isFalse,
      );
      expect(
        CustomerMembership.fromJson(sub({
          'skipcash': {
            ...plan,
            'recurring_cancelled_at': '2026-11-25T10:00:00.000Z',
          },
        })).autoRenew,
        isFalse,
      );
      expect(
        CustomerMembership.fromJson(sub({
          'status': 'expired',
          'skipcash': plan,
        })).autoRenew,
        isFalse,
      );
    });
  });

  group('the wording follows the package\'s length', () {
    test('how often it renews', () {
      expect(renewsEveryLabel('month'), 'membership.renews_every_month');
      expect(renewsEveryLabel('year'), 'membership.renews_every_year');
      expect(
        renewsEveryLabel('month', months: 2),
        'membership.renews_every_months_two',
      );
      expect(
        renewsEveryLabel('month', months: 3),
        'membership.renews_every_months_few',
      );
      expect(
        renewsEveryLabel('month', months: 11),
        'membership.renews_every_months_many',
      );
    });

    test('what is charged', () {
      expect(
        autoRenewChargeLine(249, 'month'),
        'membership.auto_renew_body_month',
      );
      expect(
        autoRenewChargeLine(900, 'year'),
        'membership.auto_renew_body_year',
      );
      expect(
        autoRenewChargeLine(600, 'month', months: 3),
        'membership.auto_renew_body_months_few',
      );
    });

    test('both languages have every text, with its amount and length', () {
      for (final code in ['en', 'ar']) {
        final all = jsonDecode(
          File('assets/translations/$code.json').readAsStringSync(),
        ) as Map<String, dynamic>;
        final m = Map<String, dynamic>.from(all['membership'] as Map);
        for (final key in [
          'renews_auto_on',
          'ends_no_renew',
          'auto_renew_title',
          'auto_renew_short',
          'auto_renew_cancel_how',
          'review_renews_auto_label',
          'renews_every_month',
          'renews_every_year',
          'cancel_body_auto',
          'cancel_scheduled_auto',
        ]) {
          expect(m[key], isNotEmpty, reason: '$code $key');
        }
        for (final key in ['renews_auto_on', 'ends_no_renew', 'cancel_body_auto', 'cancel_scheduled_auto']) {
          expect(m[key], contains('{date}'), reason: '$code $key');
        }
        for (final key in ['auto_renew_body_month', 'auto_renew_body_year']) {
          expect(m[key], contains('{price}'), reason: '$code $key');
        }
        for (final count in ['two', 'few', 'many']) {
          expect(m['auto_renew_body_months_$count'], contains('{price}'), reason: '$code $count');
          expect(m['renews_every_months_$count'], isNotEmpty, reason: '$code $count');
        }
        // "Two" is its own word in Arabic; every other count names the number.
        for (final count in code == 'ar' ? ['few', 'many'] : ['two', 'few', 'many']) {
          expect(m['auto_renew_body_months_$count'], contains('{months}'), reason: '$code $count');
          expect(m['renews_every_months_$count'], contains('{months}'), reason: '$code $count');
        }
        // A package that only runs to its last day is not said to renew.
        expect(m['renews'], isNot(contains(code == 'ar' ? 'تتجدد' : 'Renews')), reason: code);
      }
    });
  });

  group('before paying', () {
    testWidgets('a package that renews: the charge, how often, how to stop it',
        (tester) async {
      await _open(tester, _review, _state(autoRenew: true));
      expect(find.byKey(const Key('membership-auto-renew-notice')), findsOneWidget);
      expect(find.text('membership.auto_renew_title'), findsOneWidget);
      expect(find.text('membership.auto_renew_body_month'), findsOneWidget);
      expect(find.text('membership.auto_renew_cancel_how'), findsOneWidget);
      // "Renews: Every month", not "Valid for: 1 month".
      expect(find.text('membership.review_renews_auto_label'), findsOneWidget);
      expect(find.text('membership.renews_every_month'), findsOneWidget);
      expect(find.text('membership.review_renews_label'), findsNothing);
    });

    testWidgets('a package that does not renew: valid for its length, no notice',
        (tester) async {
      await _open(tester, _review, _state(autoRenew: false));
      expect(find.byKey(const Key('membership-auto-renew-notice')), findsNothing);
      expect(find.text('membership.review_renews_label'), findsOneWidget);
      expect(find.text('membership.review_renews_month'), findsOneWidget);
      expect(find.text('membership.review_renews_auto_label'), findsNothing);
    });

    testWidgets('choosing a package: renewal is said under the price',
        (tester) async {
      const line = ValueKey<String>('package-renews-$_planId');
      await _open(tester, const MembershipPlansScreen(), _state(autoRenew: true));
      expect(find.byKey(line), findsOneWidget);

      await _open(tester, const MembershipPlansScreen(), _state(autoRenew: false));
      expect(find.byKey(line), findsNothing);
    });
  });

  group('a package the customer holds', () {
    testWidgets('renews, is valid until, or is set to end', (tester) async {
      await _open(
        tester,
        const MembershipHubScreen(),
        _state(autoRenew: true, mine: [_held(autoRenew: true)]),
      );
      expect(_periodLine(tester), 'membership.renews_auto_on');

      await _open(
        tester,
        const MembershipHubScreen(),
        _state(autoRenew: true, mine: [_held()]),
      );
      expect(_periodLine(tester), 'membership.renews');

      await _open(
        tester,
        const MembershipHubScreen(),
        _state(autoRenew: true, mine: [_held(cancelled: true)]),
      );
      expect(_periodLine(tester), 'membership.ends_no_renew');
      // Already set to end: nothing left to cancel.
      expect(find.text('membership.cancel'), findsNothing);
    });

    testWidgets('cancelling one that renews says renewal stops',
        (tester) async {
      await _open(
        tester,
        const MembershipHubScreen(),
        _state(autoRenew: true, mine: [_held(autoRenew: true)]),
      );
      await tester.tap(find.text('membership.cancel'));
      await tester.pumpAndSettle();
      expect(find.text('membership.cancel_body_auto'), findsOneWidget);
      expect(find.text('membership.cancel_body'), findsNothing);
    });

    testWidgets('cancelling one that does not renew keeps the plain wording',
        (tester) async {
      await _open(
        tester,
        const MembershipHubScreen(),
        _state(autoRenew: true, mine: [_held()]),
      );
      await tester.tap(find.text('membership.cancel'));
      await tester.pumpAndSettle();
      expect(find.text('membership.cancel_body'), findsOneWidget);
      expect(find.text('membership.cancel_body_auto'), findsNothing);
    });
  });
}
