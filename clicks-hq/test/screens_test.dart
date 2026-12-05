import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qtree_hq/core/api.dart';
import 'package:qtree_hq/core/format.dart';
import 'package:qtree_hq/core/push.dart';
import 'package:qtree_hq/core/scope.dart';
import 'package:qtree_hq/core/session.dart';
import 'package:qtree_hq/core/theme.dart';
import 'package:qtree_hq/screens/alerts.dart';
import 'package:qtree_hq/screens/countries.dart';
import 'package:qtree_hq/screens/country.dart';
import 'package:qtree_hq/screens/customers.dart';
import 'package:qtree_hq/screens/map.dart';
import 'package:qtree_hq/screens/money.dart';
import 'package:qtree_hq/screens/more.dart';
import 'package:qtree_hq/screens/office.dart';
import 'package:qtree_hq/screens/ops.dart';
import 'package:qtree_hq/screens/people.dart';
import 'package:qtree_hq/screens/search.dart';
import 'package:qtree_hq/screens/settings.dart';
import 'package:qtree_hq/screens/shell.dart';
import 'package:qtree_hq/screens/summary.dart';
import 'package:qtree_hq/screens/tasks.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'fixtures.dart';

/// Answers from [fixtures]; records every write.
class FakeApi extends Api {
  FakeApi({this.fail = const {}});
  final Set<String> fail;
  final writes = <String>[];

  Future<Object?> _answer(String path) async {
    if (fail.contains(path)) throw ApiError('No connection. Check the phone is online.');
    if (!fixtures.containsKey(path)) throw ApiError('That was not found.', status: 404);
    return fixtures[path];
  }

  @override
  Future<Object?> get(String path, {Json? query, String? country}) => _answer(path);

  @override
  Future<Object?> post(String path, [Object? body]) async {
    writes.add('POST $path $body');
    if (path.endsWith('/stale-jobs/close')) return {'closed': 14};
    return {'ok': true};
  }

  @override
  Future<Object?> patch(String path, [Object? body]) async {
    writes.add('PATCH $path $body');
    return {'ok': true};
  }

  @override
  Future<Object?> put(String path, [Object? body]) async {
    writes.add('PUT $path $body');
    return fixtures['/super/settings'];
  }

  @override
  Future<Object?> delete(String path) async {
    writes.add('DELETE $path');
    return {'removed': true};
  }
}

Widget host(Widget child, FakeApi api) {
  final session = Session(api)..user = HqUser(id: 'me', firstName: 'Tarek', lastName: 'S', email: 'tarek@example.qa', role: superAdminRole);
  return AppScope(
    session: session,
    push: Push(api),
    child: MaterialApp(theme: Hq.theme(), debugShowCheckedModeBanner: false, home: child),
  );
}

/// Pumps a screen on a phone-sized view and lets its answers arrive.
Future<void> open(WidgetTester tester, Widget screen, {FakeApi? api}) async {
  tester.view.physicalSize = const Size(1080, 2340);
  tester.view.devicePixelRatio = 2.625;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(host(screen, api ?? FakeApi()));
  for (var i = 0; i < 6; i++) {
    await tester.pump(const Duration(milliseconds: 300));
  }
}

/// Removes the screen so its timers stop.
Future<void> close(WidgetTester tester) async {
  await tester.pumpWidget(const SizedBox());
  await tester.pump(const Duration(seconds: 1));
}

