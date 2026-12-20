import 'package:dio/dio.dart';
import 'package:flutter/widgets.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/helper/app_navigator.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/notifications/admin_notification_service.dart';
import '../../core/routing/routes.dart';
import '../../core/session/dispatch_session.dart';
import '../main/dispatch_notification_overlay.dart';

/// Going into the app in a country, and moving to another one.
///
/// A login with several countries picks one after sign-in ("Which
/// country?"). A switch stops the live session (alerts, counts, the
/// connection), forgets what was read in the old country, keeps the new
/// choice and opens the new country's home page with a fresh session, so
/// nothing from the old country stays on screen.
class CountrySession {
  CountrySession._();
  static final CountrySession instance = CountrySession._();

  /// True once the app's pages are open (not on the splash, sign-in or
  /// "Which country?" pages, which deal with a refused country themselves).
  bool _inside = false;
  bool _asking = false;

  /// The splash, sign-in or "Which country?" page is showing.
  void leftApp() => _inside = false;

  /// GET /auth/me, keeping the profile and the country list it carries.
  /// Offline or refused: the stored profile stays as it was.
  Future<Response> refreshProfile() async {
    final res = await DioHelper.getData(url: EndPoints.me);
    if (DioHelper.isOk(res) && res.data is Map) {
      final user = (res.data as Map)['user'];
      if (user is Map) {
        await CacheHelper.setUserProfile(
          StaffCountries.profileFrom(user, res.data),
        );
      }
    }
    return res;
  }

  /// Opens the home page of the role in the country the app works in, with
  /// the live session for dispatch roles, then any alert tapped while the
  /// app was closed.
  Future<void> enterApp() async {
    _inside = true;
    final role = AdminRoles.currentRole();
    // The SOS live session is dispatch work; the support role has none.
    if (AdminRoles.isOpsRole(role)) await DispatchSession.instance.start();
    navigatorKey.currentState?.pushNamedAndRemoveUntil(
      AdminRoles.homePathForRole(role),
      (_) => false,
    );

    final pending = AdminNotificationService.instance.pendingOpen;
    if (pending != null) {
      AdminNotificationService.instance.pendingOpen = null;
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => openAlertPayload(pending),
      );
    }
  }

  /// Works in [code] from now on: a fresh session there.
  Future<void> enterCountry(String code) async {
    // The phone keeps its push registration: alerts come from every
    // country the login works in.
    await DispatchSession.instance.stop(clearPushToken: false);
    DioHelper.clearMemory();
    await StaffCountries.choose(code);
    await enterApp();
  }

  /// The server refused the chosen country (taken off this login): stop
  /// the session there, read the list again and ask, or go straight in
  /// when one country is left.
  Future<void> countryRefused() async {
    if (!_inside || _asking) return;
    _asking = true;
    _inside = false;
    try {
      await DispatchSession.instance.stop(clearPushToken: false);
      DioHelper.clearMemory();
      await refreshProfile();
      if (StaffCountries.needsPick()) {
        navigatorKey.currentState?.pushNamedAndRemoveUntil(
          Routes.chooseCountry,
          (_) => false,
        );
      } else {
        await enterApp();
      }
    } finally {
      _asking = false;
    }
  }
}
