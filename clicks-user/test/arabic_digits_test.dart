// Arabic text uses Arabic digits, inside the app too (owner, 2026-11-24).
import 'dart:io';

import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/features/home/job_price.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/intl.dart';

void main() {
  tearDown(() => Intl.defaultLocale = null);

  group('in Arabic', () {
    setUp(() => Intl.defaultLocale = 'ar');

    test('numbers are written with Arabic digits', () {
      expect(localDigits('100'), '١٠٠');
      expect(localDigits('ر.ق 150.00'), 'ر.ق ١٥٠.٠٠');
      expect(localDigits('ادفع خلال 9:55'), 'ادفع خلال ٩:٥٥');
      expect(localDigits('3 × غسيل سيارة كل أسبوع'), '٣ × غسيل سيارة كل أسبوع');
      expect(localDigits('خصم 10% على الخدمات'), 'خصم ١٠% على الخدمات');
      expect(localDigits('13 نوفمبر 2026 - 5:30 م'), '١٣ نوفمبر ٢٠٢٦ - ٥:٣٠ م');
      expect(localDigits('4.8/5'), '٤.٨/٥');
    });

    test('codes are left as they are', () {
      expect(localDigits('#288a27'), '#288a27');
      expect(localDigits('#288127'), '#288127');
      expect(localDigits('ahmed1@example.com'), 'ahmed1@example.com');
      expect(localDigits('https://clicks.qa/app/v2'), 'https://clicks.qa/app/v2');
      expect(localDigits('wash-weekly-2'), 'wash-weekly-2');
    });

    test('a number next to a code is still converted', () {
      expect(localDigits('Audi A6 2016'), 'Audi A6 ٢٠١٦');
      expect(localDigits('QAR 100'), 'QAR ١٠٠');
    });

    test('values kept left to right are converted inside their marks', () {
      final phone = ltrText('+97455550001');
      expect(phone, contains('+٩٧٤٥٥٥٥٠٠٠١'));
      expect(phone.codeUnitAt(0), 0x2066);
      expect(ltrText('#288a27'), contains('#288a27'));
    });

    test('a number written in groups keeps its groups in reading order', () {
      // Arabic digits pull the spaces between them right-to-left, which
      // drew "+974 5512 3456" as "+٣٤٥٦ ٥٥١٢ ٩٧٤". The number is isolated
      // left to right, with a left-to-right mark after each space.
      final lri = String.fromCharCode(0x2066);
      final pdi = String.fromCharCode(0x2069);
      final lrm = String.fromCharCode(0x200E);
      expect(
        localDigits('+974 5512 3456'),
        '$lri+٩٧٤ $lrm٥٥١٢ $lrm٣٤٥٦$pdi',
      );
      expect(
        localDigits('هاتف: +974 7009 0118'),
        'هاتف: $lri+٩٧٤ $lrm٧٠٠٩ $lrm٠١١٨$pdi',
      );
      expect(localDigits('+97455550001'), '$lri+٩٧٤٥٥٥٥٠٠٠١$pdi');
      // Not a grouped number: a model name, a sentence, a time.
      expect(localDigits('Audi A6 2016'), 'Audi A6 ٢٠١٦');
      expect(localDigits('بين 06:00 و 22:00'), 'بين ٠٦:٠٠ و ٢٢:٠٠');
    });

    test('money is shown with Arabic digits', () {
      expect(formatQarAmount(150), '١٥٠.٠٠');
    });

    test('text from the server is converted when it is shown', () {
      final shown = localizedNotificationText(
        {'body': 'Paid QAR 187.50', 'body_ar': 'تم تأكيد دفع 187.50 ر.ق.'},
        'body',
      );
      expect(shown, 'تم تأكيد دفع ١٨٧.٥٠ ر.ق.');
    });
  });

  test('in English nothing changes', () {
    Intl.defaultLocale = 'en';
    expect(localDigits('QAR 150.00'), 'QAR 150.00');
    expect(formatQarAmount(150), '150.00');
    expect(ltrText('+97455550001'), contains('+97455550001'));
  });

  test('every screen takes its translations from the app\'s own entry point',
      () {
    // lib/core/l10n/l10n.dart converts the digits of translated text. A file
    // that imports the package directly would show Western digits in Arabic.
    const direct = "package:easy_localization/easy_localization.dart'";
    final offenders = Directory('lib')
        .listSync(recursive: true)
        .whereType<File>()
        .where((f) => f.path.endsWith('.dart'))
        .where((f) {
          final path = f.uri.path;
          return !path.endsWith('core/l10n/l10n.dart') &&
              !path.endsWith('core/helper/app_language.dart');
        })
        .where((f) => f.readAsStringSync().contains(direct))
        .map((f) => f.path)
        .toList();
    expect(offenders, isEmpty);
  });
}
