import 'package:clicks_user/core/routing/app_page_route.dart';
import 'package:clicks_user/core/routing/live_job_shell.dart';
import 'package:flutter/material.dart';

/// Extension on [BuildContext] to provide navigation methods.
extension Router on BuildContext {
  /// Navigates to a named route.
  ///
  /// \param routeName The name of the route to navigate to.
  /// \param arguments Optional arguments to pass to the route.
  Future toNamed(String routeName, {Object? arguments}) {
    return Navigator.of(this).pushNamed(routeName, arguments: arguments);
  }

  /// Replaces the current route with a named route.
  ///
  /// \param routeName The name of the route to navigate to.
  /// \param arguments Optional arguments to pass to the route.
  Future  offNamed(String routeName, {Object? arguments}) {
    final navigator = Navigator.of(this);
    // One live-job phase handing over to the next: change it in place. The
    // live-job screen is already the route being "replaced", so nothing is
    // pushed and no page turns. Anything else replaces the route as before.
    if (LiveJobShell.switchPhase(navigator, routeName, arguments)) {
      return Future<void>.value();
    }
    return navigator.pushReplacementNamed(routeName, arguments: arguments);
  }

  /// Removes all previous routes and navigates to a named route.
  ///
  /// \param routeName The name of the route to navigate to.
  /// \param arguments Optional arguments to pass to the route.
  Future offAllNamed(String routeName, {Object? arguments}) {
    return Navigator.of(this).pushNamedAndRemoveUntil(routeName, (route) => false,
        arguments: arguments);
  }

  /// Pops the current route if possible.
  void pop([Object? result]) {
    if (Navigator.of(this).canPop()) {
      Navigator.of(this).pop(result);
    }
  }

  /// Push a screen with the same transition as [AppRouter] named routes.
  Future<T?> pushSmooth<T>(Widget page) {
    return Navigator.of(this).push<T>(AppPageRoute(page: page));
  }
}




extension TimeFormatter on int {
  String formatToMinutesSeconds() {
    final minutes = this ~/ 60;
    final seconds = this % 60;
    return '${minutes.toString().padLeft(2, '0')}:${seconds.toString().padLeft(2, '0')}';
  }
}
