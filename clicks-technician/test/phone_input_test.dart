import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/helper/phone_input.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:pinput/pinput.dart';

/// Phone numbers and one-time codes as technicians really type and paste
/// them. The phone box used to cut a pasted "+974 5512 3456" down to "+974".
void main() {
  group('a Qatar number in any common shape becomes its 8 local digits', () {
    const shapes = {
      '55123456': '55123456',
      '+974 5512 3456': '55123456',
      '+97455123456': '55123456',
      '0097455123456': '55123456',
      '00974 5512-3456': '55123456',
      '974-5512-3456': '55123456',
      '5512 3456': '55123456',
      '5512-3456': '55123456',
      '٥٥١٢٣٤٥٦': '55123456',
      '+٩٧٤ ٥٥١٢ ٣٤٥٦': '55123456',
      '۵۵۱۲۳۴۵۶': '55123456',
      '': '',
    };
    shapes.forEach((typed, local) {
      test('"$typed"', () => expect(PhoneInput.localDigits(typed), local));
    });

    test('a number that is not one of those shapes is not cut to fit', () {
      expect(PhoneInput.localDigits('551234567'), '551234567');
      expect(PhoneInput.localDigits('+966 51 234 5678'), '966512345678');
    });
  });

  test('the number is sent the way the server stores it', () {
    expect(PhoneInput.e164('55123456'), '+97455123456');
    expect(PhoneInput.e164('+974 5512 3456'), '+97455123456');
    expect(PhoneInput.e164('٥٥١٢٣٤٥٦'), '+97455123456');
    expect(PhoneInput.e164('+966 51 234 5678'), '+966512345678');
    expect(PhoneInput.e164(''), '');
  });

  test('a code typed in Arabic digits is read as Western digits', () {
    expect(PhoneInput.digitsOnly('١٢٣٤٥٦'), '123456');
    expect(PhoneInput.digitsOnly('۱۲۳۴۵۶'), '123456');
    expect(PhoneInput.digitsOnly('123 456'), '123456');
  });

  Widget phoneBox(TextEditingController ctrl, {int? maxChar}) {
    return ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MaterialApp(
        home: Scaffold(
          body: AppTextFormField(
            controller: ctrl,
            hintText: '+ 974',
            type: AppTextFieldType.phone,
            isDefaultValidation: false,
            maxChar: maxChar,
          ),
        ),
      ),
    );
  }

  testWidgets('a pasted number with its country code is not cut to "+974"', (tester) async {
    final ctrl = TextEditingController();
    // 12 is the limit the sign-up and reset screens pass.
    await tester.pumpWidget(phoneBox(ctrl, maxChar: 12));

    for (final pasted in ['+974 5512 3456', '0097455123456', '974 5512 3456', '٥٥١٢ ٣٤٥٦']) {
      await tester.enterText(find.byType(TextFormField), pasted);
      expect(ctrl.text, '55123456', reason: pasted);
    }
  });

  testWidgets('typing the country code digit by digit ends as the local number', (tester) async {
    final ctrl = TextEditingController();
    await tester.pumpWidget(phoneBox(ctrl));

    var typed = '';
    for (final key in '+97455123456'.split('')) {
      typed = '${ctrl.text}$key';
      await tester.enterText(find.byType(TextFormField), typed);
    }
    expect(ctrl.text, '55123456');
  });

  testWidgets('the code boxes turn Arabic digits into Western ones', (tester) async {
    final ctrl = TextEditingController();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Pinput(
            length: 6,
            controller: ctrl,
            inputFormatters: const [CodeInputFormatter()],
          ),
        ),
      ),
    );
    await tester.enterText(find.byType(EditableText), '١٢٣٤٥٦');
    expect(ctrl.text, '123456');
    await tester.pump(const Duration(seconds: 1));
  });
}
