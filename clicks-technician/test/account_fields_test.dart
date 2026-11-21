import 'package:clicks_technician/core/components/app_text_field.dart';
import 'package:clicks_technician/core/helper/validation_helper.dart';
import 'package:flutter/material.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

/// Name and email boxes used to drop characters without saying so: the "-"
/// in "Al-Thani", the "+" in an email address, every accented letter.
void main() {
  group('names', () {
    for (final name in [
      'Al-Thani',
      "O'Brien",
      'O’Brien',
      'José',
      'Müller',
      'Nguyễn',
      'علي',
      'عبد الله',
      'Li',
      'Mary Jane',
      'St. John',
    ]) {
      test('"$name" is a name', () => expect(ValidationHelper.isName(name), isTrue));
    }

    for (final notName in ['A', '-', 'Ali3', 'Ali@home', '12']) {
      test('"$notName" is not', () => expect(ValidationHelper.isName(notName), isFalse));
    }
  });

  group('email addresses', () {
    for (final email in [
      'ali@example.com',
      'first.last+jobs@example.com',
      'first-last@ex-ample.co.uk',
      "o'brien@example.com",
      'a_b@example.qa',
      'x@sub.domain.example.com',
    ]) {
      test('"$email" is an address', () => expect(ValidationHelper.isEmail(email), isTrue));
    }

    for (final notEmail in ['ali', 'ali@', '@example.com', 'ali@example', 'a b@example.com', 'ali@@example.com']) {
      test('"$notEmail" is not', () => expect(ValidationHelper.isEmail(notEmail), isFalse));
    }
  });

  test('the rule for a new password is unchanged', () {
    expect(ValidationHelper.isPassword('Passw0rd!'), isTrue);
    expect(ValidationHelper.isPassword('password123'), isFalse);
    expect(ValidationHelper.signInPassword('password123'), isNull);
  });

  Widget box(TextEditingController ctrl, AppTextFieldType type, GlobalKey<FormState> key) {
    return ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MaterialApp(
        home: Scaffold(
          body: Form(
            key: key,
            child: AppTextFormField(
              controller: ctrl,
              hintText: 'Field',
              type: type,
            ),
          ),
        ),
      ),
    );
  }

  testWidgets('the name box keeps what was typed', (tester) async {
    final ctrl = TextEditingController();
    final key = GlobalKey<FormState>();
    await tester.pumpWidget(box(ctrl, AppTextFieldType.name, key));

    for (final name in ['Al-Thani', "O'Brien", 'José', 'عبد الله', 'Li']) {
      await tester.enterText(find.byType(TextFormField), name);
      expect(ctrl.text, name);
      expect(key.currentState!.validate(), isTrue, reason: name);
    }

    // Digits and symbols are still kept out of a name.
    await tester.enterText(find.byType(TextFormField), 'Ali_99');
    expect(ctrl.text, 'Ali');
  });

  testWidgets('the email box keeps what was typed', (tester) async {
    final ctrl = TextEditingController();
    final key = GlobalKey<FormState>();
    await tester.pumpWidget(box(ctrl, AppTextFieldType.email, key));

    for (final email in ['first.last+jobs@example.com', 'first-last@ex-ample.co.uk']) {
      await tester.enterText(find.byType(TextFormField), email);
      expect(ctrl.text, email);
      expect(key.currentState!.validate(), isTrue, reason: email);
    }

    await tester.enterText(find.byType(TextFormField), 'not an address');
    expect(key.currentState!.validate(), isFalse);
  });
}
