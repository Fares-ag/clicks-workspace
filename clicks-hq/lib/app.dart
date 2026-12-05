import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'core/config.dart';
import 'core/push.dart';
import 'core/scope.dart';
import 'core/session.dart';
import 'core/theme.dart';
import 'screens/lock.dart';
import 'screens/shell.dart';
import 'screens/sign_in.dart';
import 'screens/welcome.dart';
import 'widgets/mark.dart';

class QTreeHqApp extends StatefulWidget {
  const QTreeHqApp({super.key, required this.session, required this.push});
  final Session session;
  final Push push;

  @override
  State<QTreeHqApp> createState() => _QTreeHqAppState();
}

class _QTreeHqAppState extends State<QTreeHqApp> with WidgetsBindingObserver {
  static const _secure = MethodChannel('qtree/secure');

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.session.addListener(_applySecure);
    _applySecure();
  }

  /// Hides the screens in the app switcher and blocks screenshots (Android),
  /// as chosen in Settings.
  void _applySecure() {
    _secure.invokeMethod('set', widget.session.blockScreenshots).catchError((_) => null);
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused || state == AppLifecycleState.hidden) {
      widget.session.wentAway();
    } else if (state == AppLifecycleState.resumed) {
      widget.session.cameBack();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    widget.session.removeListener(_applySecure);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AppScope(
      session: widget.session,
      push: widget.push,
      child: MaterialApp(title: Config.appName, debugShowCheckedModeBanner: false, theme: Hq.theme(), home: const _Gate()),
    );
  }
}

/// Decides what the person sees: sign-in, the lock, the first-run question
/// about alerts, or the app.
class _Gate extends StatelessWidget {
  const _Gate();

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context).session;
    final Widget page;
    if (!s.ready) {
      page = const _Splash(key: ValueKey('splash'));
    } else if (!s.signedIn) {
      page = const SignInFlow(key: ValueKey('signin'));
    } else if (!s.hasPin) {
      page = const SetPinScreen(key: ValueKey('pin'));
    } else if (s.locked) {
      page = const LockScreen(key: ValueKey('lock'));
    } else if (!s.welcomed) {
      page = const WelcomeScreen(key: ValueKey('welcome'));
    } else {
      page = const Shell(key: ValueKey('shell'));
    }
    return AnimatedSwitcher(duration: const Duration(milliseconds: 300), child: page);
  }
}

class _Splash extends StatelessWidget {
  const _Splash({super.key});
  @override
  Widget build(BuildContext context) => const Scaffold(
    backgroundColor: Colors.white,
    body: Center(child: HqMark(size: 76)),
  );
}