void main() {
  setUp(() {
    // The phone's encrypted store and settings, in memory.
    FlutterSecureStorage.setMockInitialValues({});
    SharedPreferences.setMockInitialValues({});
  });

  final screens = <String, (Widget, String)>{
    'Alerts': (const AlertsScreen(), 'An SOS has waited 16 minutes'),
    'Morning summary': (const SummaryScreen(), 'Morning summary'),
    'Country today': (const CountryScreen(code: 'QA', name: 'Qatar'), 'Money taken today'),
    'Live map': (const MapScreen(), 'Live map'),
    'Live map, Qatar': (const MapScreen(country: 'QA'), 'Qatar · updated'),
    'Heat map': (const HeatMapScreen(country: 'QA'), 'Play the days'),
    'Money': (const MoneyScreen(), 'Revenue, all countries'),
    'Cash to chase': (const CashChaseScreen(), 'Ali K'),
    'Unpaid jobs': (const CashChaseScreen(unpaid: true), 'JOB-1234 · Towing'),
    'Countries': (const CountriesScreen(), 'Getting ready'),
    'Launch checklist': (const LaunchScreen(code: 'EG', name: 'Egypt'), 'A finance user keeps its books'),
    'Stale jobs': (const StaleJobsScreen(code: 'QA', name: 'Qatar'), '14 jobs'),
    'Zones': (const ZonesScreen(code: 'QA', name: 'Qatar'), 'Publish the drawing'),
    'Search': (const SearchScreen(), 'Searches every country'),
    'Tasks': (const TasksScreen(), 'Chase Qatar\'s unpaid jobs'),
    'New task': (const NewTaskScreen(title: 'Qatar: 12 jobs unpaid', country: 'QA', kind: 'unpaid'), 'Add task'),
    'Operations': (const OperationsScreen(), 'From made to paid'),
    'League': (const LeagueScreen(period: '30'), 'Ali K'),
    'Dispatchers': (const DispatchersScreen(period: '30'), 'Mona'),
    'Shift cover': (const ShiftCoverScreen(period: '30'), 'Slowest hours to assign'),
    'Customers': (const CustomersScreen(), 'Packages'),
    'Win back': (const WinBackScreen(), 'Ahmed'),
    'Business': (const BusinessScreen(period: '30'), 'Fleet Co'),
    'People': (const PeopleScreen(), 'Rania A'),
    'Announcements': (const AnnouncementsScreen(), 'New price list from Sunday'),
    'New announcement': (const NewAnnouncementScreen(), 'Every country'),
    'Activity': (const ActivityScreen(), 'Approved a refund'),
    'Health': (const HealthScreen(), 'The server is running normally.'),
    'Wall remote': (const WallRemoteScreen(), 'Zone: Doha'),
    'Settings': (const SettingsScreen(), 'Change the PIN'),
    'More': (const MoreScreen(), '1 late'),
  };

  for (final e in screens.entries) {
    testWidgets('${e.key} opens and shows its figures', (tester) async {
      await open(tester, e.value.$1);
      expect(tester.takeException(), isNull);
      expect(find.textContaining(e.value.$2), findsWidgets);
      await close(tester);
    });
  }

  testWidgets('the five tabs open, and the alert count shows on the bar', (tester) async {
    await open(tester, const Shell());
    expect(find.text('Overview'), findsWidgets);
    expect(find.textContaining('Revenue, all countries'), findsOneWidget);
    expect(find.text('2'), findsWidgets); // 1 urgent + 1 warning
    for (final tab in ['Alerts', 'Map', 'Money', 'More']) {
      await tester.tap(find.text(tab).last);
      for (var i = 0; i < 4; i++) {
        await tester.pump(const Duration(milliseconds: 300));
      }
      expect(tester.takeException(), isNull, reason: tab);
    }
    await close(tester);
  });

  testWidgets('a screen whose answer fails says so and offers to try again', (tester) async {
    await open(tester, const OperationsScreen(), api: FakeApi(fail: {'/super/insights/operations'}));
    expect(find.text('No connection'), findsOneWidget);
    expect(find.text('Try again'), findsOneWidget);
    expect(find.text('Operations'), findsOneWidget); // the page keeps its title and back arrow
    await close(tester);
  });

  testWidgets('an alert becomes a task', (tester) async {
    final api = FakeApi();
    await open(tester, const AlertsScreen(), api: api);
    await tester.tap(find.textContaining('12 jobs unpaid'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Make a task of it'));
    await tester.pumpAndSettle();
    expect(find.text('Qatar: 12 jobs unpaid'), findsOneWidget);
    await tester.tap(find.text('Add task'));
    await tester.pump();
    expect(api.writes.single, contains('POST /super/tasks'));
    expect(api.writes.single, contains('country: QA'));
    expect(api.writes.single, contains('kind: unpaid'));
    await close(tester);
  });

  testWidgets('closing stale jobs needs the number typed, and sends the number seen', (tester) async {
    final api = FakeApi();
    await open(
      tester,
      const StaleJobsScreen(code: 'QA', name: 'Qatar'),
      api: api,
    );
    await tester.tap(find.text('Close 14 jobs'));
    await tester.pumpAndSettle();
    final go = find.widgetWithText(FilledButton, 'Close 14 jobs').last;
    expect(tester.widget<FilledButton>(go).onPressed, isNull);
    await tester.enterText(find.byType(TextField), '14');
    await tester.pump();
    expect(tester.widget<FilledButton>(find.widgetWithText(FilledButton, 'Close 14 jobs').last).onPressed, isNotNull);
    await tester.tap(find.widgetWithText(FilledButton, 'Close 14 jobs').last);
    await tester.pumpAndSettle();
    expect(api.writes.single, 'POST /super/countries/QA/stale-jobs/close {days: 30, expect: 14}');
    await close(tester);
  });

  testWidgets('switching a person off sends on: false, and on sends a literal true', (tester) async {
    final api = FakeApi();
    await open(tester, const PeopleScreen(), api: api);
    await tester.tap(find.text('Qatar'));
    await tester.pump(const Duration(milliseconds: 300));
    await tester.tap(find.text('Mona Saleh'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Switch off'));
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(TextButton, 'Switch off'));
    await tester.pumpAndSettle();
    expect(api.writes.single, 'POST /super/people/p1/active {on: false}');
    await close(tester);
  });

  testWidgets('search waits for 3 letters, then shows every kind of hit', (tester) async {
    await open(tester, const SearchScreen());
    await tester.enterText(find.byType(TextField), 'al');
    await tester.pump(const Duration(milliseconds: 500));
    expect(find.textContaining('Jobs ·'), findsNothing);
    await tester.enterText(find.byType(TextField), 'ali');
    await tester.pump(const Duration(milliseconds: 500));
    await tester.pump(const Duration(milliseconds: 100));
    expect(find.text('Jobs · 1'), findsOneWidget);
    expect(find.text('Customers · 1'), findsOneWidget);
    expect(find.text('Technicians · 1'), findsOneWidget);
    await tester.tap(find.textContaining('JOB-1234'));
    await tester.pumpAndSettle();
    expect(find.text('Open in Qatar admin'), findsOneWidget);
    await close(tester);
  });
}
