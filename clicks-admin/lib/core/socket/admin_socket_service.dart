import 'dart:async';

import 'package:flutter/foundation.dart' show kDebugMode, visibleForTesting;
import 'package:socket_io_client/socket_io_client.dart' as sio;

import '../auth/staff_countries.dart';
import '../config/app_config.dart';
import '../api/dio_helper.dart';
import '../api/end_points.dart';
import '../helper/cache_helper.dart';

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print('[AdminSocket] $msg');
  }
}

enum AdminNotificationType {
  sos,
  sosEscalated,
  sosReleased,
  serviceRequest,
  businessLead,
  businessJob,
  technicianJob,
  holdRequest,
  jobHandBack,
}

class AdminSocketEvent {
  AdminSocketEvent({required this.type, required this.data, required this.id});

  final AdminNotificationType type;
  final Map<String, dynamic> data;
  final String id;

  bool get isSos =>
      type == AdminNotificationType.sos ||
      type == AdminNotificationType.sosEscalated ||
      type == AdminNotificationType.sosReleased;
}

/// What changed on the server, so open screens can reload.
enum AdminTopic { sos, serviceRequests, leads, jobs, supportTickets }

class AdminTopicChange {
  const AdminTopicChange(this.topic, [this.id, this.data = const {}]);
  final AdminTopic topic;

  /// The record that changed, when the event names one.
  final String? id;
  final Map<String, dynamic> data;
}

/// Socket.IO client for the `/admin` namespace.
///
/// The old client had one callback slot per event, which each screen
/// overwrote and then cleared when it closed, so live updates stopped after
/// the first change of screen (21 Nov QA). Now:
/// - the connection belongs to the signed-in session, not to a screen;
/// - every event is a broadcast stream any number of screens can listen to;
/// - after a dropped connection comes back, [reconnects] fires so screens
///   re-read what they missed.
class AdminSocketService {
  AdminSocketService._();
  static final AdminSocketService instance = AdminSocketService._();

  sio.Socket? _socket;
  String? _boundToken;

  /// The country the connection was opened for (null: the home country).
  String? _boundCountry;
  String? _adminId;
  bool _liveMapJoined = false;
  bool _everConnected = false;

  final _notifications = StreamController<AdminSocketEvent>.broadcast();
  final _changes = StreamController<AdminTopicChange>.broadcast();
  final _reconnects = StreamController<void>.broadcast();
  final _infos = StreamController<String>.broadcast();
  final _connection = StreamController<bool>.broadcast();
  final _liveMap = StreamController<LiveMapSocketEvent>.broadcast();
  final _handled = StreamController<String>.broadcast();
  DateTime? _lastRenew;

  /// New things for the dispatcher to act on (pop-ups and alerts).
  Stream<AdminSocketEvent> get notifications => _notifications.stream;

  /// Something changed: reload lists / the open record.
  Stream<AdminTopicChange> get changes => _changes.stream;

  /// The connection came back after a drop: re-read everything.
  Stream<void> get reconnects => _reconnects.stream;

  /// Short messages for a snack bar.
  Stream<String> get infos => _infos.stream;

  /// true when connected.
  Stream<bool> get connection => _connection.stream;

  Stream<LiveMapSocketEvent> get liveMap => _liveMap.stream;

  /// An SOS, booking or hold request no longer needs this dispatcher (taken,
  /// answered, cancelled): its pop-up and repeating alarm can stop.
  Stream<String> get handled => _handled.stream;

  bool get isConnected => _socket?.connected ?? false;

