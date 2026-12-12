// A fake server and a phone-sized host for the screen tests.

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sanad_finance/core/api.dart';
import 'package:sanad_finance/core/desk.dart';
import 'package:sanad_finance/core/json.dart';
import 'package:sanad_finance/core/push.dart';
import 'package:sanad_finance/core/scope.dart';
import 'package:sanad_finance/core/session.dart';
import 'package:sanad_finance/core/theme.dart';
import 'package:sanad_finance/widgets/ui.dart';

import 'fixtures.dart';

/// Answers reads from [fixtures] (or [answers]) and writes from [replies]
/// (or [posts]); keeps every write and its body.
class FakeApi extends Api {
  FakeApi({Map<String, Object?>? answers, Map<String, Object?>? posts, this.fail = const {}})
    : answers = {...fixtures, ...?answers},
      posts = {...replies, ...?posts};

  final Map<String, Object?> answers;
  final Map<String, Object?> posts;
  final Set<String> fail;

  /// "GET /finance/money-requests?status=waiting", in order.
  final reads = <String>[];

  /// "POST /finance/money-requests/mr1042/approve", in order.
  final writes = <String>[];

  /// The last body sent with each write.
  final bodies = <String, Object?>{};

  static String key(String path, Json? query) {
    final status = query?['status'];
    return status == null ? path : '$path?status=$status';
  }

  @override
  Future<Object?> get(String path, {Json? query}) async {
    final k = key(path, query);
    reads.add(k);
    if (fail.contains(k) || fail.contains(path)) throw ApiError('No connection. Check the phone is online.');
    final answer = answers.containsKey(k) ? answers[k] : answers[path];
    if (answer is ApiError) throw answer;
    if (answer == null) throw ApiError('That was not found.', status: 404);
    return answer;
  }

  Future<Object?> _write(String method, String path, Object? body) async {
    writes.add('$method $path');
    bodies['$method $path'] = body;
    final answer = posts['$method $path'] ?? posts[path];
    if (answer is ApiError) throw answer;
    return answer ?? {'ok': true};
  }

  @override
  Future<Object?> post(String path, [Object? body]) => _write('POST', path, body);

  @override
  Future<Object?> patch(String path, [Object? body]) => _write('PATCH', path, body);

  @override
  Future<Object?> delete(String path) => _write('DELETE', path, null);

  @override
  Future<Object?> open(String method, String path, Object? body) => _write(method, path, body);
}

/// Everything a screen needs: the fake server, the person, alerts, figures.
class Rig {
  Rig({FakeApi? api, FinanceUser? user = admin, this.language = 'en'}) : api = api ?? FakeApi() {
    session = Session(this.api);
    if (user != null) session.signedInForTest(user, at: Market.qatar);
    push = Push(this.api);
    desk = Desk(this.api);
  }

  final FakeApi api;
  final String language;
  late final Session session;
  late final Push push;
  late final Desk desk;

  Widget wrap(Widget child) => AppScope(
    session: session,
    push: push,
    desk: desk,
    child: MaterialApp(
      theme: Jy.theme(),
      debugShowCheckedModeBanner: false,
      locale: Locale(language),
      supportedLocales: const [Locale('en'), Locale('ar')],
      localizationsDelegates: GlobalMaterialLocalizations.delegates,
      home: child,
    ),
  );
}

/// A phone's width (411 points), and [height] points tall: tall enough by
/// default that a whole screen is built at once.
void phone(WidgetTester tester, {double height = 2400}) {
  tester.view.physicalSize = Size(1080, height * 2.625);
  tester.view.devicePixelRatio = 2.625;
  addTearDown(tester.view.reset);
}

/// Shows [screen] and lets its answers arrive. With [refresh], the figures
/// are read first (the tab bar does that in the app).
Future<Rig> open(WidgetTester tester, Widget screen, {Rig? rig, bool refresh = false}) async {
  final r = rig ?? Rig();
  phone(tester);
  if (refresh) await r.desk.refresh();
  await tester.pumpWidget(r.wrap(screen));
  await settle(tester);
  return r;
}

Future<void> settle(WidgetTester tester) async {
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 300));
  }
}

/// Removes everything so timers stop.
Future<void> close(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox());
  await tester.pump(const Duration(seconds: 1));
}

/// The box under a label ("Batch number").
Finder field(String label) => find.descendant(of: find.widgetWithText(LabeledField, label), matching: find.byType(TextField));

/// The box in the sheet that asks for a reason.
Finder sheetField() => find.descendant(of: find.byType(BottomSheet), matching: find.byType(TextField));
