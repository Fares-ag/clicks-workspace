import 'dart:async';

import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:socket_io_client/socket_io_client.dart' as sio;

import '../api/auth_session.dart';
import '../api/dio_helper.dart';
import '../config/app_config.dart';
import '../helper/cache_helper.dart';
import '../monitoring/sentry_config.dart';
import '../services/session_sync.dart';
import 'once_per_connection.dart';

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print(msg);
  }
}

class CustomerSocketService {
  static final CustomerSocketService _instance =
      CustomerSocketService._internal();
  factory CustomerSocketService() => _instance;
  CustomerSocketService._internal();

  sio.Socket? _socket;
  String? _customerId;

  void Function(dynamic)? onSosCreated;
  void Function(dynamic)? onSosInCall;
  void Function(dynamic)? onTechnicianAssigned;
  void Function(dynamic)? onTechnicianAccepted;
  void Function(dynamic)? onTechnicianEnRoute;
  void Function(dynamic)? onLocationUpdate;
  void Function(dynamic)? onTechnicianArrived;
  void Function(dynamic)? onJobStarted;
  void Function(dynamic)? onJobCompleted;
  void Function(dynamic)? onPaymentConfirmed;
  void Function(dynamic)? onJobAtGarage;
  void Function(dynamic)? onJobGarageReady;
  void Function(dynamic)? onSosExpired;
  void Function(dynamic)? onSosCancelled;
  void Function(dynamic)? onSosScheduled;
  void Function(dynamic)? onSosClosed;
  void Function(dynamic)? onJobCancelled;
  void Function(dynamic)? onJobReassigning;
  void Function(dynamic)? onJobOnHold;
  void Function(dynamic)? onJobResumed;
  void Function(dynamic)? onSosStillConnecting;
  void Function(dynamic)? onError;

  /// Fires after the socket comes back from a drop (not the first connect).
  /// Events sent while it was down are gone — listeners re-fetch the session
  /// (scenarios 58, 65).
  final StreamController<void> _reconnects = StreamController<void>.broadcast();
  Stream<void> get reconnects => _reconnects.stream;

  /// Fires with the event name when the server says the session moved in a
  /// way no screen listens for: the SOS inspection fee fell due, was paid or
  /// ran out of time. The countdown and "in call" screens know nothing about
  /// the job dispatch just created, so listeners re-fetch the session and let
  /// it choose the screen.
  final StreamController<String> _sessionMoves =
      StreamController<String>.broadcast();
  Stream<String> get sessionMoves => _sessionMoves.stream;

  /// The events that feed [sessionMoves].
  static const List<String> sessionMoveEvents = [
    'inspectionFeeDue',
    'inspectionFeePaid',
    'inspectionFeeExpired',
  ];
  bool _connectedOnce = false;
  final OncePerConnection _registerOnce = OncePerConnection();
  final OncePerConnection _reconnectSignalOnce = OncePerConnection();

  bool get isConnected => _socket?.connected ?? false;

  void connect(String customerId) {
    // Avoid thrashing: rebuilds must not tear down a healthy socket.
    if (_socket != null &&
        isConnected &&
        _customerId == customerId) {
      return;
    }

    _customerId = customerId;
    _authRetries = 0;

    _socket?.dispose();
    _registerOnce.reset();
    _reconnectSignalOnce.reset();
    _socket = sio.io(
      '${AppConfig.socketUrl}/customer',
      sio.OptionBuilder()
          .setTransports(['websocket', 'polling'])
          // Callback-style auth: evaluated on EVERY (re)connect, so a token
          // refreshed after this socket was built is picked up instead of
          // retrying forever with the stale one (scenario 12).
          .setAuthFn((callback) {
            callback({'token': CacheHelper.getAuthToken() ?? ''});
          })
          .enableForceNew()
          .enableReconnection()
          .setReconnectionAttempts(999)
          .setReconnectionDelay(2000)
          .disableAutoConnect()
          .build(),
    );

    _socket!.connect();

    _socket!.onConnect((_) {
      _log('✅ Customer WebSocket Connected');
      _authRetries = 0;
      // onConnect and onReconnect both fire for one reconnect: register and
      // signal once per connection (keyed by socket id), not twice.
      if (_registerOnce.first(_socket!.id)) _socket!.emit('register');
      // A rebuilt socket (reconnect() / token refresh) connects with
      // onConnect, not onReconnect — both mean events may have been missed.
      if (_connectedOnce && _reconnectSignalOnce.first(_socket!.id)) {
        _reconnects.add(null);
      }
      _connectedOnce = true;
    });

    _socket!.onDisconnect((reason) {
      _log('❌ Customer WebSocket Disconnected: $reason');
    });
    _socket!.onConnectError((err) {
      _log('❌ Customer socket connect error: $err');
      final message = err is Map ? err['message']?.toString() : err?.toString();
      if (message == 'ACCOUNT_INACTIVE') {
        // Blocked or deleted: stop reconnecting and show "contact support".
        _handleAccountInactive();
        return;
      }
      if (message == 'TOKEN_REVOKED' || message == 'Unauthorized') {
        // The server refused the handshake token. Refresh once and retry;
        // a middleware rejection does not auto-reconnect.
        _retryWithRefreshedToken();
        return;
      }
      _report('Customer socket connect error', reason: message);
    });
    _socket!.on('accountInactive', (_) => _handleAccountInactive());
    _socket!.onReconnect((_) {
      _log('🔄 Customer WebSocket reconnected');
      if (_registerOnce.first(_socket!.id)) _socket!.emit('register');
      if (_reconnectSignalOnce.first(_socket!.id)) _reconnects.add(null);
    });

    _setupEventListeners();
  }