  static String notificationId(AdminNotificationType type, Map data) {
    switch (type) {
      case AdminNotificationType.sos:
      case AdminNotificationType.sosEscalated:
      case AdminNotificationType.sosReleased:
        return _str(data['sos_id'] ?? data['id'] ?? data['_id']);
      case AdminNotificationType.businessLead:
        return _str(data['lead_id'] ?? data['id'] ?? data['_id']);
      case AdminNotificationType.businessJob:
      case AdminNotificationType.technicianJob:
      case AdminNotificationType.holdRequest:
      case AdminNotificationType.jobHandBack:
        return _str(
          data['job_id'] ?? data['jobId'] ?? data['id'] ?? data['_id'],
        );
      case AdminNotificationType.serviceRequest:
        return _str(data['service_request_id'] ?? data['id'] ?? data['_id']);
    }
  }

  static String _str(dynamic v) => v?.toString() ?? '';

  /// What the server is told at the handshake: the token, and the chosen
  /// country for a login in several (the same rule as X-Country on REST).
  @visibleForTesting
  static Map<String, dynamic> handshakeAuth(String token, String? country) => {
    'token': token,
    if (country != null && country.isNotEmpty) 'country': country,
  };

  void connect({required String adminId}) {
    final token = CacheHelper.getAuthToken() ?? '';
    final country = StaffCountries.requestCode();
    _adminId = adminId;
    if (token.isEmpty) return;

    // Same token and country: keep the connection. A new country always
    // opens a new one (the server puts the socket in one country's rooms).
    if (_socket != null && _boundToken == token && _boundCountry == country) {
      if (!isConnected) _socket!.connect();
      return;
    }
    if (_socket != null) _teardown();

    _boundToken = token;
    _boundCountry = country;
    _everConnected = false;
    _socket = sio.io(
      '${AppConfig.socketUrl}/admin',
      sio.OptionBuilder()
          .setTransports(['websocket', 'polling'])
          .setAuth(handshakeAuth(token, country))
          .enableForceNew()
          .enableReconnection()
          .setReconnectionAttempts(double.maxFinite.toInt())
          .setReconnectionDelay(1000)
          .setReconnectionDelayMax(10000)
          .disableAutoConnect()
          .build(),
    );
    _bindListeners(_socket!);
    _socket!.connect();
  }

  /// The access token was renewed (or the country changed): reconnect if
  /// either differs from the open connection's.
  void refreshAuth() {
    final id = _adminId;
    if (id == null) return;
    final token = CacheHelper.getAuthToken() ?? '';
    if (token.isEmpty) return;
    if (token != _boundToken ||
        StaffCountries.requestCode() != _boundCountry) {
      connect(adminId: id);
    }
  }

