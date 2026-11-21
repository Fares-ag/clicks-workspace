import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/helper/validation_helper.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

/// The password box on the sign-in screen, set up as the screen sets it up.
void main() {
  Widget form(GlobalKey<FormState> key, TextEditingController ctrl, {required bool signIn}) {
    return ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MaterialApp(
        home: Scaffold(
          body: Form(
            key: key,
            child: AppTextFormField(
              controller: ctrl,
              hintText: 'Password',
              type: AppTextFieldType.password,
              isObscureText: true,
              isDefaultValidation: signIn ? false : null,
              validator: signIn ? ValidationHelper.signInPassword : null,
            ),
          ),
        ),
      ),
    );
  }

  testWidgets('an existing simple password is let through to the server', (tester) async {
    final key = GlobalKey<FormState>();
    final ctrl = TextEditingController(text: 'password123');
    await tester.pumpWidget(form(key, ctrl, signIn: true));
    expect(key.currentState!.validate(), isTrue);

    ctrl.text = '';
    expect(key.currentState!.validate(), isFalse);
  });

  testWidgets('the same field with the default rule refuses it (why sign-in failed)', (tester) async {
    final key = GlobalKey<FormState>();
    final ctrl = TextEditingController(text: 'password123');
    await tester.pumpWidget(form(key, ctrl, signIn: false));
    expect(key.currentState!.validate(), isFalse);
  });
}
