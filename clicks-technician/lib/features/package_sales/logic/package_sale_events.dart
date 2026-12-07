import 'dart:async';

import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:flutter/material.dart';

/// News about a package the technician sold: Fawran confirmed or not
/// received by finance, or a payment being refunded.
///
/// The live connection (`packageSaleUpdated`) and a push that arrives while
/// the app is open both come here. The waiting screen and My package sales
/// listen and read again; the technician is told once with a short notice.
class PackageSaleEvents {
  PackageSaleEvents._();

  static final StreamController<String> _updates =
      StreamController<String>.broadcast();

  /// The id of each sale that changed.
  static Stream<String> get updates => _updates.stream;

  static final Map<String, DateTime> _told = {};

  /// Opens a sale screen. Set by the signed-in app (MainShell).
  static void Function(NavigatorState nav, String saleId)? openScreen;

  static String? _pending;

  /// The sale a screen is showing right now: it shows the news itself, so
  /// no notice is needed on top of it.
  static String? onScreen;

  static String saleIdOf(Object? data) {
    if (data is! Map) return '';
    return (data['sale_id'] ?? data['saleId'] ?? '').toString().trim();
  }

  static String? noticeFor(String event) => switch (event) {
    'fawran_confirmed' => t('Finance confirmed a Fawran package payment.'),
    'fawran_rejected' => t('Finance did not receive a Fawran package payment.'),
    'refunding' => t('A package payment is being refunded.'),
    _ => null,
  };

  static void receive(Object? data, {bool notice = true}) {
    final id = saleIdOf(data);
    if (id.isEmpty) return;
    final event = data is Map ? (data['event'] ?? '').toString() : '';
    final now = DateTime.now();
    _told.removeWhere(
      (_, at) => now.difference(at) > const Duration(minutes: 5),
    );
    final key = '$id:$event';
    final already = _told.containsKey(key);
    _told[key] = now;
    _updates.add(id);
    if (!notice || already || onScreen == id) return;
    final text = noticeFor(event);
    if (text == null) return;
    if (event == 'fawran_rejected' || event == 'refunding') {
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

  static void openLater(String id) {
    if (id.isNotEmpty) _pending = id;
  }

  static void openPending() {
    final id = _pending;
    if (id == null) return;
    _pending = null;
    open(id);
  }

  @visibleForTesting
  static void debugReset() {
    _told.clear();
    _pending = null;
    onScreen = null;
  }
}
