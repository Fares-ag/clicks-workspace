import 'package:clicks_user/core/helper/extensions.dart';
import 'package:clicks_user/core/routing/app_motion.dart';
import 'package:clicks_user/core/routing/live_job_shell.dart';
import 'package:clicks_user/core/routing/live_shared.dart';
import 'package:clicks_user/core/routing/router.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

/// Stand-in for a live screen: records its lifecycle and offers the same
/// hand-offs the real screens make.
class _Phase extends StatefulWidget {
  const _Phase(this.name, this.arguments, this.log);

  final String name;
  final Object? arguments;
  final List<String> log;

  @override
  State<_Phase> createState() => _PhaseState();
}

class _PhaseState extends State<_Phase> {
  @override
  void initState() {
    super.initState();
    widget.log.add('init ${widget.name}');
  }

  @override
  void dispose() {
    widget.log.add('dispose ${widget.name}');
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Column(
        children: [
          // The technician: on every phase but "in call", in a different
          // place and size on the map phase.
          if (widget.name != Routes.inCall)
            Align(
              alignment: widget.name == Routes.technicianTracking
                  ? Alignment.centerRight
                  : Alignment.centerLeft,
              child: LiveShared(
                tag: LiveShared.technician,
                child: SizedBox.square(
                  dimension:
                      widget.name == Routes.technicianTracking ? 64 : 32,
                  child: const Text('tech'),
                ),
              ),
            ),
          Text('phase ${widget.name} ${widget.arguments ?? ''}'),
          TextButton(
            onPressed: () => context.offNamed(Routes.inCall),
            child: Text('to-inCall-from-${widget.name}'),
          ),
          TextButton(
            onPressed: () => context.offNamed(
              Routes.technicianTracking,
              arguments: 'job-7',
            ),
            child: Text('to-tracking-from-${widget.name}'),
          ),
          TextButton(
            onPressed: () => context.offNamed(Routes.jobInProgress),
            child: Text('to-inProgress-from-${widget.name}'),
          ),
          TextButton(
            onPressed: () => context.offAllNamed('/stub-home'),
            child: Text('go-home-from-${widget.name}'),
          ),
        ],
      ),
    );
  }
}

class _RouteCounter extends NavigatorObserver {
  final List<String> events = <String>[];

  @override
  void didPush(Route route, Route? previousRoute) =>
      events.add('push ${route.settings.name}');

  @override
  void didReplace({Route? newRoute, Route? oldRoute}) =>
      events.add('replace ${oldRoute?.settings.name}->${newRoute?.settings.name}');

  @override
  void didPop(Route route, Route? previousRoute) =>
      events.add('pop ${route.settings.name}');

  @override
  void didRemove(Route route, Route? previousRoute) =>
      events.add('remove ${route.settings.name}');
}

