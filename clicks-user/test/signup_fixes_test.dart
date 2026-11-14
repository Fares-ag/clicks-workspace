import 'package:clicks_user/core/helper/input_formatters.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

TextEditingValue _typed(TextInputFormatter f, String text) => f.formatEditUpdate(
      TextEditingValue.empty,
      TextEditingValue(text: text, selection: TextSelection.collapsed(offset: text.length)),
    );

void main() {
  group('digits typed on an Arabic keyboard', () {
    test('Arabic-Indic and Persian digits become 0-9', () {
      expect(normalizeDigits('٠١٢٣٤٥٦٧٨٩'), '0123456789');
      expect(normalizeDigits('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
      expect(normalizeDigits('12٣٤56'), '123456');
      expect(normalizeDigits(''), '');
    });

    test('the code boxes keep an Arabic-digit code, as 0-9', () {
      expect(_typed(const AsciiDigitsFormatter(), '١٢٣٤٥٦').text, '123456');
      expect(_typed(const AsciiDigitsFormatter(), '123456').text, '123456');
    });
  });

  group('phone field', () {
    test('Arabic digits are accepted, not dropped', () {
      expect(_typed(const PhoneInputFormatter(), '٥٥٥١٢٣٤٥').text, '55512345');
    });

    test('a pasted number keeps all its digits', () {
      // The old filter stopped at the first space and left "+974".
      expect(_typed(const PhoneInputFormatter(), '+974 5551 2345').text, '+97455512345');
      expect(_typed(const PhoneInputFormatter(), '(555) 123-45').text, '55512345');
    });

    test('"+" only counts at the start; letters are dropped', () {
      expect(PhoneInputFormatter.clean('55+51'), '5551');
      expect(PhoneInputFormatter.clean('abc55'), '55');
      expect(PhoneInputFormatter.clean('+'), '+');
    });
  });

  group('name and email fields accept what the server accepts', () {
    final name = FilteringTextInputFormatter.allow(
      RegExp(r"[\p{L}\p{M} '’-]", unicode: true),
    );
    final email = FilteringTextInputFormatter.deny(' ');

    test('hyphens, apostrophes, accents and Arabic in names', () {
      for (final n in ['Al-Thani', "O'Brien", 'José', 'محمد عبد الله']) {
        expect(_typed(name, n).text, n, reason: n);
      }
    });

    test('digits and symbols are still kept out of names', () {
      expect(_typed(name, 'Sara123!').text, 'Sara');
    });

    test('"-" and "+" in email addresses', () {
      for (final e in ['m.al-thani@example.qa', 'user+tag@gmail.com', 'name@my-company.qa']) {
        expect(_typed(email, e).text, e, reason: e);
      }
      expect(_typed(email, 'a b@c.d').text, 'ab@c.d');
    });
  });
}
