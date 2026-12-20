import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/config/tech_market.dart';
import 'package:clicks_technician/core/helper/phone_input.dart';
import 'package:clicks_technician/features/auth/forget_password/ui/cubit/forget_password_cubit.dart';
import 'package:clicks_technician/features/auth/login/ui/cubit/login_cubit.dart';
import 'package:clicks_technician/features/auth/register/ui/cubit/register_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/add_job_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/fake_api.dart';

/// Egyptian technicians sign in, sign up and reset their password with an
/// Egyptian mobile, and an Egyptian technician adds jobs for Egyptian
/// customers. Qatar numbers keep working exactly as before.
void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('the number as the server stores it', () {
    const shapes = {
      // Egypt: a mobile is 10 digits after +20, written at home with a 0.
      '01012345678': '+201012345678',
      '1012345678': '+201012345678',
      '201012345678': '+201012345678',
      '00201012345678': '+201012345678',
      '+20 101 234 5678': '+201012345678',
      '+201012345678': '+201012345678',
      '+20 (0) 101 234 5678': '+201012345678',
      '٠١٠١٢٣٤٥٦٧٨': '+201012345678',
      '۰۱۰۱۲۳۴۵۶۷۸': '+201012345678',
      '011-1234-5678': '+201112345678',
      '01212345678': '+201212345678',
      '01512345678': '+201512345678',
      // Qatar, as it has always been.
      '55123456': '+97455123456',
      '+974 5512 3456': '+97455123456',
      '0097455123456': '+97455123456',
      '974-5512-3456': '+97455123456',
      '٥٥١٢٣٤٥٦': '+97455123456',
      '33123456': '+97433123456',
      // Nothing typed: nothing sent.
      '': '',
    };
    shapes.forEach((typed, sent) {
      test('"$typed"', () => expect(PhoneInput.e164(typed), sent));
    });

    test('anything else is sent as its digits, for the server to refuse', () {
      expect(PhoneInput.e164('0101234'), '+0101234');
      expect(PhoneInput.e164('0'), '+0');
      expect(PhoneInput.e164('+966 51 234 5678'), '+966512345678');
    });
  });

  group('a valid mobile number', () {
    for (final typed in [
      '01012345678',
      '1012345678',
      '01112345678',
      '01212345678',
      '01512345678',
      '201012345678',
      '00201012345678',
      '+20 101 234 5678',
      '٠١٠١٢٣٤٥٦٧٨',
      '55123456',
      '33123456',
      '66123456',
      '77123456',
      // Sign-up has always taken a number starting with 4 too.
      '44123456',
      '+974 5512 3456',
      '0097455123456',
      '٥٥١٢٣٤٥٦',
    ]) {
      test('"$typed" is one', () => expect(PhoneInput.isValidMobile(typed), isTrue));
    }

    for (final typed in [
      '',
      '0',
      '00',
      '20',
      '0101234',
      '010123456',
      '0101234567',
      '010123456789',
      '01312345678',
      '01412345678',
      '1312345678',
      '+20 2 1234 5678',
      '0020',
      '5512345',
      '551234567',
      '25123456',
      '85123456',
      '95123456',
      '05512345',
      '+966 51 234 5678',
      'abc',
    ]) {
      test('"$typed" is not', () => expect(PhoneInput.isValidMobile(typed), isFalse));
    }
  });

  group('each country on its own', () {
    test('an Egyptian mobile: the 10 digits after +20', () {
      expect(PhoneInput.egyptMobile('01012345678'), '1012345678');
      expect(PhoneInput.egyptMobile('+20 101 234 5678'), '1012345678');
      expect(PhoneInput.egyptMobile('55123456'), isNull);
      expect(PhoneInput.egyptMobile('0101234'), isNull);
    });

    test('a Qatar number: the 8 local digits', () {
      expect(PhoneInput.qatarLocal('+974 5512 3456'), '55123456');
      expect(PhoneInput.qatarLocal('01012345678'), isNull);
      expect(PhoneInput.qatarLocal('85123456'), isNull);
    });

    test('a stored number as it is written in its country', () {
      expect(PhoneInput.localDigits('+201012345678'), '01012345678');
      expect(PhoneInput.localDigits('+97455123456'), '55123456');
      expect(PhoneInput.localDigits('55123456'), '55123456');
    });
  });

  group('the phone box', () {
    Widget phoneBox(TextEditingController ctrl, {int? maxChar}) {
      return ScreenUtilInit(
        designSize: const Size(375, 812),
        builder: (_, __) => MaterialApp(
          home: Scaffold(
            body: AppTextFormField(
              controller: ctrl,
              hintText: 'Mobile number',
              type: AppTextFieldType.phone,
              isDefaultValidation: false,
              maxChar: maxChar,
            ),
          ),
        ),
      );
    }

    testWidgets('keeps the 0 of an Egyptian mobile typed digit by digit', (tester) async {
      final ctrl = TextEditingController();
      // 12 is the limit the sign-up and reset screens pass.
      await tester.pumpWidget(phoneBox(ctrl, maxChar: 12));
      for (final key in '01012345678'.split('')) {
        await tester.enterText(find.byType(TextFormField), '${ctrl.text}$key');
      }
      expect(ctrl.text, '01012345678');
      expect(PhoneInput.e164(ctrl.text), '+201012345678');
    });

    testWidgets('a pasted Egyptian number becomes the number written at home', (tester) async {
      final ctrl = TextEditingController();
      await tester.pumpWidget(phoneBox(ctrl, maxChar: 12));
      for (final pasted in [
        '+20 101 234 5678',
        '00201012345678',
        '201012345678',
        '٠١٠١٢٣٤٥٦٧٨',
        '1012345678',
      ]) {
        await tester.enterText(find.byType(TextFormField), pasted);
        expect(PhoneInput.e164(ctrl.text), '+201012345678', reason: pasted);
      }
      await tester.enterText(find.byType(TextFormField), '00201012345678');
      expect(ctrl.text, '01012345678');
    });

    testWidgets('+20 or 0020 typed digit by digit fits in the box', (tester) async {
      final ctrl = TextEditingController();
      await tester.pumpWidget(phoneBox(ctrl, maxChar: 12));
      for (final typed in ['+201012345678', '00201012345678']) {
        ctrl.clear();
        for (final key in typed.split('')) {
          await tester.enterText(find.byType(TextFormField), '${ctrl.text}$key');
        }
        expect(ctrl.text, '01012345678', reason: typed);
      }
    });

    testWidgets('a pasted Qatar number is still its 8 local digits', (tester) async {
      final ctrl = TextEditingController();
      await tester.pumpWidget(phoneBox(ctrl, maxChar: 12));
      await tester.enterText(find.byType(TextFormField), '+974 5512 3456');
      expect(ctrl.text, '55123456');
    });
  });

  test('sign-in sends an Egyptian number as +20 and 10 digits', () {
    for (final typed in [
      '01012345678',
      '1012345678',
      '201012345678',
      '00201012345678',
      '+20 101 234 5678',
      '٠١٠١٢٣٤٥٦٧٨',
    ]) {
      expect(
        LoginCubit.loginPayload(typed, 'secret'),
        {'phone': '+201012345678', 'password': 'secret'},
        reason: typed,
      );
    }
    expect(
      LoginCubit.loginPayload('+974 5512 3456', 'secret'),
      {'phone': '+97455123456', 'password': 'secret'},
    );
  });

  group('sign-up and password reset take an Egyptian mobile', () {
    late FakeApi api;

    setUp(() async {
      // Before sign-in the app does not know the country: Qatar's values.
      TechMarket.reset();
      api = FakeApi((_) => json(200, {'message': 'OTP sent'}));
      await startFakeApi(api);
    });

    test('sign-up', () async {
      final cubit = RegisterCubit();
      addTearDown(cubit.close);

      cubit.phoneController.text = '0101234';
      cubit.validateStepOne();
      expect(cubit.stepOneValid, isFalse);
      expect(await cubit.sendOtp(), isFalse);
      expect(api.to(EndPoints.sendOtp), isEmpty);

      cubit.phoneController.text = '01012345678';
      cubit.validateStepOne();
      expect(cubit.stepOneValid, isTrue);
      expect(await cubit.sendOtp(), isTrue);
      expect(api.to(EndPoints.sendOtp).single.data, {'phone': '+201012345678'});
    });

    test('password reset', () async {
      final cubit = ForgetPasswordCubit();
      addTearDown(cubit.close);

      cubit.phoneController.text = '1012345678';
      cubit.validateStepOne();
      expect(cubit.stepOneValid, isTrue);
      expect(await cubit.sendResetOtp(), isTrue);
      expect(api.to(EndPoints.forgotPassword).single.data, {'phone': '+201012345678'});
    });

    test('a Qatar number still works on both', () async {
      final register = RegisterCubit();
      final reset = ForgetPasswordCubit();
      addTearDown(register.close);
      addTearDown(reset.close);

      register.phoneController.text = '55123456';
      reset.phoneController.text = '+974 5512 3456';
      expect(await register.sendOtp(), isTrue);
      expect(await reset.sendResetOtp(), isTrue);
      expect(api.to(EndPoints.sendOtp).single.data, {'phone': '+97455123456'});
      expect(api.to(EndPoints.forgotPassword).single.data, {'phone': '+97455123456'});
    });
  });

  group("Add job: the customer's number in the technician's country", () {
    tearDown(TechMarket.reset);

    test('Qatar: 8 digits and +974, as before', () {
      TechMarket.reset();
      expect(AddJobScreen.customerPhone('55123456'), (local: '55123456', countryCode: '+974'));
      expect(AddJobScreen.customerPhone('٥٥١٢ ٣٤٥٦'), (local: '55123456', countryCode: '+974'));
      expect(AddJobScreen.customerPhone('01012345678'), isNull);
      expect(AddJobScreen.customerPhone('5512345'), isNull);
      // Typed with Qatar's code in front, as on the owner's phone on 19 Dec
      // 2026 ("Fill required fields (phone = 8 digits)").
      const qatar = (local: '55660364', countryCode: '+974');
      expect(AddJobScreen.customerPhone('97455660364'), qatar);
      expect(AddJobScreen.customerPhone('+974 5566 0364'), qatar);
      expect(AddJobScreen.customerPhone('0097455660364'), qatar);
      expect(AddJobScreen.customerPhone('974-5566-0364'), qatar);
      expect(AddJobScreen.customerPhone('٩٧٤٥٥٦٦٠٣٦٤'), qatar);
      // Neither 8 local digits nor 974 and 8: still refused.
      expect(AddJobScreen.customerPhone('9745566036'), isNull);
      expect(AddJobScreen.customerPhone('974556603641'), isNull);
    });

    test('Egypt: the 10 digits after +20, with or without the 0', () {
      TechMarket.code = 'EG';
      const sent = (local: '1012345678', countryCode: '+20');
      expect(AddJobScreen.customerPhone('01012345678'), sent);
      expect(AddJobScreen.customerPhone('1012345678'), sent);
      expect(AddJobScreen.customerPhone('+20 101 234 5678'), sent);
      expect(AddJobScreen.customerPhone('٠١٠١٢٣٤٥٦٧٨'), sent);
      expect(AddJobScreen.customerPhone('55123456'), isNull);
      expect(AddJobScreen.customerPhone('0101234'), isNull);
    });
  });
}
