import 'package:flutter/widgets.dart';

import 'api.dart';
import 'push.dart';
import 'session.dart';

/// What every screen needs, handed down the tree.
class AppScope extends InheritedNotifier<Session> {
  const AppScope({super.key, required Session session, required this.push, required super.child}) : super(notifier: session);

  final Push push;

  static AppScope of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!;
  static AppScope read(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>()!;

  Session get session => notifier!;
  Api get api => notifier!.api;
}

extension ScopeX on BuildContext {
  Api get api => AppScope.read(this).api;
  Session get session => AppScope.read(this).session;
  Push get push => AppScope.read(this).push;
}
