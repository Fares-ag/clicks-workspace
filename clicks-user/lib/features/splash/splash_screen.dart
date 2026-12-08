import 'dart:async';

import 'package:clicks_user/core/helper/cache_helper.dart';
import 'package:clicks_user/core/l10n/l10n.dart';
import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:geolocator/geolocator.dart';

import '../../core/api/auth_session.dart';
import '../../core/config/public_config.dart';
import '../market/market_switch.dart';
import '../../core/helper/assets_manager.dart';
import '../../core/helper/extensions.dart';
import '../../core/services/fcm_notification_service.dart';
import '../../core/sos_services/customer_socket_service.dart';
import '../../core/sos_services/sos_cubit.dart';
import '../../core/theme/colors_manager.dart';
import 'package:flutter/material.dart';

import '../../core/routing/routes.dart';
import '../../core/services/session_resume.dart';

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print(msg);
  }
}

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});

  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  /// Set when the session could not be loaded: we show "retrying" instead of
  /// guessing — routing to Home on an error hid live jobs (scenario 67).
  bool _sessionFailed = false;
  bool _loading = true;

  /// On a weak signal the start can take many seconds. After a short wait a
  /// spinner shows under the logo, so the app does not look frozen.
  bool _slow = false;
  Timer? _slowTimer;

  @override
  void initState() {
    super.initState();
    _initData();
  }

  @override
  void dispose() {
    _slowTimer?.cancel();
    super.dispose();
  }

  Future<void> _initData() async {
    setState(() {
      _loading = true;
      _sessionFailed = false;
      _slow = false;
    });
    _slowTimer?.cancel();
    _slowTimer = Timer(const Duration(seconds: 2), () {
      if (mounted && _loading) setState(() => _slow = true);
    });

    // Forced update first (scenario 19): an outdated build must not reach
    // flows whose API it no longer matches. The token renewal does not
    // depend on the answer, so the two run together instead of one after the
    // other (a sliding session: a token close to expiry is renewed before
    // it is used).
    final hasToken = CacheHelper.getAuthToken() != null;
    await Future.wait<void>([
      PublicConfig.load(),
      if (hasToken) AuthSession.refreshIfNeeded(),
    ]);
    if (!mounted) return;
    if (PublicConfig.updateRequired) {
      AuthSession.openForceUpdate();
      return;
    }
    // More than one country open and the phone is standing in another one
    // than the app is set to: ask once whether to switch. The customer is
    // never given a list to choose from; with no place known the app stays
    // where it is. With one country open (today) this does nothing.
    await checkMarketAtStart(context);
    if (!mounted) return;

    if (CacheHelper.getAuthToken() == null) {
      _log('🔓 No token found → navigating to welcome');
      await Future.delayed(const Duration(seconds: 1));
      if (!mounted) return;
      context.offNamed(Routes.welcome);
      return;
    }

    try {
      // Push registration is not needed to open the app, and reading the
      // push token has no time limit of its own: it runs alongside.
      unawaited(_registerFcmToken().catchError((_) {}));

      final session = await SessionService.getCustomerSession();
      _log('📦 Session: $session');

      if (!mounted) return;

      final activeSos = session['active_sos'];
      final sosCubit = context.read<SosCubit>();

      // Restore SOS cubit + last known location so tracking/in-call work.
      if (activeSos is Map) {
        final id = activeSos['_id']?.toString() ?? activeSos['id']?.toString();
        if (id != null && id.isNotEmpty) {
          sosCubit.sosId = id;
        }
        // Already waiting when the app was killed: do not start a fresh
        // 60-second countdown. The call-us card shows straight away.
        sosCubit.expiresAt ??=
            DateTime.now().subtract(const Duration(seconds: 1));
        final coords = activeSos['location']?['coordinates'];
        if (coords is List && coords.length >= 2) {
          final lng = double.tryParse(coords[0].toString());
          final lat = double.tryParse(coords[1].toString());
          if (lng != null && lat != null) {
            sosCubit.confirmedPin = (latitude: lat, longitude: lng);
            sosCubit.lastKnownPosition = Position(
              latitude: lat,
              longitude: lng,
              timestamp: DateTime.now(),
              accuracy: 0,
              altitude: 0,
              altitudeAccuracy: 0,
              heading: 0,
              headingAccuracy: 0,
              speed: 0,
              speedAccuracy: 0,
            );
          }
        }
      }

      // Open the socket now. SessionResume may route straight to a live job
      // screen (finding technician / tracking / waiting) without ever
      // building Home — the only other place that connects — which left those
      // screens on REST polling alone. connect() is a no-op when Home later
      // asks for the same, already-connected socket.
      final uid = AuthSession.tokenUserId(CacheHelper.getAuthToken());
      if (uid != null) sosCubit.connectSocket(uid);

      if (!mounted) return;
      await SessionResume.go(context, session);
    } on SessionFetchException catch (e) {
      _log('❌ Splash session fetch failed: $e');
      if (!mounted) return;
      // DioHelper already handled these: 401 → one refresh, then Login
      // (and login returns here, so a live job is resumed); 403 inactive →
      // "contact support"; 426 → forced update.
      if (e.isAccountInactive || e.isUnauthorized || e.statusCode == 426) {
        return;
      }
      setState(() {
        _sessionFailed = true;
        _loading = false;
      });
    } catch (e) {
      // Network error / timeout: keep the token, offer a retry. Never route
      // to Home on an error — the customer may have a technician on the way.
      _log('❌ Splash _initData error: $e');
      if (!mounted) return;
      setState(() {
        _sessionFailed = true;
        _loading = false;
      });
    }
  }

  Future<void> _registerFcmToken() async {
    await FCMNotificationService.instance.registerWithBackend();
  }

  @override
  Widget build(BuildContext context) {
    // The logo sits exactly where, and at the size, Android's own start
    // screen draws it (res/drawable/launch_background.xml, 91 dp, the middle
    // of the whole screen), so the app appears to open in one piece. What
    // comes later (the spinner, the retry) is placed under it and never
    // moves it.
    return Scaffold(
      backgroundColor: ColorsManager.mainColor,
      body: LayoutBuilder(
        builder:
            (context, box) => Stack(
              children: [
                Center(
                  child: Semantics(
                    label: 'Sanad RSA',
                    image: true,
                    child: Image.asset(
                      AssetsManager.logoImage,
                      height: _logoHeight,
                      fit: BoxFit.contain,
                      color: Colors.white,
                      colorBlendMode: BlendMode.srcIn,
                    ),
                  ),
                ),
                Positioned(
                  top: box.maxHeight / 2 + _logoHeight / 2 + 32,
                  left: 0,
                  right: 0,
                  child: _belowLogo(),
                ),
              ],
            ),
      ),
    );
  }

  static const double _logoHeight = 91;

  Widget _belowLogo() {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (_slow && _loading && !_sessionFailed) ...[
          const SizedBox(
            width: 22,
            height: 22,
            child: CircularProgressIndicator(
              strokeWidth: 2,
              color: Colors.white,
            ),
          ),
        ],
        if (_sessionFailed) ...[
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 32),
            child: Text(
              'errors.session_load_failed'.tr(),
              textAlign: TextAlign.center,
              style: const TextStyle(color: Colors.white, fontSize: 15),
            ),
          ),
          const SizedBox(height: 16),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Colors.white,
              foregroundColor: ColorsManager.mainColor,
            ),
            onPressed: _loading ? null : _initData,
            child: Text('common.retry'.tr()),
          ),
          TextButton(
            onPressed: PublicConfig.callSupport,
            child: Text(
              'errors.call_support'.tr(),
              style: const TextStyle(color: Colors.white),
            ),
          ),
        ],
      ],
    );
  }
}
