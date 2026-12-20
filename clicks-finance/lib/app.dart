import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'core/config.dart';
import 'core/desk.dart';
import 'core/push.dart';
import 'core/scope.dart';
import 'core/session.dart';
import 'core/theme.dart';
import 'screens/country.dart';
import 'screens/lock.dart';
import 'screens/shell.dart';
import 'screens/sign_in.dart';
import 'widgets/ui.dart';

class SanadFinanceApp extends StatefulWidget {
  const SanadFinanceApp({super.key, required this.session, required this.push, required this.desk});
  final Session session;
  final Push push;
  final Desk desk;

  @override
  State<SanadFinanceApp> createState() => _SanadFinanceAppState();
}

class _SanadFinanceAppState extends State<SanadFinanceApp> with WidgetsBindingObserver {
  static const _secure = MethodChannel('sanad/secure');
  final _nav = GlobalKey<NavigatorState>();
  late bool _wasSignedIn = widget.session.signedIn;
  late bool _wasLocked = widget.session.locked;
  late bool _wasAsking = widget.session.needsCountry;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // A sign-out the server forces (password reset) stops alerts first.
    widget.session.beforeForcedWipe = widget.push.forget;
    widget.session.addListener(_sessionChanged);
    _applySecure();
  }

  /// Hides the app in the app switcher and blocks screenshots (Android), as
  /// chosen under More.
  void _applySecure() {
    _secure.invokeMethod<bool>('set', widget.session.blockScreenshots).catchError((_) => false);
  }

  void _sessionChanged() {
    final s = widget.session;
    _applySecure();
    if (_wasSignedIn && !s.signedIn) {
      // Nothing of the last person stays open.
      _nav.currentState?.popUntil((r) => r.isFirst);
      widget.desk.clear();
    } else if (!_wasAsking && s.needsCountry) {
      // The chosen country was taken off this login: nothing of it stays
      // open over the question.
      _nav.currentState?.popUntil((r) => r.isFirst);
      widget.desk.clear();
    }
    if (!_wasLocked && s.locked) FocusManager.instance.primaryFocus?.unfocus();
    _wasSignedIn = s.signedIn;
    _wasLocked = s.locked;
    _wasAsking = s.needsCountry;
    setState(() {});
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
    widget.session.removeListener(_sessionChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AppScope(
      session: widget.session,
      push: widget.push,
      desk: widget.desk,
      child: MaterialApp(
        navigatorKey: _nav,
        title: Config.appName,
        debugShowCheckedModeBanner: false,
        theme: Jy.theme(),
        locale: Locale(widget.session.language),
        supportedLocales: const [Locale('en'), Locale('ar')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        builder: (context, child) => _PhoneFrame(child: _LockLayer(child: child ?? const SizedBox.shrink())),
        home: const _Gate(),
      ),
    );
  }
}

/// On a wide window (the app opened in a browser on a computer) the app
/// keeps a phone's width, centred, instead of stretching across the screen.
/// On a phone it changes nothing.
class _PhoneFrame extends StatelessWidget {
  const _PhoneFrame({required this.child});
  final Widget child;

  static const _width = 430.0;

  @override
  Widget build(BuildContext context) {
    final mq = MediaQuery.of(context);
    if (mq.size.width <= 600) return child;
    final height = (mq.size.height - 32).clamp(480.0, 932.0);
    return ColoredBox(
      color: const Color(0xFFEDEEF1),
      child: Center(
        child: Container(
          width: _width,
          height: height,
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(28),
            boxShadow: const [BoxShadow(color: Color(0x33101828), blurRadius: 40, offset: Offset(0, 16))],
          ),
          child: MediaQuery(
            data: mq.copyWith(size: Size(_width, height), padding: EdgeInsets.zero, viewPadding: EdgeInsets.zero),
            child: child,
          ),
        ),
      ),
    );
  }
}

/// Decides what the person sees: sign-in, which country (a login with
/// several), the first PIN, or the app.
class _Gate extends StatelessWidget {
  const _Gate();

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context).session;
    final Widget page;
    if (!s.ready) {
      page = const _Splash(key: ValueKey('splash'));
    } else if (!s.signedIn) {
      page = const SignInScreen(key: ValueKey('signin'));
    } else if (s.needsCountry) {
      page = const CountryScreen(key: ValueKey('country'));
    } else if (!s.hasPin) {
      page = const SetPinScreen(key: ValueKey('pin'));
    } else {
      // Each country gets fresh tabs: nothing read for the last one stays.
      page = Shell(key: ValueKey('shell-${s.market.code}'));
    }
    return AnimatedSwitcher(duration: const Duration(milliseconds: 250), child: page);
  }
}

/// The lock covers everything, the screens opened on top of the tabs too,
/// and keeps them as they were for when it opens again.
class _LockLayer extends StatelessWidget {
  const _LockLayer({required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final s = AppScope.of(context).session;
    final locked = s.ready && s.signedIn && s.hasPin && s.locked;
    return Stack(
      fit: StackFit.expand,
      children: [
        ExcludeSemantics(
          excluding: locked,
          child: IgnorePointer(ignoring: locked, child: TickerMode(enabled: !locked, child: child)),
        ),
        if (locked) const LockScreen(),
      ],
    );
  }
}

class _Splash extends StatelessWidget {
  const _Splash({super.key});
  @override
  Widget build(BuildContext context) => const Scaffold(
    backgroundColor: Jy.redDark,
    body: DecoratedBox(
      decoration: BoxDecoration(gradient: Jy.heroGradient),
      child: Center(child: SanadLogo(height: 44)),
    ),
  );
}
