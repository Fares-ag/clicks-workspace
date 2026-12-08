import 'package:clicks_admin/core/helper/app_navigator.dart';
import 'package:clicks_admin/core/helper/cache_helper.dart';
import 'package:clicks_admin/core/routing/routes.dart';
import 'package:clicks_admin/features/main/admin_header.dart';
import 'package:clicks_admin/features/main/admin_shell.dart';
import 'package:clicks_admin/features/main/admin_sidebar.dart';
import 'package:clicks_admin/features/main/admin_tab_bar.dart';
import 'package:clicks_admin/features/main/main_frame.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Menu pages share one frame; details pages open over it, in the same
/// shell as the app (back bar and tab bar).
Future<void> _openApp(WidgetTester tester, String first) async {
  await tester.pumpWidget(
    MaterialApp(
      navigatorKey: navigatorKey,
      navigatorObservers: [routeHistory],
      onGenerateInitialRoutes: (_) => [MainFrameRoute(first)],
      onGenerateRoute:
          (s) =>
              isMenuPath(s.name!)
                  ? MainFrameRoute(s.name!)
                  : MaterialPageRoute<void>(
                    settings: s,
                    builder:
                        (_) => AdminShell(
                          currentPath: s.name!,
                          child: const Text('details'),
                        ),
                  ),
    ),
  );
  await tester.pumpAndSettle();
}

MainFrameState _frame(WidgetTester tester) =>
    tester.state<MainFrameState>(find.byType(MainFrame));

void _signIn(String role) =>
    CacheHelper.debugUserProfile = {
      'role': role,
      'firstName': 'Test',
      'lastName': 'User',
      'email': 'test@local.test',
    };

Finder _tab(String label) =>
    find.descendant(of: find.byType(AdminTabBar), matching: find.text(label));

/// Counts how often a page is built from scratch.
int _pagesCreated = 0;

class _CountedPage extends StatefulWidget {
  const _CountedPage(this.path);
  final String path;

  @override
  State<_CountedPage> createState() => _CountedPageState();
}

class _CountedPageState extends State<_CountedPage> {
  @override
  void initState() {
    super.initState();
    _pagesCreated++;
  }

  @override
  Widget build(BuildContext context) => Text('page ${widget.path}');
}

