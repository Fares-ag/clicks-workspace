import 'dart:async';

import 'package:clicks_technician/core/helper/app_context.dart';
import 'package:clicks_technician/core/helper/app_snack_bars.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:flutter/material.dart';

import '../data/paper_models.dart';
import 'papers_center.dart';

/// Where finance's news about papers and salary advances reaches the app:
/// the live connection, a push while the app is open, a tap on a push, and a
/// tap on a row in Notifications all come here.
class PapersEvents {
  PapersEvents._();

  static const papersType = 'job_papers';
  static const advanceType = 'salary_advance';

  static bool isMine(Object? type) => type == papersType || type == advanceType;

  /// Opens "Submit jobs" on one of its lists. Set by the signed-in app.
  static void Function(PapersTab tab)? openList;

  /// Opens a page over the signed-in app. Set by the signed-in app.
  static void Function(NavigatorState nav, Map<String, String> data)?
      openScreen;

  static final StreamController<void> _advances =
      StreamController<void>.broadcast();

  /// Something about the salary advance changed.
  static Stream<void> get advanceUpdates => _advances.stream;

  static final Map<String, DateTime> _told = {};
  static Map<String, String>? _pending;

  static Map<String, String> _plain(Object? data) => data is Map
      ? {for (final e in data.entries) '${e.key}': '${e.value ?? ''}'}
      : const {};

  /// The live connection's events carry no type of their own.
  static void receiveAs(String type, Object? raw) =>
      receive({..._plain(raw), 'type': type});

  /// News while the app is running. The live connection and the push often
  /// bring the same: it is told once.
  static void receive(Object? raw, {bool notice = true}) {
    final data = _plain(raw);
    final advance = data['type'] == advanceType;
    if (advance) {
      _advances.add(null);
    } else {
      unawaited(PapersCenter.instance.refresh());
    }
    final now = DateTime.now();
    _told.removeWhere(
        (_, at) => now.difference(at) > const Duration(minutes: 5));
    final key = [
      data['type'], data['status'], data['job_id'], data['number'], //
      data['van_receipt_id'], data['advance_id'],
    ].join('|');
    final already = _told.containsKey(key);
    _told[key] = now;
    if (!notice || already) return;
    final (text, bad) = noticeFor(data);
    if (text.isEmpty) return;
    final open = bad || advance ? t('Open') : null;
    void go() => PapersEvents.open(data);
    if (bad) {
      AppSnackBars.errorSnackBar(text, actionLabel: open, onAction: go);
    } else {
      AppSnackBars.successSnackBar(text, actionLabel: open, onAction: go);
    }
  }

  /// The words of the short notice, and whether something has to be done.
  static (String, bool) noticeFor(Map<String, String> data) {
    if (data['type'] == advanceType) {
      return switch (data['status']) {
        'approved' => (t('Your salary advance is approved.'), false),
        'paid' => (t('Finance sent your salary advance.'), false),
        'refused' => (t('Your salary advance was not approved.'), true),
        _ => ('', false),
      };
    }
    return switch (data['status']) {
      'sent_back' => (t('Finance needs a photo again.'), true),
      'question' => (
          t('What happened to job card {number}?', {'number': data['number']}),
          true
        ),
      'handed_in' => (t('Finance has your papers.'), false),
      'reminder' => (t('Finance is waiting for your papers.'), true),
      _ => ('', false),
    };
  }

  /// Opens what a push or an inbox row is about.
  static void open(Object? raw) {
    final data = _plain(raw);
    if (!isMine(data['type'])) return;
    final nav = AppContext.navigatorKey.currentState;
    final screen = openScreen;
    if (nav == null || screen == null) {
      _pending = data;
      return;
    }
    screen(nav, data);
  }

  /// A push tapped while the app was closed.
  static void openLater(Object? raw) => _pending = _plain(raw);

  static void openPending() {
    final data = _pending;
    if (data == null) return;
    _pending = null;
    open(data);
  }

  @visibleForTesting
  static void debugReset() {
    _told.clear();
    _pending = null;
  }
}
