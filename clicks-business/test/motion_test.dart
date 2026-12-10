import 'package:clicks_business/core/motion/app_motion.dart';
import 'package:clicks_business/core/motion/app_page_route.dart';
import 'package:clicks_business/core/motion/content_switcher.dart';
import 'package:clicks_business/core/motion/press_scale.dart';
import 'package:clicks_business/core/motion/tab_crossfade_stack.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('tabs: both stay mounted, only the open one takes touches',
      (tester) async {
    var taps = 0;
    Widget app(int index) => MaterialApp(
          home: TabCrossfadeStack(
            index: index,
            children: [
              GestureDetector(
                onTap: () => taps++,
                child: const ColoredBox(
                  color: Colors.white,
                  child: Center(child: Text('Dashboard')),
                ),
              ),
              const Center(child: Text('Jobs')),
            ],
          ),
        );

    await tester.pumpWidget(app(0));
    expect(find.text('Dashboard'), findsOneWidget);
    expect(find.text('Jobs', skipOffstage: false), findsOneWidget);

    await tester.pumpWidget(app(1));
    // Mid-fade: both are drawn.
    await tester.pump(const Duration(milliseconds: 60));
    expect(find.text('Dashboard'), findsOneWidget);
    expect(find.text('Jobs'), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('Dashboard'), findsNothing);
    expect(find.text('Dashboard', skipOffstage: false), findsOneWidget);

    await tester.pumpWidget(app(0));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Dashboard'));
    expect(taps, 1);
  });

  testWidgets('press: shrinks on finger down, child still gets the tap',
      (tester) async {
    var taps = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Center(
          child: PressScale(
            child: FilledButton(
              onPressed: () => taps++,
              child: const Text('Sign in'),
            ),
          ),
        ),
      ),
    );
    double scale() =>
        tester.widget<AnimatedScale>(find.byType(AnimatedScale)).scale;

    expect(scale(), 1);
    final gesture = await tester.startGesture(
      tester.getCenter(find.text('Sign in')),
    );
    await tester.pump();
    expect(scale(), AppMotion.pressScale);
    await gesture.up();
    await tester.pumpAndSettle();
    expect(scale(), 1);
    expect(taps, 1);
  });

  testWidgets('content: spinner dissolves into content, same key just updates',
      (tester) async {
    Widget app(Widget child) =>
        MaterialApp(home: Scaffold(body: ContentSwitcher(child: child)));

    await tester.pumpWidget(
      app(const Center(key: ValueKey('loading'), child: Text('loading'))),
    );
    await tester.pumpWidget(
      app(const Center(key: ValueKey('content'), child: Text('jobs: 1'))),
    );
    await tester.pump(const Duration(milliseconds: 80));
    expect(find.text('loading'), findsOneWidget);
    expect(find.text('jobs: 1'), findsOneWidget);
    await tester.pumpAndSettle();
    expect(find.text('loading'), findsNothing);

    await tester.pumpWidget(
      app(const Center(key: ValueKey('content'), child: Text('jobs: 2'))),
    );
    await tester.pump();
    // No fade for an update: the old text is gone at once.
    expect(find.text('jobs: 1'), findsNothing);
    expect(find.text('jobs: 2'), findsOneWidget);
  });

  testWidgets('pages: a pushed page travels and fades, then comes to rest',
      (tester) async {
    final nav = GlobalKey<NavigatorState>();
    await tester.pumpWidget(
      MaterialApp(
        navigatorKey: nav,
        home: const Scaffold(body: Text('Home')),
      ),
    );
    nav.currentState!.push(
      AppPageRoute<void>(page: const Scaffold(body: Text('Job details'))),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 60));
    final midway = tester.getTopLeft(find.text('Job details')).dx;
    expect(midway, greaterThan(0));
    expect(midway, lessThan(AppMotion.pageShift));
    await tester.pumpAndSettle();
    expect(tester.getTopLeft(find.text('Job details')).dx, 0);
    expect(find.text('Home'), findsNothing);
  });
}
