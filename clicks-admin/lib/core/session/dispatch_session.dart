import 'dart:async';

import 'package:flutter/widgets.dart';

import '../api/dio_helper.dart';
import '../api/end_points.dart';
import '../helper/cache_helper.dart';
import '../notifications/admin_notification_service.dart';
import '../socket/admin_socket_service.dart';
import 'alert_center.dart';

/// Open counts shown on the menu and top bar.
class DispatchCounts {
  const DispatchCounts({
    this.sos = 0,
    this.bookings = 0,
    this.leads = 0,
    this.money = 0,
  });
  final int sos;
  final int bookings;
  final int leads;

  /// Money requests waiting for finance (full admins only).
  final int money;

  DispatchCounts copyWith({int? sos, int? bookings, int? leads, int? money}) =>
      DispatchCounts(
        sos: sos ?? this.sos,
        bookings: bookings ?? this.bookings,
        leads: leads ?? this.leads,
        money: money ?? this.money,
      );

  int badgeFor(String? key) {
    switch (key) {
      case 'sos':
        return sos;
      case 'service':
        return bookings;
      case 'leads':
        return leads;
      case 'money':
        return money;
      default:
        return 0;
    }
  }
}

/// Everything that lives as long as the dispatcher is signed in: the live
/// connection, the open counts, push registration and the catch-up after the
/// phone was asleep. Screens only listen; they never start or stop it, so
/// opening or closing a screen can no longer cut live updates.
class DispatchSession with WidgetsBindingObserver {
  DispatchSession._();
  static final DispatchSession instance = DispatchSession._();

  final counts = ValueNotifier<DispatchCounts>(const DispatchCounts());
  final connected = ValueNotifier<bool>(true);

  bool _running = false;
  Timer? _poll;
  StreamSubscription? _changesSub;
  StreamSubscription? _reconnectSub;
  StreamSubscription? _connSub;
  Timer? _countDebounce;

  bool get running => _running;

  Map<String, dynamic>? get user => CacheHelper.getUserProfileSync();
  String get adminId => (user?['id'] ?? user?['_id'])?.toString() ?? '';

  /// Call after sign-in, or at launch when a session is stored.
  Future<void> start() async {
    if (_running) return;
    _running = true;
    WidgetsBinding.instance.addObserver(this);

    AlertCenter.instance.start();
    final socket = AdminSocketService.instance;
    _changesSub = socket.changes.listen((_) => _scheduleCounts());
    _reconnectSub = socket.reconnects.listen((_) => catchUp());
    _connSub = socket.connection.listen((ok) => connected.value = ok);
    if (adminId.isNotEmpty) socket.connect(adminId: adminId);

    _refreshCounts();
    // Safety net, as on the website: the inbox is re-read even if a live
    // message was missed.
    _poll = Timer.periodic(
      const Duration(seconds: 20),
      (_) => _refreshCounts(),
    );

    unawaited(AdminNotificationService.instance.registerAfterLogin());
  }

  /// Call on sign-out (before the tokens are cleared).
  Future<void> stop({bool clearPushToken = true}) async {
    if (!_running) return;
    _running = false;
    WidgetsBinding.instance.removeObserver(this);
    AlertCenter.instance.stop();
    _poll?.cancel();
    _countDebounce?.cancel();
    await _changesSub?.cancel();
    await _reconnectSub?.cancel();
    await _connSub?.cancel();
    AdminSocketService.instance.disconnect();
    if (clearPushToken) {
      await AdminNotificationService.instance.clearToken();
    }
    counts.value = const DispatchCounts();
  }

  /// Re-read everything open screens show (after a reconnect or wake-up).
  void catchUp() {
    _refreshCounts();
    final socket = AdminSocketService.instance;
    for (final t in AdminTopic.values) {
      socket.broadcastChange(t);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    AdminNotificationService.instance.setForeground(
      state == AppLifecycleState.resumed,
    );
    if (state == AppLifecycleState.resumed && _running) {
      if (adminId.isNotEmpty) {
        AdminSocketService.instance.connect(adminId: adminId);
      }
      catchUp();
    }
  }

  void _scheduleCounts() {
    _countDebounce?.cancel();
    _countDebounce = Timer(const Duration(milliseconds: 600), _refreshCounts);
  }

  Future<void> _refreshCounts() async {
    if (!_running) return;
    // Speed: one request for every menu count, as the website does.
    final badges = await DioHelper.getData(url: '/dashboard/nav-badges');
    if (!_running) return;
    if (DioHelper.isOk(badges) && badges.data is Map) {
      final d = badges.data as Map;
      int n(String k) => (d[k] as num?)?.toInt() ?? 0;
      counts.value = DispatchCounts(
        sos: n('sos'),
        bookings: n('serviceRequests'),
        leads: n('openLeads'),
        money: n('moneyRequestsWaiting'),
      );
      return;
    }
    // An older server without that endpoint: count each list.
    final results = await Future.wait([
      _total('${EndPoints.sos}?page=1&limit=1&status=pending'),
      _total('${EndPoints.sos}?page=1&limit=1&status=in_call'),
      _total('${EndPoints.serviceRequests}?page=1&limit=1&status=pending'),
      _openLeads(),
    ]);
    if (!_running) return;
    final next = DispatchCounts(
      sos: (results[0] ?? 0) + (results[1] ?? 0),
      bookings: results[2] ?? counts.value.bookings,
      leads: results[3] ?? counts.value.leads,
    );
    if (results[0] == null && results[1] == null) {
      counts.value = next.copyWith(sos: counts.value.sos);
    } else {
      counts.value = next;
    }
  }

  Future<int?> _total(String url) async {
    final res = await DioHelper.getData(url: url);
    if (res.statusCode != 200 || res.data is! Map) return null;
    final p = (res.data as Map)['pagination'];
    if (p is Map) return (p['total'] as num?)?.toInt();
    final t = (res.data as Map)['total'];
    return t is num ? t.toInt() : null;
  }

  Future<int?> _openLeads() async {
    final res = await DioHelper.getData(
      url: '${EndPoints.leads}?page=1&limit=1&open=true',
    );
    if (res.statusCode != 200 || res.data is! Map) return null;
    final data = res.data as Map;
    final open = data['openCount'];
    if (open is num) return open.toInt();
    final p = data['pagination'];
    if (p is Map) return (p['total'] as num?)?.toInt();
    return null;
  }
}
