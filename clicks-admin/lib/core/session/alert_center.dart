import 'dart:async';

import 'package:flutter/foundation.dart';

import '../notifications/admin_notification_service.dart';
import '../socket/admin_socket_service.dart';

/// Pop-ups waiting for the dispatcher, shown over every screen.
///
/// - An SOS (new, escalated or released) goes ahead of everything else.
/// - The same record never shows twice; a newer event replaces the older one.
/// - An SOS keeps ringing every 30 seconds until it is opened or dismissed,
///   as on the website since 28 Nov.
/// - When the app is in the background each alert also goes to the phone's
///   notification shade.
class AlertCenter {
  AlertCenter._();
  static final AlertCenter instance = AlertCenter._();

  final queue = ValueNotifier<List<AdminSocketEvent>>(const []);
  StreamSubscription? _sub;
  StreamSubscription? _handledSub;
  Timer? _ring;

  void start() {
    _sub ??= AdminSocketService.instance.notifications.listen(add);
    // Taken, answered or cancelled elsewhere: stop showing and ringing it.
    _handledSub ??= AdminSocketService.instance.handled.listen(resolve);
  }

  void stop() {
    _sub?.cancel();
    _sub = null;
    _handledSub?.cancel();
    _handledSub = null;
    _ring?.cancel();
    _ring = null;
    queue.value = const [];
  }

  @visibleForTesting
  static List<AdminSocketEvent> enqueue(
    List<AdminSocketEvent> current,
    AdminSocketEvent event,
  ) {
    final next =
        current
            .where(
              (e) =>
                  !(e.id.isNotEmpty &&
                      e.id == event.id &&
                      e.isSos == event.isSos),
            )
            .toList();
    if (event.isSos) {
      final firstNonSos = next.indexWhere((e) => !e.isSos);
      next.insert(firstNonSos == -1 ? next.length : firstNonSos, event);
    } else {
      next.add(event);
    }
    return next;
  }

  void add(AdminSocketEvent event) {
    queue.value = enqueue(queue.value, event);
    if (!AdminNotificationService.instance.isForeground || event.isSos) {
      _shade(event);
    }
    _syncRing();
  }

  /// Remove one record's pop-up (handled here or elsewhere).
  void resolve(String id) {
    queue.value = queue.value.where((e) => e.id != id).toList();
    _syncRing();
  }

  void dismissFirst() {
    if (queue.value.isEmpty) return;
    queue.value = queue.value.sublist(1);
    _syncRing();
  }

  void _syncRing() {
    final hasSos = queue.value.any((e) => e.isSos);
    if (!hasSos) {
      _ring?.cancel();
      _ring = null;
      return;
    }
    _ring ??= Timer.periodic(const Duration(seconds: 30), (_) {
      final first = queue.value.where((e) => e.isSos).firstOrNull;
      if (first == null) {
        _ring?.cancel();
        _ring = null;
        return;
      }
      _shade(first, reminder: true);
    });
  }

  void _shade(AdminSocketEvent event, {bool reminder = false}) {
    AdminNotificationService.instance.showLocal(
      title:
          reminder ? 'Still waiting: ${alertTitle(event)}' : alertTitle(event),
      body: alertBody(event),
      payload: alertPayload(event),
      urgent: event.isSos,
      tag: event.id.isEmpty ? null : '${event.type.name}:${event.id}',
    );
  }

  static String alertTitle(AdminSocketEvent e) {
    switch (e.type) {
      case AdminNotificationType.sos:
        return 'New SOS';
      case AdminNotificationType.sosEscalated:
        return 'SOS waiting too long';
      case AdminNotificationType.sosReleased:
        return 'SOS released, needs a dispatcher';
      case AdminNotificationType.serviceRequest:
        return 'New booking';
      case AdminNotificationType.businessLead:
        return 'New business lead';
      case AdminNotificationType.businessJob:
        return 'New business job';
      case AdminNotificationType.technicianJob:
        return 'Technician added a job';
      case AdminNotificationType.holdRequest:
        return 'Technician asks to put a job on hold';
      case AdminNotificationType.jobHandBack:
        return 'Technician handed a job back';
    }
  }

  static String alertBody(AdminSocketEvent e) {
    final d = e.data;
    final parts = <String>[];
    final customer = d['customer'];
    String name = '';
    if (customer is Map) {
      name =
          (customer['name'] ??
                  '${customer['firstName'] ?? ''} ${customer['lastName'] ?? ''}')
              .toString()
              .trim();
    }
    if (name.isEmpty) {
      name =
          (d['customerName'] ?? d['clientName'] ?? d['customer_name'] ?? '')
              .toString()
              .trim();
    }
    if (name.isNotEmpty) parts.add(name);
    final what =
        (d['service_type'] ?? d['jobType'] ?? d['job_type'] ?? '')
            .toString()
            .trim();
    if (what.isNotEmpty) parts.add(what);
    final tech =
        (d['technicianName'] ?? d['technician_name'] ?? '').toString().trim();
    if (tech.isNotEmpty) parts.add(tech);
    final level = d['escalation_level'] ?? d['level'];
    if (e.type == AdminNotificationType.sosEscalated && level != null) {
      parts.add('Level $level');
    }
    return parts.isEmpty ? 'Tap to open' : parts.join(' · ');
  }

  /// Payload carried by the phone notification, read back when tapped.
  static String alertPayload(AdminSocketEvent e) =>
      '${e.type.name}|${e.id}|'
      '${(e.data['lead_id'] ?? '').toString()}';
}
