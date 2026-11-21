import 'package:clicks_technician/core/helper/price_input.dart';
import 'package:clicks_technician/core/helper/validation_helper.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('PriceInput.parse', () {
    test('reads plain amounts', () {
      expect(PriceInput.parse('150'), 150);
      expect(PriceInput.parse(' 150 '), 150);
      expect(PriceInput.parse('0150'), 150);
      expect(PriceInput.parse('150.5'), 150.5);
      expect(PriceInput.parse('150.50'), 150.5);
      expect(PriceInput.parse('0'), 0);
    });

    test('reads Arabic and Persian digits and the Arabic decimal mark', () {
      expect(PriceInput.parse('١٥٠'), 150);
      expect(PriceInput.parse('۱۵۰'), 150);
      expect(PriceInput.parse('١٥٠٫٥'), 150.5);
    });

    test('refuses anything that is not a plain amount', () {
      for (final bad in ['', ' ', 'abc', '-5', '1e3', '.5', '1.2.3', '150,5', '1,500', '12.345', '1 50']) {
        expect(PriceInput.parse(bad), isNull, reason: '"$bad"');
      }
    });
  });

  test('PriceInput.format drops the decimals of a whole amount', () {
    expect(PriceInput.format(150), '150');
    expect(PriceInput.format(150.5), '150.50');
    expect(PriceInput.format(0), '0');
    expect(PriceInput.format(null), '');
  });

  group('PriceDraftController.flush', () {
    test('is true when no price box is on screen', () async {
      expect(await PriceDraftController().flush(), isTrue);
    });

    test('asks the attached price box, and stops asking once it is gone', () async {
      final draft = PriceDraftController();
      var calls = 0;
      Future<bool> flush() async {
        calls += 1;
        return false;
      }

      draft.attach(flush);
      expect(await draft.flush(), isFalse);
      draft.detach(flush);
      expect(await draft.flush(), isTrue);
      expect(calls, 1);
    });
  });

  group('sign-in password check', () {
    test('accepts any existing password; the server decides if it is right', () {
      expect(ValidationHelper.signInPassword('password123'), isNull);
      expect(ValidationHelper.signInPassword('123456'), isNull);
      expect(ValidationHelper.signInPassword('with-dash_and space'), isNull);
    });

    test('still asks for something to be typed', () {
      expect(ValidationHelper.signInPassword(''), isNotNull);
      expect(ValidationHelper.signInPassword(null), isNotNull);
    });

    test('the strength rule itself is unchanged for new passwords', () {
      expect(ValidationHelper.isPassword('password123'), isFalse);
      expect(ValidationHelper.isPassword('Sanad@2026'), isTrue);
    });
  });
}
