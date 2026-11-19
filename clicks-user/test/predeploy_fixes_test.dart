import 'package:clicks_user/core/components/app_button.dart';
import 'package:clicks_user/core/helper/phone_number.dart';
import 'package:clicks_user/core/helper/service_labels.dart';
import 'package:clicks_user/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_user/features/auth/register/ui/view/register_screen.dart';
import 'package:clicks_user/features/auth/register/ui/view/widgets/register_step_one_view.dart';
import 'package:clicks_user/features/home/job_price.dart';
import 'package:clicks_user/features/home/upcoming_booking_card.dart';
import 'package:clicks_user/features/my_cars/cubit/my_cars_cubit.dart';
import 'package:clicks_user/features/my_cars/models/car_response_model.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pinput/pinput.dart';

/// Defects found in the pre-deploy review of the customer app.
void main() {
  group('service names', () {
    test('a booking made with the English name finds its translation key', () {
      expect(serviceTypeKey('Battery Change'), 'services.battery_change');
      expect(serviceTypeKey('Car Wash - Full Polish'),
          'services.car_wash_full_polish');
      expect(serviceTypeKey('Car Wash - Full'), 'services.car_wash_full');
    });

    test('a type code keeps its key', () {
      expect(serviceTypeKey('oil_change'), 'services.oil_change');
    });
  });

  group('amount to pay', () {
    test('no price set yet is "no amount", not QAR 0.00', () {
      expect(jobPayableTotal({'price': null, 'pricing': {'total': 0}}), isNull);
      expect(jobPayableTotal({'pricing': {'total': 0}}), isNull);
    });

    test('a priced job covered down to zero is still zero', () {
      expect(jobPayableTotal({'price': 150, 'pricing': {'total': 0}}), 0);
    });

    test('the server total wins over the base price', () {
      expect(
        jobPayableTotal({'price': 100, 'pricing': {'total': 120.5}}),
        120.5,
      );
      expect(jobPayableTotal({'price': 80}), 80);
    });
  });

  group('car selection', () {
    test('choosing a second car is a new state, so the list redraws', () {
      expect(
        const SuccessSelectCarState('a'),
        isNot(const SuccessSelectCarState('b')),
      );
    });

    test('the cubit emits once per car chosen', () async {
      final cubit = MyCarsCubit();
      final states = <MyCarsState>[];
      final sub = cubit.stream.listen(states.add);
      cubit.selectCar(CarResponseModel.fromJson({'_id': 'a'}));
      cubit.selectCar(CarResponseModel.fromJson({'_id': 'b'}));
      await Future<void>.delayed(Duration.zero);
      await sub.cancel();
      await cubit.close();
      expect(states, hasLength(2));
      expect(cubit.selectedCar?.sId, 'b');
    });
  });

  group('upcoming bookings on Home', () {
    test('every booking gets a card, not only the nearest', () {
      final session = {
        'upcoming_booking': {'_id': 'a'},
        'upcoming_bookings': [
          {'_id': 'a'},
          {'_id': 'b'},
        ],
      };
      expect(
        UpcomingBookingCard.bookingsOf(session).map((b) => b['_id']),
        ['a', 'b'],
      );
    });

    test('an older server that sends only the first still shows it', () {
      expect(
        UpcomingBookingCard.bookingsOf({
          'upcoming_booking': {'_id': 'a'},
        }).single['_id'],
        'a',
      );
      expect(UpcomingBookingCard.bookingsOf({}), isEmpty);
    });
  });

  group('phone Back button in sign-up', () {
    testWidgets('goes one step back and keeps the screen', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.0;
      addTearDown(tester.view.reset);

      final cubit = RegisterCubit()..changeStep(3);
      addTearDown(cubit.close);

      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => BlocProvider.value(
            value: cubit,
            child: MaterialApp(
              home: Builder(
                builder: (context) => Scaffold(
                  body: TextButton(
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => const RegisterScreen(),
                      ),
                    ),
                    child: const Text('open'),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.byType(RegisterScreen), findsOneWidget);

      // The system Back button.
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();

      expect(find.byType(RegisterScreen), findsOneWidget,
          reason: 'Back used to close sign-up and drop what was entered');
      expect(cubit.step, 2);
    });
  });

  group('countries from a list of dial codes', () {
    test('known codes get their name and flag', () {
      final uae = PhoneCountry.fromDialCode('+971')!;
      expect(uae.iso, 'AE');
      expect(uae.flag, isNotEmpty);
      expect(PhoneCountry.fromDialCode('974'), PhoneCountry.qatar);
    });

    test('an unknown code is offered as the code itself', () {
      final other = PhoneCountry.fromDialCode('+20')!;
      expect(other.dialCode, '+20');
      expect(other.name, '+20');
      expect(other.flag, isEmpty);
    });

    test('anything that is not a dial code is dropped', () {
      expect(PhoneCountry.fromDialCode('abc'), isNull);
      expect(PhoneCountry.fromDialCode(''), isNull);
    });
  });

  group('sign-up code step', () {
    testWidgets('the code boxes appear once the code has been sent', (tester) async {
      tester.view.physicalSize = const Size(1080, 2400);
      tester.view.devicePixelRatio = 2.0;
      addTearDown(tester.view.reset);

      final cubit = RegisterCubit();
      addTearDown(cubit.close);

      // The screen creates this view as a const, exactly like this.
      await tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => BlocProvider.value(
            value: cubit,
            child: const MaterialApp(
              home: Scaffold(
                body: SingleChildScrollView(child: RegisterStepOneView()),
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.byType(Pinput), findsNothing);

      // What a successful "send code" does.
      cubit.changeOTPview();
      // One pump delivers the cubit's state, the next builds the frame.
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(
        find.byType(Pinput),
        findsOneWidget,
        reason: 'the step view was a const that never rebuilt, so the phone '
            'field stayed on screen and nobody could type the code',
      );
      // Let the resend countdown's timer be disposed with the view.
      await tester.pumpWidget(const SizedBox());
    });
  });

  group('AppButton', () {
    Future<void> pumpButton(
      WidgetTester tester, {
      required bool loading,
      required VoidCallback onPressed,
    }) {
      return tester.pumpWidget(
        ScreenUtilInit(
          designSize: const Size(375, 812),
          builder: (_, __) => MaterialApp(
            home: Scaffold(
              body: AppButton(
                label: 'Send',
                isLoading: loading,
                onPressed: onPressed,
              ),
            ),
          ),
        ),
      );
    }

    testWidgets('ignores taps while loading', (tester) async {
      var taps = 0;
      await pumpButton(tester, loading: true, onPressed: () => taps++);
      await tester.tap(find.text('Send'), warnIfMissed: false);
      await tester.pump(const Duration(milliseconds: 50));
      expect(taps, 0);
    });

    testWidgets('takes taps when not loading', (tester) async {
      var taps = 0;
      await pumpButton(tester, loading: false, onPressed: () => taps++);
      await tester.tap(find.text('Send'));
      await tester.pump(const Duration(milliseconds: 50));
      expect(taps, 1);
    });
  });
}
