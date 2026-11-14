import 'package:clicks_user/core/components/press_scale.dart';
import 'package:clicks_user/core/components/tab_crossfade_stack.dart';
import 'package:clicks_user/core/routing/app_motion.dart';
import 'package:clicks_user/core/routing/app_page_route.dart';
import 'package:clicks_user/core/routing/live_job_shell.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/routing/sos_control_hero.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _Tab extends StatefulWidget {
  const _Tab(this.label, this.inits);
  final String label;
  final Map<String, int> inits;

  @override
  State<_Tab> createState() => _TabState();
}

class _TabState extends State<_Tab> {
  @override
  void initState() {
    super.initState();
    widget.inits[widget.label] = (widget.inits[widget.label] ?? 0) + 1;
  }

  @override
  Widget build(BuildContext context) {
    return ListView.builder(
      key: PageStorageKey<String>(widget.label),
      itemCount: 60,
      itemBuilder: (_, i) => SizedBox(
        height: 50,
        child: Text('${widget.label} row $i'),
      ),
    );
  }
}

void main() {
  group('tabs', () {
    late Map<String, int> inits;
    late ValueNotifier<int> index;

    Future<void> pumpTabs(WidgetTester tester) async {
      inits = <String, int>{};
      index = ValueNotifier<int>(0);
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ValueListenableBuilder<int>(
              valueListenable: index,
              builder: (_, value, __) => TabCrossfadeStack(
                index: value,
                children: [
                  _Tab('home', inits),
                  _Tab('activity', inits),
                  _Tab('services', inits),
                  _Tab('settings', inits),
                ],
              ),
            ),
          ),
        ),
      );
    }

    testWidgets('switching never rebuilds a tab and keeps its scroll offset',
        (tester) async {
      await pumpTabs(tester);
      await tester.drag(find.text('home row 2'), const Offset(0, -600));
      await tester.pumpAndSettle();
      expect(find.text('home row 0'), findsNothing);

      index.value = 2;
      await tester.pumpAndSettle();
      index.value = 0;
      await tester.pumpAndSettle();

      expect(inits, {'home': 1, 'activity': 1, 'services': 1, 'settings': 1});
      expect(find.text('home row 0'), findsNothing); // still scrolled
      expect(find.text('home row 12'), findsOneWidget);
    });

    testWidgets('the change is a short crossfade with no movement',
        (tester) async {
      await pumpTabs(tester);
      final restingAt = tester.getTopLeft(find.text('home row 0'));

      index.value = 3;
      await tester.pump();
      await tester.pump(AppMotion.tab ~/ 2);

      // Both tabs are on screen, neither has moved.
      expect(find.text('home row 0'), findsOneWidget);
      expect(find.text('settings row 0'), findsOneWidget);
      expect(tester.getTopLeft(find.text('home row 0')), restingAt);
      expect(tester.getTopLeft(find.text('settings row 0')), restingAt);
      expect(AppMotion.tab.inMilliseconds, inInclusiveRange(120, 180));

      await tester.pumpAndSettle();
      expect(find.text('home row 0'), findsNothing);
      expect(find.text('settings row 0'), findsOneWidget);
    });

    testWidgets('fades whichever tab is on top, in either direction',
        (tester) async {
      await pumpTabs(tester);

      double opacity(String label) => tester
          .widget<FadeTransition>(
            find
                .ancestor(
                  of: find.text('$label row 0'),
                  matching: find.byType(FadeTransition),
                )
                .first,
          )
          .opacity
          .value;

      index.value = 2; // forward: the new tab fades in over the old one
      await tester.pump();
      await tester.pump(AppMotion.tab ~/ 2);
      expect(opacity('services'), inExclusiveRange(0.0, 1.0));
      expect(opacity('home'), 1.0);
      await tester.pumpAndSettle();

      index.value = 0; // backward: the old tab fades out over the new one
      await tester.pump();
      await tester.pump(AppMotion.tab ~/ 2);
      expect(opacity('services'), inExclusiveRange(0.0, 1.0));
      expect(opacity('home'), 1.0);
      await tester.pumpAndSettle();
    });

    testWidgets('the tab being opened takes touches from its first frame',
        (tester) async {
      await pumpTabs(tester);
      index.value = 1;
      await tester.pump();
      await tester.drag(find.text('activity row 2'), const Offset(0, -600));
      await tester.pumpAndSettle();
      expect(find.text('activity row 0'), findsNothing);
    });

    testWidgets('reduced motion: instant', (tester) async {
      tester.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(disableAnimations: true);
      addTearDown(
          tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
      await pumpTabs(tester);
      index.value = 2;
      await tester.pump();
      expect(find.text('home row 0'), findsNothing);
      expect(find.text('services row 0'), findsOneWidget);
    });
  });

  group('press feedback', () {
    double scaleOf(WidgetTester tester) =>
        tester.widget<AnimatedScale>(find.byType(AnimatedScale)).scale;

    testWidgets('shrinks on finger down, before the tap is delivered',
        (tester) async {
      var taps = 0;
      await tester.pumpWidget(
        MaterialApp(
          home: Center(
            child: PressScale(
              onTap: () => taps++,
              child: const SizedBox(width: 100, height: 100, child: Text('go')),
            ),
          ),
        ),
      );
      expect(scaleOf(tester), 1.0);

      final gesture = await tester.startGesture(tester.getCenter(find.text('go')));
      await tester.pump();
      expect(scaleOf(tester), AppMotion.pressScale);
      expect(taps, 0);

      await gesture.up();
      await tester.pumpAndSettle();
      expect(scaleOf(tester), 1.0);
      expect(taps, 1);
    });

    testWidgets('does not take the tap away from a button it wraps',
        (tester) async {
      var taps = 0;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: PressScale(
              child: TextButton(onPressed: () => taps++, child: const Text('go')),
            ),
          ),
        ),
      );
      await tester.tap(find.text('go'));
      await tester.pumpAndSettle();
      expect(taps, 1);
    });

    testWidgets('a disabled control does not react', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Center(
            child: PressScale(
              enabled: false,
              child: SizedBox(width: 100, height: 100, child: Text('go')),
            ),
          ),
        ),
      );
      final gesture = await tester.startGesture(tester.getCenter(find.text('go')));
      await tester.pump();
      expect(scaleOf(tester), 1.0);
      await gesture.up();
    });

    test('never scales to nothing', () {
      expect(AppMotion.pressScale, greaterThan(0.9));
      expect(AppMotion.enterScale, greaterThan(0.9));
    });
  });

  group('secondary pages', () {
    Future<double> firstFrameDx(
      WidgetTester tester,
      TextDirection direction,
    ) async {
      final key = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: key,
          builder: (context, child) =>
              Directionality(textDirection: direction, child: child!),
          home: const Scaffold(body: Text('first')),
        ),
      );
      key.currentState!.push(
        AppPageRoute<void>(page: const Scaffold(body: Text('second'))),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 16));
      final dx = tester.getTopLeft(find.text('second')).dx;
      await tester.pumpAndSettle();
      final settled = tester.getTopLeft(find.text('second')).dx;
      return dx - settled;
    }

    testWidgets('arrive along the reading direction, a few pixels only',
        (tester) async {
      final ltr = await firstFrameDx(tester, TextDirection.ltr);
      expect(ltr, greaterThan(0));
      expect(ltr, lessThanOrEqualTo(AppMotion.pageShift));
    });

    testWidgets('mirror in Arabic', (tester) async {
      final rtl = await firstFrameDx(tester, TextDirection.rtl);
      expect(rtl, lessThan(0));
      expect(rtl, greaterThanOrEqualTo(-AppMotion.pageShift));
    });

    testWidgets('reduced motion: no travel, no wait', (tester) async {
      tester.platformDispatcher.accessibilityFeaturesTestValue =
          const FakeAccessibilityFeatures(disableAnimations: true);
      addTearDown(
          tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
      final key = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: key,
          home: const Scaffold(body: Text('first')),
        ),
      );
      final route =
          AppPageRoute<void>(page: const Scaffold(body: Text('second')));
      key.currentState!.push(route);
      expect(route.transitionDuration, Duration.zero);
      await tester.pump();
      await tester.pump();
      expect(find.text('first'), findsNothing);
      expect(find.text('second'), findsOneWidget);
    });
  });

  group('the SOS control', () {
    setUp(() {
      LiveJobPhases.debugBuildOverride = (name, arguments) => const Scaffold(
            body: Align(
              alignment: Alignment.bottomCenter,
              child: SosControlHero(
                child: SizedBox(width: 200, height: 200, child: Text('ring')),
              ),
            ),
          );
    });
    tearDown(() => LiveJobPhases.debugBuildOverride = null);

    testWidgets('travels from Home into the waiting ring and back',
        (tester) async {
      final key = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: key,
          home: const Scaffold(
            body: Align(
              alignment: Alignment.topCenter,
              child: SosControlHero(
                child: SizedBox(width: 220, height: 220, child: Text('SOS')),
              ),
            ),
          ),
        ),
      );
      final buttonRect = tester.getRect(find.byType(Hero));

      key.currentState!.push(
        LiveJobShellRoute<void>(
          settings: const RouteSettings(name: Routes.timerSos),
          shell: const LiveJobShell(initialPhase: Routes.timerSos),
        ),
      );
      await tester.pump();
      await tester.pump(AppMotion.shell ~/ 2);

      // Mid-flight: one object, drawn as both states, between the two places.
      final shuttle = find.descendant(
        of: find.byType(Overlay),
        matching: find.byType(FittedBox),
      );
      expect(shuttle, findsNWidgets(2));
      expect(find.text('SOS'), findsWidgets);
      expect(find.text('ring'), findsWidgets);
      final midY = tester.getCenter(shuttle.first).dy;

      await tester.pumpAndSettle();
      final ringRect = tester.getRect(find.byType(Hero).last);
      expect(midY, greaterThan(buttonRect.center.dy));
      expect(midY, lessThan(ringRect.center.dy));
      expect(find.byType(FittedBox), findsNothing);

      key.currentState!.pop();
      await tester.pump();
      await tester.pump(AppMotion.shellReverse ~/ 2);
      expect(find.byType(FittedBox), findsNWidgets(2));
      await tester.pumpAndSettle();
      expect(find.text('SOS'), findsOneWidget);
      expect(find.text('ring'), findsNothing);
    });
  });
}
