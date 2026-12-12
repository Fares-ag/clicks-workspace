import 'package:flutter/foundation.dart';

import 'api.dart';
import 'json.dart';

/// The figures Home and the tab badges show, read together and kept fresh:
/// where the money requests are (asked, approved, sent, settled), the Fawran
/// package sales and refunds waiting, and today's audit. Refreshed when the
/// app opens or comes back, when an alert arrives, after every action, and
/// by pulling Home down.
class Desk extends ChangeNotifier {
  Desk(this.api);
  final Api api;

  /// GET /finance/money-requests/journey:
  /// {currency, month, asked:{count, amount, oldest_at}, approved, sent, settled}.
  Json journey = const {};

  /// Fawran package sales waiting for finance.
  int salesWaiting = 0;

  /// Refunds asked for and not decided (requested or failed), newest first.
  int refundsWaiting = 0;
  Json? firstRefund;

  /// GET /finance/jobs/summary for today: {count, audited, pending, attention}.
  Json jobsToday = const {};

  DateTime? at;
  Object? error;
  bool loading = false;
  Future<void>? _running;

  int get asked => journey['asked'].map['count'].whole;
  int get approved => journey['approved'].map['count'].whole;
  String get currency => journey['currency'].str('QAR');

  static String isoDay(DateTime t) =>
      '${t.year.toString().padLeft(4, '0')}-${t.month.toString().padLeft(2, '0')}-${t.day.toString().padLeft(2, '0')}';

  /// One refresh at a time; a second call waits for the first.
  Future<void> refresh() => _running ??= _load().whenComplete(() => _running = null);

  Future<void> _load() async {
    loading = true;
    notifyListeners();
    final today = isoDay(DateTime.now());
    Object? firstError;
    Future<Object?> read(String path, [Json? query]) async {
      try {
        return await api.get(path, query: query);
      } catch (e) {
        firstError ??= e;
        return null;
      }
    }

    final results = await Future.wait([
      read('/finance/money-requests/journey'),
      read('/finance/package-sales/counts'),
      read('/finance/refunds', {'status': 'requested', 'limit': 20}),
      read('/finance/refunds', {'status': 'failed', 'limit': 20}),
      read('/finance/jobs/summary', {'from': today, 'to': today}),
    ]);
    if (results[0] != null) journey = results[0].map;
    if (results[1] != null) salesWaiting = results[1].map['fawran_waiting'].whole;
    if (results[2] != null || results[3] != null) {
      final requested = results[2].map;
      final failed = results[3].map;
      refundsWaiting = requested['total'].whole + failed['total'].whole;
      final rows = [...requested['refunds'].list, ...failed['refunds'].list].map((r) => r.map).toList()
        ..sort((a, b) => b['createdAt'].str().compareTo(a['createdAt'].str()));
      firstRefund = rows.isEmpty ? null : rows.first;
    }
    if (results[4] != null) jobsToday = results[4].map;
    error = firstError;
    if (results.any((r) => r != null)) at = DateTime.now();
    loading = false;
    notifyListeners();
  }

  /// Signed out: nothing of the last person stays on screen.
  void clear() {
    journey = const {};
    salesWaiting = refundsWaiting = 0;
    firstRefund = null;
    jobsToday = const {};
    at = null;
    error = null;
    notifyListeners();
  }

  @visibleForTesting
  void set({Json? journey, int? salesWaiting, int? refundsWaiting, Json? jobsToday}) {
    if (journey != null) this.journey = journey;
    if (salesWaiting != null) this.salesWaiting = salesWaiting;
    if (refundsWaiting != null) this.refundsWaiting = refundsWaiting;
    if (jobsToday != null) this.jobsToday = jobsToday;
    notifyListeners();
  }

  bool get isOffline => error is ApiError && (error as ApiError).offline;
}