  void _bindListeners(sio.Socket s) {
    s.onConnect((_) {
      _log('connected');
      final id = _adminId;
      if (id != null && id.isNotEmpty) s.emit('register', id);
      if (_liveMapJoined) s.emit('joinLiveMap');
      _connection.add(true);
      if (_everConnected) _reconnects.add(null);
      _everConnected = true;
    });

    s.onDisconnect((_) {
      _log('disconnected');
      _connection.add(false);
    });

    s.onConnectError((err) {
      _log('connect error: $err');
      _connection.add(false);
      // The chosen country is no longer this login's: the app asks again
      // (DioHelper.onCountryNotAllowed) and the session reconnects.
      if ('$err'.contains('COUNTRY_NOT_ALLOWED')) {
        Future.microtask(DioHelper.countryNotAllowed);
        return;
      }
      // An expired token is refused at the handshake ("Unauthorized"). The
      // socket cannot renew it, so ask the API once (that renews the token
      // through the refresh token) and reconnect with the new one.
      final token = CacheHelper.getAuthToken() ?? '';
      if (token.isNotEmpty && token != _boundToken && _adminId != null) {
        Future.microtask(() => connect(adminId: _adminId!));
      } else if ('$err'.contains('Unauthorized')) {
        _renewTokenThrottled();
      }
    });

    // Event names are the ones the technician API sends to /admin
    // (clicks-customer-tech-api/src/services/sosSocketService.js).

    // --- SOS ---------------------------------------------------------------
    s.on('newSOSRequest', (raw) {
      final data = _asMap(raw);
      _notify(AdminNotificationType.sos, data);
      _change(AdminTopic.sos, data);
    });
    s.on('sosEscalated', (raw) {
      final data = _asMap(raw);
      _notify(AdminNotificationType.sosEscalated, data);
      _change(AdminTopic.sos, data);
    });
    s.on('sosClaimReleased', (raw) {
      final data = _asMap(raw);
      _notify(AdminNotificationType.sosReleased, data);
      _change(AdminTopic.sos, data);
    });
    s.on('sosClaimed', (raw) {
      final data = _asMap(raw);
      final myId = _adminId ?? '';
      final by = _str(data['admin_id'] ?? data['claimed_by']);
      if (myId.isNotEmpty && by.isNotEmpty && by != myId) {
        _infos.add('An SOS was taken by another dispatcher');
      }
      // Someone is on it: the pop-up on the other phones can go.
      _handledId(_str(data['sos_id']));
      _change(AdminTopic.sos, data);
    });
    for (final e in const ['sosHandled', 'sosExpired', 'sosCancelled']) {
      s.on(e, (raw) {
        final data = _asMap(raw);
        _handledId(_str(data['sos_id'] ?? data['id']));
        _change(AdminTopic.sos, data);
        if (data['job_id'] != null) _change(AdminTopic.jobs, data);
      });
    }

    // --- Bookings and leads -------------------------------------------------
    s.on('newServiceRequest', (raw) {
      final data = _asMap(raw);
      _notify(AdminNotificationType.serviceRequest, data);
      _change(AdminTopic.serviceRequests, data);
      _change(AdminTopic.leads, data);
    });
    s.on('serviceRequestCancelled', (raw) {
      final data = _asMap(raw);
      _handledId(_str(data['service_request_id'] ?? data['id']));
      _change(AdminTopic.serviceRequests, data);
      _change(AdminTopic.leads, data);
    });
    s.on('newBusinessLead', (raw) {
      final data = _asMap(raw);
      _notify(AdminNotificationType.businessLead, data);
      _change(AdminTopic.leads, data);
    });

    // --- Support tickets ----------------------------------------------------
    s.on('newSupportTicket', (raw) {
      _change(AdminTopic.supportTickets, _asMap(raw));
    });

    // --- Jobs ---------------------------------------------------------------
    s.on('newBusinessJob', (raw) {
      final data = _asMap(raw);
      final type =
          data['lead_id'] != null
              ? AdminNotificationType.businessLead
              : AdminNotificationType.businessJob;
      _notify(type, data);
      _change(AdminTopic.leads, data);
      _change(AdminTopic.jobs, data);
    });
    s.on('newTechnicianJob', (raw) {
      final data = _asMap(raw);
      _notify(AdminNotificationType.technicianJob, data);
      _change(AdminTopic.jobs, data);
    });
    s.on('holdRequestPending', (raw) {
      final data = _asMap(raw);
      _notify(AdminNotificationType.holdRequest, data);
      _change(AdminTopic.jobs, data);
    });
    s.on('holdRequestResolved', (raw) {
      final data = _asMap(raw);
      _handledId(_str(data['job_id']));
      _change(AdminTopic.jobs, data);
    });
    // A technician gave the job back (declined, or let it go): it needs a
    // new technician.
    s.on('jobNeedsRedispatch', (raw) {
      final data = _asMap(raw);
      _notify(AdminNotificationType.jobHandBack, data);
      _change(AdminTopic.jobs, data);
    });
    s.on('jobStatusUpdated', (raw) {
      final data = _asMap(raw);
      _change(AdminTopic.jobs, data);
    });

    s.on('error', (raw) {
      final data = _asMap(raw);
      final code = data['code']?.toString() ?? '';
      if (code == 'SOS_ALREADY_CLAIMED') {
        _infos.add('That SOS was already taken by another dispatcher');
      } else if (code == 'SOS_UNAVAILABLE') {
        _infos.add('That SOS is no longer open');
      }
      _change(AdminTopic.sos, data);
    });

    // --- Live map -----------------------------------------------------------
    s.on(
      'technicianLocationBatch',
      (raw) => _liveMap.add(LiveMapSocketEvent(LiveMapEventKind.batch, raw)),
    );
    s.on(
      'technicianLocationUpdate',
      (raw) => _liveMap.add(LiveMapSocketEvent(LiveMapEventKind.update, raw)),
    );
    s.on(
      'technicianLocationStale',
      (raw) => _liveMap.add(LiveMapSocketEvent(LiveMapEventKind.stale, raw)),
    );
    s.on(
      'technicianOnline',
      (raw) => _liveMap.add(LiveMapSocketEvent(LiveMapEventKind.online, raw)),
    );
    s.on(
      'technicianOffline',
      (raw) => _liveMap.add(LiveMapSocketEvent(LiveMapEventKind.offline, raw)),
    );
  }