  int _authRetries = 0;

  /// The server's error code ("SERVICE_REQUEST_ALREADY_ACTIVE"), or its
  /// message when it sent no code.
  static String? _errorCode(dynamic data) {
    if (data is Map) {
      return (data['code'] ?? data['message'] ?? data['error'])?.toString();
    }
    return data?.toString();
  }

  final Map<String, DateTime> _lastReported = {};

  /// Reports a socket problem with its reason. These used to be recorded as
  /// a bare title, so a hundred of them said nothing about the cause. The
  /// same problem is reported once a minute at most: a phone that keeps
  /// retrying on a bad signal would otherwise send one per attempt.
  void _report(String what, {String? reason}) {
    var why = (reason ?? '').trim();
    if (why.isEmpty) why = 'unknown';
    if (why.length > 120) why = why.substring(0, 120);
    final key = '$what|$why';
    final now = DateTime.now();
    final last = _lastReported[key];
    if (last != null && now.difference(last) < const Duration(minutes: 1)) {
      return;
    }
    if (_lastReported.length > 50) _lastReported.clear();
    _lastReported[key] = now;
    SentryConfig.captureException(
      StateError('$what: $why'),
      tags: {'component': 'customer_socket', 'reason': why},
    );
  }

  void _handleAccountInactive() {
    disconnect();
    _customerId = null;
    AuthSession.openAccountInactive();
  }

  Future<void> _retryWithRefreshedToken() async {
    if (_authRetries >= 2) return;
    _authRetries++;
    final ok = await AuthSession.refreshIfNeeded(force: true);
    if (ok && _socket != null && !isConnected) {
      _socket!.connect();
    }
  }

  /// Call when app returns to foreground to ensure socket is alive.
  void ensureConnected() {
    if (_customerId == null) return;
    if (!isConnected) {
      reconnect();
    }
  }

  void _setupEventListeners() {
    _socket!.on('sosCreated', (data) {
      _log('📱 SOS Created: $data');
      onSosCreated?.call(data);
    });

    _socket!.on('sosInCall', (data) {
      _log('📞 SOS In Call: $data');
      onSosInCall?.call(data);
    });

    _socket!.on('technicianAssigned', (data) {
      _log('🔧 Technician Assigned: $data');
      onTechnicianAssigned?.call(data);
    });

    _socket!.on('technicianAccepted', (data) {
      _log('✅ Technician Accepted: $data');
      onTechnicianAccepted?.call(data);
    });

    _socket!.on('technicianEnRoute', (data) {
      _log('🚗 Technician En Route: $data');
      onTechnicianEnRoute?.call(data);
    });

    _socket!.on('locationUpdate', (data) {
      _log('📍 Location Update: $data');
      onLocationUpdate?.call(data);
    });

    _socket!.on('technicianArrived', (data) {
      _log('🎉 Technician Arrived: $data');
      onTechnicianArrived?.call(data);
    });

    _socket!.on('jobStarted', (data) {
      _log('🔧 Job Started: $data');
      onJobStarted?.call(data);
    });

    _socket!.on('jobAtGarage', (data) {
      _log('Garage Car at garage: $data');
      onJobAtGarage?.call(data);
    });

    _socket!.on('jobGarageReady', (data) {
      _log('Garage Ready for drop-off: $data');
      onJobGarageReady?.call(data);
    });

    _socket!.on('jobCompleted', (data) {
      _log('💰 Job Completed & Paid: $data');
      onJobCompleted?.call(data);
    });

    _socket!.on('paymentConfirmed', (data) {
      _log('💳 Payment Confirmed: $data');
      onPaymentConfirmed?.call(data);
    });

    _socket!.on('sosExpired', (data) {
      _log('⏰ SOS Expired: $data');
      onSosExpired?.call(data);
    });

    _socket!.on('sosCancelled', (data) {
      _log('❌ SOS Cancelled: $data');
      onSosCancelled?.call(data);
    });

    _socket!.on('sosScheduled', (data) {
      _log('📅 SOS Scheduled: $data');
      onSosScheduled?.call(data);
    });

    _socket!.on('sosClosed', (data) {
      _log('🗂️ SOS Closed: $data');
      onSosClosed?.call(data);
    });

    _socket!.on('jobCancelled', (data) {
      _log('❌ Job Cancelled: $data');
      onJobCancelled?.call(data);
    });

    _socket!.on('jobReassigning', (data) {
      _log('🔁 Job Reassigning: $data');
      onJobReassigning?.call(data);
    });

    _socket!.on('jobOnHold', (data) {
      _log('⏸️ Job On Hold: $data');
      onJobOnHold?.call(data);
    });

    _socket!.on('jobResumed', (data) {
      _log('▶️ Job Resumed: $data');
      onJobResumed?.call(data);
    });

    for (final event in sessionMoveEvents) {
      _socket!.on(event, (data) {
        _log('💳 $event: $data');
        _sessionMoves.add(event);
      });
    }

    // Our team offered a free inspection (or a new time for it): Home
    // shows the card as soon as its session is reloaded.
    _socket!.on('inspectionProposed', (data) {
      _log('🗓️ Free inspection offered: $data');
      SessionSync.instance.resync(reason: 'inspection', force: true);
    });

    _socket!.on('sosStillConnecting', (data) {
      _log('📞 SOS still connecting: $data');
      onSosStillConnecting?.call(data);
    });

    _socket!.on('error', (data) {
      _log('❌ Socket Error: $data');
      _report('Customer socket error', reason: _errorCode(data));
      onError?.call(data);
    });
    _socket!.on('sosError', (data) {
      _log('❌ SOS Error: $data');
      _report('Customer SOS socket error', reason: _errorCode(data));
      onError?.call(data);
    });
  }

