import 'dart:async';

import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:flutter/material.dart';

import '../data/money_request.dart';

/// A request finance changed: approved, sent or refused.
class MoneyRequestUpdate {
  const MoneyRequestUpdate(this.requestId, this.status);

  final String requestId;
  final MoneyStatus status;
}

/// Where finance's answers reach the app.
///
/// The live connection (`moneyRequestUpdated`) and a push that arrives while
/// the app is open both come here. Every open money screen (the list, one
/// request, the Earnings card) listens and reads again; the technician is
/// told once with a short notice, even when both the connection and the
/// push bring the same news.
///
/// A tap on the push or on the inbox row opens the request through [open].
class MoneyRequestEvents {
  MoneyRequestEvents._();

  static final StreamController<MoneyRequestUpdate> _updates =
      StreamController<MoneyRequestUpdate>.broadcast();

  static Stream<MoneyRequestUpdate> get updates => _updates.stream;

  /// News already told: request id and status, and when.
  static final Map<String, DateTime> _told = {};

  /// Opens a request screen. Set by the app (MainShell) so this file does
  /// not depend on the screens; tests set their own.
  static void Function(NavigatorState nav, String requestId)? openScreen;

  /// A request asked to be opened before the signed-in app was on screen
  /// (a push tapped while the app was closed).
  static String? _pending;

  /// The id in a socket event or push data, or '' when there is none.
  static String requestIdOf(Object? data) {
    if (data is! Map) return '';
    return (data['request_id'] ?? data['requestId'] ?? '').toString().trim();
  }

  /// Finance changed a request. [notice] is false for a push that the
  /// phone itself already showed.
  static void receive(Object? data, {bool notice = true}) {
    final id = requestIdOf(data);
    if (id.isEmpty) return;
    final rawStatus = data is Map ? data['status'] : null;
    final status = MoneyStatus.fromWire(rawStatus);
    final now = DateTime.now();
    _told.removeWhere(
        (_, at) => now.difference(at) > const Duration(minutes: 5));
    final key = '$id:${status.wire}';
    final already = _told.containsKey(key);
    _told[key] = now;
    _updates.add(MoneyRequestUpdate(id, status));
    if (notice && !already) _tell(id, status);
  }

  /// The words of the short notice for [status], or null when there is
  /// nothing to tell (a request the technician cancelled themselves).
  static String? noticeFor(MoneyStatus status) => switch (status) {
        MoneyStatus.approved => t('Finance approved your money request.'),
        MoneyStatus.sent => t('Finance sent your money by Fawran.'),
        MoneyStatus.refused =>
          t('Finance refused your money request. Open it to see why.'),
        _ => null,
      };

  static void _tell(String id, MoneyStatus status) {
    final text = noticeFor(status);
    if (text == null) return;
    if (status == MoneyStatus.refused) {
      AppSnackBars.errorSnackBar(
        text,
        actionLabel: t('Open'),
        onAction: () => open(id),
      );
    } else {
      AppSnackBars.successSnackBar(
        text,
        actionLabel: t('Open'),
        onAction: () => open(id),
      );
    }
  }

  /// Opens request [id] on top of what is on screen. Before the signed-in
  /// app is up, it is kept until [openPending].
  static void open(String id) {
    if (id.isEmpty) return;
    final nav = AppContext.navigatorKey.currentState;
    final screen = openScreen;
    if (nav == null || screen == null) {
      _pending = id;
      return;
    }
    screen(nav, id);
  }

  /// A push tapped while the app was closed: remembered, opened once the
  /// signed-in app is on screen.
  static void openLater(String id) {
    if (id.isNotEmpty) _pending = id;
  }

  /// Called by the signed-in app once it is on screen.
  static void openPending() {
    final id = _pending;
    if (id == null) return;
    _pending = null;
    open(id);
  }

  /// Tests only.
  @visibleForTesting
  static void debugReset() {
    _told.clear();
    _pending = null;
  }

  @visibleForTesting
  static String? get debugPending => _pending;
}