void main() {
  late List<String> log;
  late _RouteCounter routes;
  final navigatorKey = GlobalKey<NavigatorState>();

  Route<dynamic> generate(RouteSettings settings) {
    if (settings.name == '/stub-home') {
      return MaterialPageRoute<void>(
        settings: settings,
        builder: (context) => Scaffold(
          body: Column(
            children: [
              const Text('stub home'),
              TextButton(
                onPressed: () => context.toNamed(Routes.timerSos),
                child: const Text('start-sos'),
              ),
            ],
          ),
        ),
      );
    }
    // Everything else goes through the app's real router.
    return AppRouter.generateRoute(settings);
  }

  Future<void> pumpApp(WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        navigatorKey: navigatorKey,
        navigatorObservers: [routes],
        onGenerateRoute: generate,
        initialRoute: '/stub-home',
      ),
    );
    await tester.pumpAndSettle();
  }

  setUp(() {
    log = <String>[];
    routes = _RouteCounter();
    LiveJobPhases.debugBuildOverride =
        (name, arguments) => _Phase(name, arguments, log);
  });

  tearDown(() {
    LiveJobPhases.debugBuildOverride = null;
  });

  test('exactly the seven live routes are phases', () {
    expect(LiveJobPhases.names, {
      Routes.timerSos,
      Routes.inCall,
      Routes.findingTechnician,
      Routes.technicianTracking,
      Routes.jobInProgress,
      Routes.paymentHold,
      Routes.serviceWaiting,
    });
    expect(LiveJobPhases.isLive(Routes.home), isFalse);
    expect(LiveJobPhases.isLive(Routes.skipcashCheckout), isFalse);
    expect(LiveJobPhases.isLive(null), isFalse);
  });

  testWidgets('a live route name opens the live-job screen on that phase',
      (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();

    expect(find.textContaining('phase ${Routes.timerSos}'), findsOneWidget);
    expect(LiveJobShell.currentPhase, Routes.timerSos);
    expect(routes.events.last, 'push ${Routes.timerSos}');
  });

  testWidgets('a hand-off between phases changes the screen in place',
      (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    final before = List<String>.from(routes.events);

    await tester.tap(find.text('to-inCall-from-${Routes.timerSos}'));
    await tester.pump();

    // Nothing was pushed, replaced or popped: it is still the same route.
    expect(routes.events, before);
    expect(LiveJobShell.currentPhase, Routes.inCall);
    // The new phase starts before the old one is torn down, as a replaced
    // route used to — ActiveSessionScreen.leave relies on that order.
    expect(log, ['init ${Routes.timerSos}', 'init ${Routes.inCall}']);

    await tester.pumpAndSettle();
    expect(log.last, 'dispose ${Routes.timerSos}');
    expect(find.textContaining('phase ${Routes.timerSos}'), findsNothing);
    expect(find.textContaining('phase ${Routes.inCall}'), findsOneWidget);
    expect(routes.events, before);
  });

  testWidgets('the arguments reach the phase unchanged', (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('to-tracking-from-${Routes.timerSos}'));
    await tester.pumpAndSettle();

    expect(
      find.text('phase ${Routes.technicianTracking} job-7'),
      findsOneWidget,
    );
  });

  testWidgets('during the change both phases are drawn, and only the new one '
      'takes touches', (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('to-inCall-from-${Routes.timerSos}'));
    await tester.pump();
    await tester.pump(AppMotion.phase ~/ 2);

    expect(find.textContaining('phase ${Routes.timerSos}'), findsOneWidget);
    expect(find.textContaining('phase ${Routes.inCall}'), findsOneWidget);

    // The arriving phase is usable before its dissolve has finished.
    await tester.tap(find.text('to-inProgress-from-${Routes.inCall}'));
    await tester.pumpAndSettle();
    expect(LiveJobShell.currentPhase, Routes.jobInProgress);
    expect(find.textContaining('phase ${Routes.jobInProgress}'), findsOneWidget);
    expect(find.textContaining('phase ${Routes.inCall}'), findsNothing);
    expect(find.textContaining('phase ${Routes.timerSos}'), findsNothing);
    expect(
      log.where((e) => e.startsWith('dispose')).toSet(),
      {'dispose ${Routes.timerSos}', 'dispose ${Routes.inCall}'},
    );
  });

  testWidgets('the map phase arrives underneath: it is never faded or scaled',
      (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('to-tracking-from-${Routes.timerSos}'));
    await tester.pump();
    await tester.pump(AppMotion.phase ~/ 2);

    double opacityOf(String phase) => tester
        .widget<FadeTransition>(
          find
              .ancestor(
                of: find.textContaining('phase $phase'),
                matching: find.byType(FadeTransition),
              )
              .first,
        )
        .opacity
        .value;

    expect(opacityOf(Routes.technicianTracking), 1.0);
    expect(opacityOf(Routes.timerSos), inExclusiveRange(0.0, 1.0));

    // ...and it is painted first, so the phase being left dissolves above it.
    final stack = tester.widget<Stack>(
      find
          .ancestor(
            of: find.textContaining('phase ${Routes.technicianTracking}'),
            matching: find.byType(Stack),
          )
          .last,
    );
    // Two phases, plus the technician travelling above them.
    expect(stack.children, hasLength(3));
    final mapLayer = find.descendant(
      of: find.byWidget(stack.children.first),
      matching: find.textContaining('phase ${Routes.technicianTracking}'),
    );
    expect(mapLayer, findsOneWidget);

    await tester.pumpAndSettle();
    expect(find.textContaining('phase ${Routes.timerSos}'), findsNothing);
  });

  testWidgets('leaving the map phase fades the next one in over it',
      (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('to-tracking-from-${Routes.timerSos}'));
    await tester.pumpAndSettle();
    await tester
        .tap(find.text('to-inProgress-from-${Routes.technicianTracking}'));
    await tester.pump();
    await tester.pump(AppMotion.phase ~/ 2);

    final incoming = tester.widget<FadeTransition>(
      find
          .ancestor(
            of: find.textContaining('phase ${Routes.jobInProgress}'),
            matching: find.byType(FadeTransition),
          )
          .first,
    );
    expect(incoming.opacity.value, inExclusiveRange(0.0, 1.0));
    final scale = tester.widget<ScaleTransition>(
      find
          .ancestor(
            of: find.textContaining('phase ${Routes.jobInProgress}'),
            matching: find.byType(ScaleTransition),
          )
          .first,
    );
    // Entrances start just under full size, never from nothing.
    expect(scale.scale.value, inInclusiveRange(AppMotion.enterScale, 1.0));
    await tester.pumpAndSettle();
  });

  testWidgets('a shared element travels to its new place instead of blinking',
      (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    final from = tester.getRect(find.byType(LiveShared));

    await tester.tap(find.text('to-tracking-from-${Routes.timerSos}'));
    await tester.pump(); // the new phase is laid out
    await tester.pump(); // the flight starts
    await tester.pump(AppMotion.phase ~/ 2);

    // One travelling copy, drawn as both states; the two originals are
    // hidden but keep their space.
    final copies = find.byType(FittedBox);
    expect(copies, findsNWidgets(2));
    for (final element in tester.widgetList<Opacity>(
      find.descendant(
        of: find.byType(LiveShared),
        matching: find.byType(Opacity),
      ),
    )) {
      expect(element.opacity, 0);
    }
    final midway = tester.getRect(copies.first);

    await tester.pumpAndSettle();
    final to = tester.getRect(find.byType(LiveShared));
    expect(to.size, const Size(64, 64));
    expect(midway.center.dx, greaterThan(from.center.dx));
    expect(midway.center.dx, lessThan(to.center.dx));
    expect(midway.width, inExclusiveRange(from.width, to.width));

    // Landed: the copy is gone and the real one is back, untouched.
    expect(find.byType(FittedBox), findsNothing);
    expect(
      tester
          .widget<Opacity>(
            find.descendant(
              of: find.byType(LiveShared),
              matching: find.byType(Opacity),
            ),
          )
          .opacity,
      1,
    );
  });

  testWidgets('no shared element on the next phase: nothing flies',
      (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('to-inCall-from-${Routes.timerSos}'));
    await tester.pump();
    await tester.pump();
    await tester.pump(AppMotion.phase ~/ 2);
    expect(find.byType(FittedBox), findsNothing);
    await tester.pumpAndSettle();
    expect(find.byType(LiveShared), findsNothing);
  });

  testWidgets('a shared element outside the live-job screen is inert',
      (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: LiveShared(tag: 'x', child: Text('alone')),
        ),
      ),
    );
    expect(find.text('alone'), findsOneWidget);
    expect(tester.widget<Opacity>(find.byType(Opacity)).opacity, 1);
  });

  testWidgets('reduced motion: the phase changes at once', (tester) async {
    tester.platformDispatcher.accessibilityFeaturesTestValue =
        const FakeAccessibilityFeatures(disableAnimations: true);
    addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);

    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pump();
    await tester.pump();
    expect(find.textContaining('phase ${Routes.timerSos}'), findsOneWidget);

    await tester.tap(find.text('to-inCall-from-${Routes.timerSos}'));
    await tester.pump();
    await tester.pump();
    expect(find.textContaining('phase ${Routes.timerSos}'), findsNothing);
    expect(find.textContaining('phase ${Routes.inCall}'), findsOneWidget);
  });

  testWidgets('back leaves the whole live job, straight to Home',
      (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('to-inCall-from-${Routes.timerSos}'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('to-tracking-from-${Routes.inCall}'));
    await tester.pumpAndSettle();

    navigatorKey.currentState!.pop();
    await tester.pumpAndSettle();

    expect(find.text('stub home'), findsOneWidget);
    expect(LiveJobShell.currentPhase, isNull);
    expect(log.last, 'dispose ${Routes.technicianTracking}');
  });

  testWidgets('offAllNamed(home) from a phase still clears everything',
      (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('go-home-from-${Routes.timerSos}'));
    await tester.pumpAndSettle();

    expect(find.text('stub home'), findsOneWidget);
    expect(navigatorKey.currentState!.canPop(), isFalse);
    expect(LiveJobShell.currentPhase, isNull);
  });

  testWidgets('session resume (navigator context, replace) changes the phase '
      'in place when the live-job screen is on top', (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    final before = List<String>.from(routes.events);

    // SessionResume.go navigates with the root navigator's own context.
    navigatorKey.currentContext!.offNamed(
      Routes.technicianTracking,
      arguments: 'job-9',
    );
    await tester.pumpAndSettle();

    expect(routes.events, before);
    expect(
      find.text('phase ${Routes.technicianTracking} job-9'),
      findsOneWidget,
    );
  });

  testWidgets('from Home, replacing with a live route still replaces the route',
      (tester) async {
    await pumpApp(tester);
    navigatorKey.currentContext!.offNamed(Routes.jobInProgress);
    await tester.pumpAndSettle();

    expect(routes.events.last, 'replace /stub-home->${Routes.jobInProgress}');
    expect(LiveJobShell.currentPhase, Routes.jobInProgress);
    expect(find.text('stub home'), findsNothing);
  });

  testWidgets('with another page over the live job, nothing is changed '
      'underneath it', (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    // e.g. the card checkout pushed over the payment phase.
    navigatorKey.currentState!.push(
      MaterialPageRoute<void>(
        settings: const RouteSettings(name: '/over'),
        builder: (_) => const Scaffold(body: Text('over')),
      ),
    );
    await tester.pumpAndSettle();

    final switched = LiveJobShell.switchPhase(
      navigatorKey.currentState!,
      Routes.inCall,
      null,
    );
    expect(switched, isFalse);
    expect(LiveJobShell.currentPhase, Routes.timerSos);
  });

  testWidgets('a non-live route is never treated as a phase', (tester) async {
    await pumpApp(tester);
    await tester.tap(find.text('start-sos'));
    await tester.pumpAndSettle();
    expect(
      LiveJobShell.switchPhase(navigatorKey.currentState!, '/stub-home', null),
      isFalse,
    );
    expect(LiveJobShell.currentPhase, Routes.timerSos);
  });
}
