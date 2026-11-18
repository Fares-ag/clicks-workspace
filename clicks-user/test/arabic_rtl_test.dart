import 'dart:convert';
import 'dart:io';

import 'package:clicks_user/core/components/ltr.dart';
import 'package:clicks_user/core/helper/app_language.dart';
import 'package:clicks_user/core/helper/date_labels.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/home/finding_technician_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart' hide TextDirection;
import 'package:pinput/pinput.dart';

Map<String, dynamic> _flatten(Map<String, dynamic> map, [String prefix = '']) {
  final out = <String, dynamic>{};
  map.forEach((key, value) {
    final path = prefix.isEmpty ? key : '$prefix.$key';
    if (value is Map<String, dynamic>) {
      out.addAll(_flatten(value, path));
    } else {
      out[path] = value;
    }
  });
  return out;
}

Map<String, dynamic> _translations(String code) => _flatten(
      jsonDecode(File('assets/translations/$code.json').readAsStringSync())
          as Map<String, dynamic>,
    );

Iterable<File> _sources() => Directory('lib')
    .listSync(recursive: true)
    .whereType<File>()
    .where((f) => f.path.endsWith('.dart'));

Widget _rtl(Widget child) => ScreenUtilInit(
      designSize: const Size(375, 812),
      builder: (_, __) => MaterialApp(
        builder: (context, app) =>
            Directionality(textDirection: TextDirection.rtl, child: app!),
        home: Scaffold(body: child),
      ),
    );

void main() {
  setUpAll(() async {
    await initializeDateFormatting('en');
    await initializeDateFormatting('ar');
  });
  tearDown(() => Intl.defaultLocale = null);

  group('every screen can be mirrored', () {
    final rules = <String, RegExp>{
      'Alignment.*Left / *Right (use AlignmentDirectional)': RegExp(
        r'(?<!Directional)\bAlignment\.(topLeft|topRight|centerLeft|centerRight|bottomLeft|bottomRight)\b',
      ),
      'TextAlign.left / right (use start / end)':
          RegExp(r'TextAlign\.(left|right)\b'),
      'EdgeInsets.only(left / right) with one side (use EdgeInsetsDirectional)':
          RegExp(r'(?<!Directional)\bEdgeInsets\.only\(\s*(left|right)\s*:[^)]*\)'),
      'BorderRadius.only / horizontal (use BorderRadiusDirectional)':
          RegExp(r'(?<!Directional)\bBorderRadius\.(only|horizontal)\('),
    };

    test('no layout names a physical side', () {
      final problems = <String>[];
      for (final file in _sources()) {
        final text = file.readAsStringSync();
        rules.forEach((name, pattern) {
          for (final match in pattern.allMatches(text)) {
            final snippet = match.group(0)!;
            if (snippet.startsWith('EdgeInsets.only') &&
                snippet.contains('left') &&
                snippet.contains('right')) {
              continue;
            }
            final line = '\n'.allMatches(text.substring(0, match.start)).length + 1;
            problems.add('${file.path}:$line  $name');
          }
        });
      }
      expect(problems, isEmpty, reason: problems.join('\n'));
    });
  });

  group('translations', () {
    final en = _translations('en');
    final ar = _translations('ar');

    test('Arabic has every English key', () {
      expect(en.keys.where((k) => !ar.containsKey(k)).toList(), isEmpty);
    });
  });

  group('values that read left to right inside Arabic', () {
    test('long content is laid out in its own language', () {
      const english =
          '<h1>Privacy Policy</h1><p>This policy is issued by QTree LLC.</p>';
      const arabic =
          '<h1>الشروط والأحكام</h1><p>تحكم هذه الشروط استخدامك لتطبيق Clicks.</p>';
      expect(contentIsArabic(english), isFalse);
      expect(contentIsArabic(arabic), isTrue);
    });

    testWidgets('ContentDirection follows the content, not the app', (tester) async {
      await tester.pumpWidget(
        _rtl(const ContentDirection(content: 'Privacy Policy', child: Text('x'))),
      );
      expect(Directionality.of(tester.element(find.text('x'))), TextDirection.ltr);
      await tester.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: const ContentDirection(content: 'سياسة الخصوصية', child: Text('y')),
        ),
      );
      expect(Directionality.of(tester.element(find.text('y'))), TextDirection.rtl);
    });

    test('ltrText isolates the value and changes nothing else', () {
      final wrapped = ltrText('+974 5512 3456');
      expect(wrapped.codeUnitAt(0), 0x2066);
      expect(wrapped.codeUnitAt(wrapped.length - 1), 0x2069);
      expect(wrapped.substring(1, wrapped.length - 1), '+974 5512 3456');
    });

    testWidgets('a job reference keeps its # in front', (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);
      final cubit = SosCubit(CustomerSocketService());
      addTearDown(cubit.close);
      await tester.pumpWidget(
        BlocProvider<SosCubit>.value(
          value: cubit,
          child: _rtl(
            const FindingTechnicianScreen(
              args: FindingTechnicianArgs(
                jobId: 'job1',
                jobReference: 'CLK-26-0147',
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.text(ltrText('#CLK-26-0147')), findsOneWidget);
      await tester.pumpWidget(const SizedBox());
      await tester.pump(const Duration(seconds: 1));
    });
  });

  group('things that are typed left to right', () {
    testWidgets('a verification code fills from the left in Arabic',
        (tester) async {
      final controller = TextEditingController();
      addTearDown(controller.dispose);
      await tester.pumpWidget(
        _rtl(Center(child: Ltr(child: Pinput(length: 6, controller: controller)))),
      );
      controller.text = '12';
      await tester.pump();
      final first = tester.getCenter(find.text('1')).dx;
      final second = tester.getCenter(find.text('2')).dx;
      expect(first, lessThan(second));
    });
  });

  group('dates in the app language', () {
    final when = DateTime(2026, 11, 15, 14, 30);

    test('Arabic: day first, Arabic month, Arabic comma', () {
      Intl.defaultLocale = 'ar';
      expect(formatDayLabel(when), '15 نوفمبر 2026');
      expect(formatDateTimeLabel(when), startsWith('15 نوفمبر 2026 - '));
      for (final text in [formatDayLabel(when), formatDateTimeLabel(when)]) {
        expect(text, isNot(contains(',')));
        expect(text, isNot(contains('PM')));
        expect(text, isNot(contains('Nov')));
      }
    });

    test('English: unchanged', () {
      Intl.defaultLocale = 'en';
      String plain(String text) =>
          text.replaceAll(RegExp('[\u{202F}\u{00A0}]'), ' ');
      expect(formatDayLabel(when), 'Nov 15, 2026');
      expect(plain(formatDateTimeLabel(when)), 'Nov 15, 2026 - 2:30 PM');
    });
  });
}
