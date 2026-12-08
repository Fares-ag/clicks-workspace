import 'package:flutter/material.dart';

final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();

/// The open pages, oldest first, so a details page can name the page under
/// it on its back button ("‹ Jobs").
class RouteHistory extends NavigatorObserver {
  final List<Route<dynamic>> _stack = [];

  /// The page right under [route], if any.
  Route<dynamic>? below(Route<dynamic>? route) {
    final i = route == null ? -1 : _stack.indexOf(route);
    return i > 0 ? _stack[i - 1] : null;
  }

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    _stack.add(route);
  }

  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) {
    _stack.remove(route);
  }

  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) {
    _stack.remove(route);
  }

  @override
  void didReplace({Route<dynamic>? newRoute, Route<dynamic>? oldRoute}) {
    final i = oldRoute == null ? -1 : _stack.indexOf(oldRoute);
    if (i >= 0 && newRoute != null) {
      _stack[i] = newRoute;
    } else if (newRoute != null) {
      _stack.add(newRoute);
    }
  }
}

final routeHistory = RouteHistory();