  void joinLiveMap() {
    _liveMapJoined = true;
    _socket?.emit('joinLiveMap');
  }

  void leaveLiveMap() {
    _liveMapJoined = false;
    _socket?.emit('leaveLiveMap');
  }

  void emitSosAccepted({required String sosId, required String customerId}) {
    _socket?.emit('sosAccepted', {'sos_id': sosId, 'customer_id': customerId});
  }

  /// After a booking is declined or a hold request decided, as the website
  /// does: the server checks the record and closes the same popup on every
  /// other dispatcher's screen. [kind] is 'service_request' or 'hold_request'.
  void emitAdminHandled({required String kind, required String id}) {
    _socket?.emit('adminHandled', {'kind': kind, 'id': id});
  }

  void _notify(AdminNotificationType type, Map<String, dynamic> data) {
    _notifications.add(
      AdminSocketEvent(type: type, data: data, id: notificationId(type, data)),
    );
  }

  void _handledId(String id) {
    if (id.isNotEmpty) _handled.add(id);
  }

  /// Renews the access token through an ordinary API call (DioHelper renews
  /// on a refused token), then reconnects. At most once every 30 seconds.
  void _renewTokenThrottled() {
    final now = DateTime.now();
    if (_lastRenew != null &&
        now.difference(_lastRenew!) < const Duration(seconds: 30)) {
      return;
    }
    _lastRenew = now;
    Future(() async {
      await DioHelper.getData(url: EndPoints.me);
      refreshAuth();
    });
  }

  void _change(AdminTopic topic, Map<String, dynamic> data) {
    final id = _str(
      data['job_id'] ??
          data['jobId'] ??
          data['sos_id'] ??
          data['lead_id'] ??
          data['service_request_id'] ??
          data['_id'] ??
          data['id'],
    );
    _changes.add(AdminTopicChange(topic, id.isEmpty ? null : id, data));
  }

  /// Lets the session nudge every open list (after the app comes back to the
  /// front, or after a missed push).
  void broadcastChange(AdminTopic topic) =>
      _changes.add(AdminTopicChange(topic));

  Map<String, dynamic> _asMap(dynamic raw) {
    if (raw is Map) {
      return raw.map((k, v) => MapEntry(k.toString(), v));
    }
    if (raw is List && raw.isNotEmpty && raw.first is Map) {
      return (raw.first as Map).map((k, v) => MapEntry(k.toString(), v));
    }
    return {};
  }

  void _teardown() {
    _socket?.clearListeners();
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
    _boundToken = null;
    _boundCountry = null;
  }

  /// Sign-out only.
  void disconnect() {
    _teardown();
    _adminId = null;
    _liveMapJoined = false;
    _everConnected = false;
    _connection.add(false);
  }
}

enum LiveMapEventKind { batch, update, stale, online, offline }

class LiveMapSocketEvent {
  const LiveMapSocketEvent(this.kind, this.raw);
  final LiveMapEventKind kind;
  final dynamic raw;
}