  /// Emits `createSOS` and waits for the server's acknowledgement.
  ///
  /// Returns the ack map (`ok`, `sos_id`, `code`, ...) or null when no ack
  /// arrived within [timeout] / the socket is down. A null result does NOT
  /// mean the SOS failed — the server may have saved it just before the
  /// connection dropped — so the caller must re-check the session.
  /// [clientRequestId] makes a retry of the same tap idempotent server-side.
  Future<Map<String, dynamic>?> createSOS({
    String? customerVehicleId,
    required double latitude,
    required double longitude,
    String? serviceType,
    bool skipVehicle = false,
    required String clientRequestId,
    double? accuracyM,
    DateTime? fixTime,
    String? locationSource,
    String? source,
    Duration timeout = const Duration(seconds: 10),
  }) async {
    if (_socket == null || !isConnected) {
      _log('❌ Socket not connected — cannot send createSOS');
      return null;
    }

    final payload = <String, dynamic>{
      'customer_id': _customerId,
      'latitude': latitude,
      'longitude': longitude,
      'skip_vehicle': skipVehicle,
      'client_request_id': clientRequestId,
      if (accuracyM != null) 'accuracy_m': accuracyM,
      if (fixTime != null) 'fix_time': fixTime.toUtc().toIso8601String(),
      if (locationSource != null) 'location_source': locationSource,
      if (source != null) 'source': source,
    };

    if (!skipVehicle &&
        customerVehicleId != null &&
        customerVehicleId.trim().isNotEmpty) {
      payload['customer_vehicle_id'] = customerVehicleId.trim();
    }

    if (serviceType != null && serviceType.trim().isNotEmpty) {
      payload['service_type'] = serviceType.trim();
    }

    final completer = Completer<Map<String, dynamic>?>();
    _socket!.emitWithAck('createSOS', payload, ack: (dynamic response) {
      if (completer.isCompleted) return;
      final data = response is List && response.isNotEmpty
          ? response.first
          : response;
      completer.complete(
        data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{},
      );
    });
    _log('🚨 createSOS emitted (request $clientRequestId, service $serviceType)');
    try {
      return await completer.future.timeout(timeout);
    } on TimeoutException {
      _log('⏱️ createSOS ack timed out after ${timeout.inSeconds}s');
      return null;
    }
  }

  void reconnect() {
    if (_customerId == null) {
      _log('❌ Cannot reconnect: no customer ID');
      return;
    }
    _log('🔄 Reconnecting socket for customer $_customerId');
    disconnect();
    connect(_customerId!);
  }

