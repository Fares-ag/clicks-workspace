import 'package:clicks_user/core/routing/live_job_shell.dart';
import 'package:clicks_user/core/routing/router.dart';
import 'package:clicks_user/core/routing/routes.dart';
import 'package:clicks_user/core/routing/sos_control_hero.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/customer_socket_service.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/features/home/finding_technician_screen.dart';
import 'package:clicks_user/features/home/in_call_screen.dart';
import 'package:clicks_user/features/home/timer_sos_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:flutter_test/flutter_test.dart';

/// The REAL waiting, in-call and finding screens inside the live-job screen,
/// driven by the same cubit states the socket produces.
class _Routes extends NavigatorObserver {
  final List<String> events = <String>[];

  @override
  void didPush(Route route, Route? previousRoute) =>
      events.add('push ${route.settings.name}');

  @override
  void didReplace({Route? newRoute, Route? oldRoute}) => events.add('replace');

  @override
  void didPop(Route route, Route? previousRoute) =>
      events.add('pop ${route.settings.name}');

  @override
  void didRemove(Route route, Route? previousRoute) => events.add('remove');
}

void main() {
  setUp(ActiveSessionScreen.resetForTest);
  tearDown(ActiveSessionScreen.resetForTest);

  testWidgets('SOS waiting → in call → finding a technician, on one screen',
      (tester) async {
    final navigatorKey = GlobalKey<NavigatorState>();
    final routes = _Routes();
    final cubit = SosCubit(CustomerSocketService())..sosId = 'sos-1';
    addTearDown(cubit.close);

    await tester.pumpWidget(
      ScreenUtilInit(
        designSize: const Size(375, 812),
        builder: (context, child) => BlocProvider<SosCubit>.value(
          value: cubit,
          child: MaterialApp(
            navigatorKey: navigatorKey,
            navigatorObservers: [routes],
            onGenerateRoute: (settings) {
              if (settings.name == '/') {
                return MaterialPageRoute<void>(
                  settings: settings,
                  builder: (_) => const Scaffold(
                    body: Center(
                      child: SosControlHero(
                        child: SizedBox.square(
                          dimension: 220,
                          child: ColoredBox(color: Colors.red),
                        ),
                      ),
                    ),
                  ),
                );
              }
              return AppRouter.generateRoute(settings);
            },
          ),
        ),
      ),
    );
    await tester.pump();

    // Home → SOS confirmed: exactly what home_screen.dart does.
    navigatorKey.currentState!.pushNamed(
      Routes.timerSos,
      arguments: {'isEmergency': true, 'serviceType': null, 'serviceLabel': null},
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(find.byType(LiveJobShell), findsOneWidget);
    expect(find.byType(TimerSosScreen), findsOneWidget);
    expect(find.byType(CircleCountdown), findsOneWidget);
    expect(ActiveSessionScreen.route, Routes.timerSos);
    expect(ActiveSessionScreen.isOnTop, isTrue);
    final afterOpen = List<String>.from(routes.events);

    // A dispatcher picks up. The waiting screen's own listener runs.
    cubit.emit(SosInCall('sos-1'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 100));

    // Mid-change: both are on screen, and no route was pushed or popped —
    // Home never shows through.
    expect(find.byType(TimerSosScreen), findsOneWidget);
    expect(find.byType(InCallWithDispatcherScreen), findsOneWidget);
    expect(routes.events, afterOpen);

    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byType(TimerSosScreen), findsNothing);
    expect(find.byType(InCallWithDispatcherScreen), findsOneWidget);
    expect(find.byType(LiveJobShell), findsOneWidget);
    expect(ActiveSessionScreen.route, Routes.inCall);
    expect(ActiveSessionScreen.id, 'sos-1');
    expect(ActiveSessionScreen.isOnTop, isTrue);
    expect(routes.events, afterOpen);

    // Dispatch is looking for a technician. The in-call screen's listener.
    cubit.emit(JobReassigning('job-1', sosId: 'sos-1'));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));

    expect(find.byType(InCallWithDispatcherScreen), findsNothing);
    expect(find.byType(FindingTechnicianScreen), findsOneWidget);
    expect(ActiveSessionScreen.route, Routes.findingTechnician);
    expect(ActiveSessionScreen.id, 'job-1');
    expect(routes.events, afterOpen);

    // Back leaves the whole live job in one step, to Home.
    navigatorKey.currentState!.pop();
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 400));
    expect(find.byType(LiveJobShell), findsNothing);
    expect(find.byType(SosControlHero), findsOneWidget);
    expect(ActiveSessionScreen.route, isNot(Routes.findingTechnician));

    // Tear everything down so no screen timer outlives the test.
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 1));
  });
}
