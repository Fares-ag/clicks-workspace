import 'package:flutter/foundation.dart' show kDebugMode;
import 'package:socket_io_client/socket_io_client.dart' as sio;

import '../config/app_config.dart';
import '../config/product_rules.dart';
import '../helper/cache_helper.dart';
import '../monitoring/request_failures.dart';
import '../monitoring/sentry_config.dart';

void _log(String msg) {
  if (kDebugMode) {
    // ignore: avoid_print
    print(msg);
  }
}

/// WebSocket service for the technician's `/technician` namespace.
///
/// Event names match [clicks-customer-tech-api] `sosSocketService.js`.
/// Handoff docs that say `jobAssigned` are wrong for this backend — canonical
/// emit is [ProductRules.socketNewJobAssigned]; we also listen to the alias.
class TechnicianSocketService {
  static final TechnicianSocketService _instance =
      TechnicianSocketService._internal();
  factory TechnicianSocketService() => _instance;
  TechnicianSocketService._internal();

  sio.Socket? _socket;
  String? _boundToken;
  bool _listenersBound = false;

  /// Reconnection keeps trying at 2 s apart, so report a connect failure at
  /// most once per outage instead of once per attempt. Cleared on reconnect.
  bool _connectErrorReported = false;
  final ReportThrottle _refusalReports = ReportThrottle();

  void Function(dynamic)? onNewJobAssigned;
  void Function(dynamic)? onEnRouteConfirmed;
  void Function(dynamic)? onArrivedConfirmed;
  void Function(dynamic)? onJobStartedConfirmed;
  void Function(dynamic)? onPaymentConfirmed;
  void Function(dynamic)? onJobCancelled;
  void Function(dynamic)? onJobReassigned;

  /// The office changed a job this technician holds (a hold approved or
  /// refused, a job taken off hold): read the jobs again now.
  void Function(dynamic)? onJobUpdated;

  /// Finance approved, sent or refused one of this technician's money
  /// requests: `{ request_id, status }`.
  void Function(dynamic)? onMoneyRequestUpdated;

  /// A package this technician sold was paid, ran out, or finance answered
  /// its Fawran transfer: `{ sale_id, event, status }`.
  void Function(dynamic)? onPackageSaleUpdated;

  /// Finance's news about the papers of a job or a van receipt.
  void Function(dynamic)? onJobPapersUpdated;

  /// HR or finance answered a salary advance, or the money was sent.
  void Function(dynamic)? onSalaryAdvanceUpdated;
  void Function(dynamic)? onError;
  void Function()? onConnected;
  void Function()? onDisconnected;

  bool get isConnected => _socket?.connected ?? false;

  void connect() {
    final token = CacheHelper.getAuthToken() ?? '';

    // Avoid thrashing: rebuilds must not tear down a healthy socket.
    if (_socket != null && isConnected && _boundToken == token) {
      return;
    }

    if (_socket != null && _boundToken != token) {
      disconnect();
    }

    if (_socket != null) {
      if (!isConnected) {
        _socket!.connect();
      }
      return;
    }

    _boundToken = token;
    _listenersBound = false;
    _socket = sio.io(
      '${AppConfig.socketUrl}/technician',
      sio.OptionBuilder()
          .setTransports(['websocket', 'polling'])
          .setAuth({'token': token})
          .enableForceNew()
          .enableReconnection()
          // Never give up: after a long outage in the background nothing else
          // would bring the technician back Online.
          .setReconnectionAttempts(double.infinity)
          .setReconnectionDelay(2000)
          .disableAutoConnect()
          .build(),
    );

    _bindConnectionHandlers();
    _setupEventListeners();
    _socket!.connect();
  }

  void _bindConnectionHandlers() {
    if (_listenersBound || _socket == null) return;
    _listenersBound = true;

    _socket!.onConnect((_) {
      _log('✅ Technician WebSocket Connected');
      _onSocketReady();
    });

    // "connect" also fires after every automatic reconnect, so this only
    // logs. Calling _onSocketReady here too sent two registers, two session
    // reads and two positions on every reconnect.
    _socket!.onReconnect((_) {
      _log('🔄 Technician WebSocket reconnected');
    });

    _socket!.onDisconnect((reason) {
      _log('❌ Technician WebSocket Disconnected: $reason');
      onDisconnected?.call();
    });

    _socket!.onConnectError((err) {
      _log('❌ Technician socket connect error: $err');
      // Only the server saying no (Unauthorized, TOKEN_REVOKED...) is worth
      // a report. A connection that never reached the server (no signal, a
      // sleeping app cut off the network) retries by itself.
      final refusal = socketRefusalReason(err);
      if (refusal != null && _refusalReports.shouldReport(refusal)) {
        SentryConfig.captureException(
          StateError('Technician socket refused ($refusal)'),
          tags: {'component': 'technician_socket', 'reason': refusal},
        );
      }
      if (_connectErrorReported) return;
      _connectErrorReported = true;
      onError?.call({'message': 'Socket connection failed'});
    });
  }

  /// Server maps technician id from JWT on every connect/reconnect.
  void _onSocketReady() {
    _connectErrorReported = false;
    _socket?.emit('register', {'lifecycle': true});
    onConnected?.call();
  }

  void emitAppLifecycle(String state) {
    if (_socket == null || !isConnected) return;
    _socket!.emit('appLifecycle', {'state': state});
  }

  /// Call when app returns to foreground to ensure socket is alive.
  void ensureConnected() {
    if (!isConnected) {
      reconnect();
    }
  }