void main() {
  setUp(() {
    MainFrame.debugPageFor = (path) => _CountedPage(path);
    _pagesCreated = 0;
    _signIn('Job Dispatcher');
  });
  tearDown(() {
    MainFrame.debugPageFor = null;
    CacheHelper.debugUserProfile = null;
  });

  group('frame', () {
    testWidgets('a menu page changes inside the same frame', (tester) async {
      await _openApp(tester, '/jobs');
      expect(find.text('page /jobs'), findsOneWidget);
      final frame = tester.element(find.byType(AdminShell));

      _frame(tester).switchTo('/leads');
      await tester.pump();
      // The title follows the tap at once; the page fades over.
      expect(find.text('Leads'), findsWidgets);
      await tester.pumpAndSettle();

      expect(find.text('page /leads'), findsOneWidget);
      expect(find.text('page /jobs'), findsNothing);
      // Same header and tab bar: no new screen was opened.
      expect(tester.element(find.byType(AdminShell)), same(frame));
    });

    testWidgets('the last of quick taps wins', (tester) async {
      await _openApp(tester, '/jobs');
      _frame(tester).switchTo('/leads');
      await tester.pump(const Duration(milliseconds: 50));
      _frame(tester).switchTo('/live-map');
      await tester.pumpAndSettle();
      expect(find.text('page /live-map'), findsOneWidget);
      expect(find.text('page /leads'), findsNothing);
    });

    testWidgets('a tab tap changes the page inside the same frame', (
      tester,
    ) async {
      await _openApp(tester, '/sos');
      final frame = tester.element(find.byType(AdminShell));
      await tester.tap(_tab('Jobs'));
      await tester.pumpAndSettle();
      expect(find.text('page /jobs'), findsOneWidget);
      expect(tester.element(find.byType(AdminShell)), same(frame));

      await tester.tap(_tab('More'));
      await tester.pumpAndSettle();
      expect(find.text('page /more'), findsOneWidget);
    });

    testWidgets('an alert closes a details page and changes the menu page', (
      tester,
    ) async {
      await _openApp(tester, '/jobs');
      final frame = tester.element(find.byType(AdminShell));
      navigatorKey.currentState!.pushNamed('/jobs/abc');
      await tester.pumpAndSettle();
      expect(find.text('details'), findsOneWidget);

      openMenuPage('/sos');
      await tester.pumpAndSettle();
      expect(find.text('details'), findsNothing);
      expect(find.text('page /sos'), findsOneWidget);
      expect(tester.element(find.byType(AdminShell)), same(frame));
    });
  });

  group('Back', () {
    testWidgets('on a tab page goes to the home page', (tester) async {
      // A dispatcher's home is the SOS Inbox.
      await _openApp(tester, '/jobs');
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('page /sos'), findsOneWidget);
    });

    testWidgets('on a page opened from More goes back to More, then home', (
      tester,
    ) async {
      await _openApp(tester, '/leads');
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('page /more'), findsOneWidget);

      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('page /sos'), findsOneWidget);
    });

    testWidgets('a full admin goes home to the dashboard', (tester) async {
      _signIn('Admin');
      await _openApp(tester, '/sos');
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.text('page /dashboard'), findsOneWidget);
    });
  });

  group('details page', () {
    testWidgets('names the page under it and keeps the tab bar', (
      tester,
    ) async {
      await _openApp(tester, '/jobs');
      navigatorKey.currentState!.pushNamed('/jobs/abc');
      await tester.pumpAndSettle();

      expect(find.byType(AdminNavBar), findsOneWidget);
      expect(
        find.descendant(
          of: find.byType(AdminNavBar),
          matching: find.text('Jobs'),
        ),
        findsOneWidget,
      );
      expect(find.byType(AdminTabBar), findsOneWidget);
    });

    testWidgets('the back bar closes it', (tester) async {
      await _openApp(tester, '/jobs');
      navigatorKey.currentState!.pushNamed('/jobs/abc');
      await tester.pumpAndSettle();
      await tester.tap(find.bySemanticsLabel('Back to Jobs'));
      await tester.pumpAndSettle();
      expect(find.text('details'), findsNothing);
      expect(find.text('page /jobs'), findsOneWidget);
    });

    testWidgets('a tab tap closes it and changes the page in the frame', (
      tester,
    ) async {
      await _openApp(tester, '/jobs');
      final frame = tester.element(find.byType(AdminShell));
      navigatorKey.currentState!.pushNamed('/jobs/abc');
      await tester.pumpAndSettle();

      await tester.tap(_tab('Map'));
      await tester.pumpAndSettle();
      expect(find.text('details'), findsNothing);
      expect(find.text('page /live-map'), findsOneWidget);
      expect(tester.element(find.byType(AdminShell)), same(frame));
    });
  });

  testWidgets('the + on Jobs opens a new lead, then reloads the page', (
    tester,
  ) async {
    await _openApp(tester, '/jobs');
    expect(_pagesCreated, 1);
    await tester.tap(find.byTooltip('Add New Lead'));
    await tester.pumpAndSettle();
    expect(find.text('details'), findsOneWidget);

    navigatorKey.currentState!.pop();
    await tester.pumpAndSettle();
    expect(find.text('page /jobs'), findsOneWidget);
    expect(_pagesCreated, 2);
  });

  testWidgets('a wide screen keeps the side menu and has no tab bar', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1280, 900);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    await _openApp(tester, '/jobs');
    expect(find.byType(AdminSidebar), findsOneWidget);
    expect(find.byType(AdminTabBar), findsNothing);
  });

  group('tabs for each role', () {
    List<String> labels(String role) => [
      for (final t in tabsForRole(role)) t.label,
    ];

    test('dispatch roles and admins get Home, SOS, Jobs, Map, More', () {
      expect(labels('Admin'), ['Home', 'SOS', 'Jobs', 'Map', 'More']);
      expect(labels('Job Dispatcher'), ['Home', 'SOS', 'Jobs', 'Map', 'More']);
    });

    test('the support specialist gets their own pages as tabs', () {
      expect(labels('Mobile Support Specialist'), [
        'Onboarding',
        'Tickets',
        'More',
      ]);
    });

    test('a page belongs to its tab, anything else to More', () {
      final tabs = tabsForRole('Admin');
      expect(tabPathFor('/jobs/abc', tabs), Routes.jobs);
      expect(tabPathFor('/sos?status=all', tabs), Routes.sos);
      expect(tabPathFor('/clients', tabs), Routes.more);
      expect(tabPathFor('/more', tabs), Routes.more);
    });

    test('More holds every allowed page that is not a tab', () {
      final tabs = {for (final t in tabsForRole('Job Dispatcher')) t.path};
      final more = [
        for (final s in moreSectionsForRole('Job Dispatcher'))
          for (final i in s.items) i.path,
      ];
      expect(more, contains('/leads'));
      expect(more, contains('/clients'));
      expect(more.where(tabs.contains), isEmpty);
      // Full-admin pages stay hidden from a dispatcher.
      expect(more, isNot(contains('/admin-management')));
    });
  });
}
