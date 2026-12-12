import 'package:flutter/widgets.dart';

import 'api.dart';
import 'desk.dart';
import 'push.dart';
import 'session.dart';
import 'words.dart';

/// What every screen needs, handed down the tree.
class AppScope extends InheritedNotifier<Session> {
  const AppScope({super.key, required Session session, required this.push, required this.desk, required super.child}) : super(notifier: session);

  final Push push;
  final Desk desk;

  static AppScope of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!;
  static AppScope read(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>()!;

  Session get session => notifier!;
  Api get api => notifier!.api;
}

extension ScopeX on BuildContext {
  Api get api => AppScope.read(this).api;
  Session get session => AppScope.read(this).session;
  Push get push => AppScope.read(this).push;
  Desk get desk => AppScope.read(this).desk;
  Words get w => Words.of(this);
}