  void _setupEventListeners() {
    void handleAssigned(dynamic data) {
      final jobId = data is Map
          ? (data['job_id'] ?? data['_id'])?.toString()
          : null;
      _log('🆕 New Job Assigned${jobId != null ? ' id=$jobId' : ''}');
      onNewJobAssigned?.call(data);
    }

    void logJobEvent(String label, dynamic data) {
      final jobId = data is Map
          ? (data['job_id'] ?? data['_id'])?.toString()
          : null;
      _log('$label${jobId != null ? ' id=$jobId' : ''}');
    }

    _socket!.on(ProductRules.socketNewJobAssigned, handleAssigned);
    // Handoff alias — tech-api currently emits newJobAssigned only.
    _socket!.on(ProductRules.socketNewJobAssignedAlias, handleAssigned);

    _socket!.on('enRouteConfirmed', (data) {
      logJobEvent('🚗 En Route Confirmed', data);
      onEnRouteConfirmed?.call(data);
    });

    _socket!.on('arrivedConfirmed', (data) {
      logJobEvent('🎉 Arrived Confirmed', data);
      onArrivedConfirmed?.call(data);
    });

    _socket!.on('jobStartedConfirmed', (data) {
      logJobEvent('🔧 Job Started Confirmed', data);
      onJobStartedConfirmed?.call(data);
    });

    _socket!.on('paymentConfirmed', (data) {
      logJobEvent('💰 Payment Confirmed', data);
      onPaymentConfirmed?.call(data);
    });

    _socket!.on('jobCancelled', (data) {
      logJobEvent('❌ Job Cancelled', data);
      onJobCancelled?.call(data);
    });

    // Forward-compatible: not emitted by current tech-api, but handoff expects it.
    _socket!.on('jobReassigned', (data) {
      logJobEvent('♻️ Job Reassigned', data);
      onJobReassigned?.call(data);
    });

    _socket!.on('jobUpdated', (data) {
      logJobEvent('📝 Job Updated', data);
      onJobUpdated?.call(data);
    });

    _socket!.on('moneyRequestUpdated', (data) {
      logJobEvent('💵 Money Request Updated', data);
      onMoneyRequestUpdated?.call(data);
    });

    _socket!.on('packageSaleUpdated', (data) {
      logJobEvent('📦 Package Sale Updated', data);
      onPackageSaleUpdated?.call(data);
    });

    _socket!.on('jobPapersUpdated', (data) {
      logJobEvent('🧾 Job Papers Updated', data);
      onJobPapersUpdated?.call(data);
    });

    _socket!.on('salaryAdvanceUpdated', (data) {
      logJobEvent('💵 Salary Advance Updated', data);
      onSalaryAdvanceUpdated?.call(data);
    });

    _socket!.on('error', (data) {
      final message =
          (data is Map ? data['message'] : null)?.toString() ?? 'Socket error';
      _log('❌ Socket Error: $message');
      SentryConfig.captureException(
        StateError('Technician socket error'),
        tags: const {'component': 'technician_socket'},
      );
      onError?.call(data);
    });
  }

  void updateLocation({
    required String technicianId,
    required double latitude,
    required double longitude,
    String? jobId,
    double? accuracy,
    DateTime? fixTime,
  }) {
    if (_socket == null || !isConnected) return;

    final payload = <String, dynamic>{
      'technician_id': technicianId,
      'latitude': latitude,
      'longitude': longitude,
    };
    if (jobId != null && jobId.isNotEmpty) {
      payload['job_id'] = jobId;
    }
    if (accuracy != null && accuracy > 0) {
      payload['accuracy'] = accuracy;
    }
    // When the fix was MEASURED, not when it is being sent. The liveness
    // heartbeat replays an old pin, and the server must be able to tell.
    if (fixTime != null) {
      payload['fix_time'] = fixTime.toUtc().toIso8601String();
    }

    _socket!.emit('updateLocation', payload);
  }

  void startEnRoute(String jobId) {
    if (_socket == null || !isConnected) return;
    _socket!.emit('startEnRoute', {'job_id': jobId});
  }

  void markArrived(String jobId) {
    if (_socket == null || !isConnected) return;
    _socket!.emit('markArrived', {'job_id': jobId});
  }

  void startJob(String jobId) {
    if (_socket == null || !isConnected) return;
    _socket!.emit('startJob', {'job_id': jobId});
  }

  void paymentReceived(String jobId, {String? paymentMethod, String? notes}) {
    if (_socket == null || !isConnected) return;

    final payload = <String, dynamic>{'job_id': jobId};
    if (paymentMethod != null) payload['payment_method'] = paymentMethod;
    if (notes != null) payload['notes'] = notes;

    _socket!.emit('paymentReceived', payload);
  }

  void reconnect() {
    final token = CacheHelper.getAuthToken() ?? '';
    if (_socket != null && isConnected && _boundToken == token) {
      return;
    }
    if (_socket != null && _boundToken == token) {
      _log('🔄 Reconnecting technician socket');
      _socket!.connect();
      return;
    }
    _log('🔄 Rebuilding technician socket');
    disconnect();
    connect();
  }

  void disconnect() {
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
    _boundToken = null;
    _listenersBound = false;
    _connectErrorReported = false;
    _log('🔌 Technician socket disconnected');
  }

  void clearHandlers() {
    onNewJobAssigned = null;
    onEnRouteConfirmed = null;
    onArrivedConfirmed = null;
    onJobStartedConfirmed = null;
    onPaymentConfirmed = null;
    onJobCancelled = null;
    onJobReassigned = null;
    onJobUpdated = null;
    onMoneyRequestUpdated = null;
    onPackageSaleUpdated = null;
    onJobPapersUpdated = null;
    onSalaryAdvanceUpdated = null;
    onError = null;
    onConnected = null;
    onDisconnected = null;
  }
}
