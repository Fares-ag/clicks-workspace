import 'dart:async';
import 'dart:math' as math;

import 'package:clicks_user/core/services/car_bridge.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:flutter/foundation.dart';

/// Moves the SOS Live Activity (lock screen, Dynamic Island, CarPlay
/// Dashboard) along with the SOS the customer sent inside the app. The
/// server pushes the same stages while the app is closed.
class SosLiveActivity {
  SosLiveActivity._();
  static final SosLiveActivity instance = SosLiveActivity._();

  /// Straight-line speed for the time-to-arrive estimate, as on the server.
  static const double etaSpeedKmh = 40;

  StreamSubscription<SosState>? _sub;
  SosCubit? _cubit;
  String _stage = 'none';
  String? _firstName;
  String? _sosId;
  String? _jobId;
  double? _etaEpoch;
  DateTime? _lastEtaSent;

  void attach(SosCubit cubit) {
    if (identical(_cubit, cubit)) return;
    _sub?.cancel();
    _cubit = cubit;
    _sub = cubit.stream.listen(_onState);
  }

  /// The stage a cubit state means, or null when it changes nothing.
  @visibleForTesting
  static String? stageFor(SosState s) {
    if (s is SosCreated ||
        s is SosInCall ||
        s is SosStillConnecting ||
        s is JobReassigning) {
      return 'finding';
    }
    if (s is TechnicianAssigned ||
        s is TechnicianAccepted ||
        s is TechnicianEnRoute) {
      return 'onTheWay';
    }
    if (s is TechnicianArrived ||
        s is JobStarted ||
        s is JobResumed ||
        s is JobOnHold ||
        s is JobAtGarage ||
        s is JobGarageReady) {
      return 'arrived';
    }
    if (s is JobCompleted) return 'done';
    if (s is SosCancelled || s is JobCancelled) return 'cancelled';
    if (s is SosClosed || s is SosExpired || s is SosScheduled) return 'closed';
    return null;
  }

  /// First word of the technician's name from an event's `technician` map.
  @visibleForTesting
  static String? firstNameOf(Map<String, dynamic>? tech) {
    if (tech == null) return null;
    final raw = (tech['firstName'] ?? tech['first_name'] ?? tech['name'])
        ?.toString()
        .trim();
    if (raw == null || raw.isEmpty) return null;
    return raw.split(RegExp(r'\s+')).first;
  }

  /// Minutes away at [etaSpeedKmh] in a straight line, at least one.
  @visibleForTesting
  static int etaMinutes(double lat1, double lng1, double lat2, double lng2) {
    const r = 6371.0;
    double rad(double d) => d * math.pi / 180;
    final dLat = rad(lat2 - lat1);
    final dLng = rad(lng2 - lng1);
    final a =
        math.pow(math.sin(dLat / 2), 2) +
        math.cos(rad(lat1)) *
            math.cos(rad(lat2)) *
            math.pow(math.sin(dLng / 2), 2);
    final km = 2 * r * math.asin(math.sqrt(a.toDouble()));
    return math.max(1, (km / etaSpeedKmh * 60).ceil());
  }

  void _onState(SosState s) {
    final cubit = _cubit;
    if (cubit == null) return;

    if (s is LocationUpdated) {
      if (_stage != 'onTheWay') return;
      final pin = cubit.confirmedPin;
      final fresh =
          s.at == null ||
          DateTime.now().difference(s.at!) < const Duration(minutes: 2);
      if (pin == null || !fresh) return;
      final minutes = etaMinutes(
        s.latitude,
        s.longitude,
        pin.latitude,
        pin.longitude,
      );
      final eta =
          DateTime.now()
              .add(Duration(minutes: minutes))
              .millisecondsSinceEpoch /
          1000;
      final last = _lastEtaSent;
      final changed = _etaEpoch == null || (eta - _etaEpoch!).abs() >= 60;
      if (!changed ||
          (last != null &&
              DateTime.now().difference(last) < const Duration(minutes: 1))) {
        return;
      }
      _etaEpoch = eta;
      _lastEtaSent = DateTime.now();
      _send();
      return;
    }

    final stage = stageFor(s);
    if (stage == null) return;

    if (s is SosCreated) _sosId = s.sosId;
    if (s is SosInCall) _sosId = s.sosId;
    if (s is TechnicianAssigned) {
      _jobId = s.jobId;
      if (s.sosId.isNotEmpty) _sosId = s.sosId;
      _firstName = firstNameOf(s.technicianInfo) ?? _firstName;
    }
    if (s is TechnicianAccepted) {
      _jobId = s.jobId;
      _firstName = firstNameOf(s.technicianInfo) ?? _firstName;
    }
    if (s is TechnicianEnRoute) {
      _jobId = s.jobId;
      _firstName = firstNameOf(s.technicianInfo) ?? _firstName;
    }
    if (s is JobReassigning) {
      _firstName = null;
      _etaEpoch = null;
    }
    if (stage != 'onTheWay') _etaEpoch = null;
    _sosId ??= cubit.sosId;

    if (stage == _stage && stage != 'onTheWay') return;
    _stage = stage;
    _send();

    if (stage == 'done' || stage == 'cancelled' || stage == 'closed') {
      _stage = 'none';
      _firstName = null;
      _sosId = null;
      _jobId = null;
      _etaEpoch = null;
      _lastEtaSent = null;
    }
  }

  void _send() {
    unawaited(
      CarBridge.instance.activity({
        'stage': _stage,
        'first_name': _firstName,
        'eta_epoch': _etaEpoch,
        'sos_id': _sosId ?? _jobId,
        'job_id': _jobId,
      }),
    );
  }
}