  /// Emits `cancelSOS` and waits for the server's answer.
  ///
  /// Returns the answer (`ok`, `code`, ...) or null when none arrived: the
  /// socket is down, the id or reason is missing, or the server stayed
  /// silent for [timeout]. Null does NOT mean the SOS is cancelled, and it
  /// does not mean it is not: the caller asks again over HTTP.
  Future<Map<String, dynamic>?> cancelSOS(
    String? sosId, {
    String? reason,
    Duration timeout = const Duration(seconds: 6),
  }) async {
    if (_socket == null || !isConnected || sosId == null || sosId.isEmpty) {
      _log('❌ cancelSOS not sent — connected=$isConnected sos_id=$sosId');
      return null;
    }
    final trimmed = reason?.trim();
    if (trimmed == null || trimmed.isEmpty) {
      _log('❌ cancelSOS not sent — reason is required');
      return null;
    }
    final completer = Completer<Map<String, dynamic>?>();
    _socket!.emitWithAck('cancelSOS', {
      'sos_id': sosId,
      'reason': trimmed,
    }, ack: (dynamic response) {
      if (completer.isCompleted) return;
      final data = response is List && response.isNotEmpty
          ? response.first
          : response;
      completer.complete(
        data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{},
      );
    });
    _log('❌ cancelSOS emitted: $sosId reason=$trimmed');
    try {
      return await completer.future.timeout(timeout);
    } on TimeoutException {
      _log('⏱️ cancelSOS got no answer in ${timeout.inSeconds}s');
      return null;
    }
  }

  void disconnect() {
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
    _log('🔌 Socket disconnected');
  }
}

/// The session endpoint answered with a non-2xx status.
class SessionFetchException implements Exception {
  final int statusCode;
  final String? code;
  const SessionFetchException(this.statusCode, this.code);

  bool get isUnauthorized => statusCode == 401;
  bool get isAccountInactive => statusCode == 403 && code == 'ACCOUNT_INACTIVE';

  @override
  String toString() => 'SessionFetchException($statusCode, $code)';
}

class SessionService {
  /// Throws [SessionFetchException] on any non-2xx answer (scenario 67): a
  /// `{error: "buffering timed out"}` body used to be returned as if it were
  /// an empty session, so splash routed a customer with a technician on the
  /// way to an empty Home and they raised a second SOS.
  static Future<Map<String, dynamic>> getCustomerSession() async {
    try {
      final response = await DioHelper.getData(
        url: '/api/jobs/customer/session',
      );
      final status = response.statusCode ?? 0;
      final data = response.data;
      if (status < 200 || status >= 300 || data is! Map) {
        throw SessionFetchException(status, DioHelper.errorCode(response));
      }
      final session = Map<String, dynamic>.from(data);
      await AuthSession.rememberSession(session);
      return session;
    } catch (e, st) {
      _log('❌ SessionService.getCustomerSession error: $e');
      SentryConfig.captureException(
        e,
        stackTrace: st,
        tags: const {'component': 'customer_session'},
      );
      rethrow;
    }
  }

  /// One job by id: `{job, pricing, cancel_policy}`, or null on any failure.
  /// Used where the screen must follow ITS job (two live jobs, scenario 62)
  /// rather than "the" active job.
  static Future<Map<String, dynamic>?> getJob(String jobId) async {
    if (jobId.isEmpty) return null;
    try {
      final response = await DioHelper.getData(url: '/api/jobs/$jobId');
      final status = response.statusCode ?? 0;
      final data = response.data;
      if (status < 200 || status >= 300 || data is! Map) return null;
      return Map<String, dynamic>.from(data);
    } catch (e) {
      _log('❌ SessionService.getJob error: $e');
      return null;
    }
  }

  /// Records that the "rate your service" prompt was shown (asked once).
  static Future<void> markRatingPrompted(String jobId) async {
    if (jobId.isEmpty) return;
    try {
      await DioHelper.postData(
        url: '/api/jobs/$jobId/rating-prompted',
        data: const {},
        auth: true,
      );
    } catch (e) {
      _log('❌ SessionService.markRatingPrompted error: $e');
    }
  }

  static Future<Map<String, dynamic>?> getCustomerActiveJob() async {
    try {
      final response = await DioHelper.getData(
        url: '/api/jobs/customer/active',
      );
      return response.data;
    } catch (e, st) {
      _log('❌ SessionService.getCustomerActiveJob error: $e');
      SentryConfig.captureException(
        e,
        stackTrace: st,
        tags: const {'component': 'customer_session'},
      );
      return null;
    }
  }

  static Future<Map<String, dynamic>?> getCustomerActiveSos() async {
    try {
      final response = await DioHelper.getData(
        url: '/api/jobs/customer/active-sos',
      );
      return response.data;
    } catch (e, st) {
      _log('❌ SessionService.getCustomerActiveSos error: $e');
      SentryConfig.captureException(
        e,
        stackTrace: st,
        tags: const {'component': 'customer_session'},
      );
      return null;
    }
  }
}
