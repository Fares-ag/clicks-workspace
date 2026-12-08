import 'dart:async';

import 'package:flutter/foundation.dart';

import '../api/dio_helper.dart';
import '../api/end_points.dart';

/// Keeps a claimed SOS while its job form is open, like the website's
/// useSosClaimKeepAlive (28 Nov): without it the server gives the SOS back
/// to the queue after 5 minutes while the dispatcher is still typing.
///
/// Renews at once, then every `renew_every_ms` the server asks for
/// (60 s by default), and every 15 s while renewals fail.
class SosClaimKeeper {
  SosClaimKeeper(this.sosId);

  final String sosId;

  /// null while fine; otherwise why the claim is gone or unconfirmed.
  final problem = ValueNotifier<String?>(null);

  /// True once the server says this dispatcher no longer holds it.
  bool lost = false;

  Timer? _timer;
  Duration _every = const Duration(seconds: 60);
  DateTime _lastOk = DateTime.now();
  bool _stopped = false;

  void start() {
    _renew();
  }

  void stop() {
    _stopped = true;
    _timer?.cancel();
  }

  void _next(Duration d) {
    _timer?.cancel();
    if (_stopped || lost) return;
    _timer = Timer(d, _renew);
  }

  Future<void> _renew() async {
    if (_stopped || lost) return;
    final res = await DioHelper.postData(
      url: EndPoints.sosClaimRenew(sosId),
      data: {},
    );
    if (_stopped) return;
    final data = res.data is Map ? res.data as Map : const {};
    if (DioHelper.isOk(res)) {
      _lastOk = DateTime.now();
      final ms = (data['renew_every_ms'] as num?)?.toInt();
      if (ms != null && ms >= 5000) _every = Duration(milliseconds: ms);
      problem.value = null;
      _next(_every);
      return;
    }
    final code = data['code']?.toString() ?? '';
    switch (code) {
      case 'SOS_ALREADY_CLAIMED':
        final by = data['claimed_by'];
        final name = by is Map ? (by['name'] ?? '').toString() : '';
        lost = true;
        problem.value =
            name.isEmpty
                ? 'Another dispatcher has taken this SOS.'
                : '$name has taken this SOS.';
        return;
      case 'SOS_ALREADY_HANDLED':
        lost = true;
        problem.value =
            'This SOS was already handled (a job exists or it was closed).';
        return;
      case 'SOS_UNAVAILABLE':
        lost = true;
        problem.value = 'This SOS is no longer open (cancelled or expired).';
        return;
      case 'SOS_NOT_CLAIMED':
      case 'SOS_NOT_FOUND':
        lost = true;
        problem.value =
            'You no longer hold this SOS. Go back and take it again.';
        return;
    }
    if (DateTime.now().difference(_lastOk) > _every * 2) {
      problem.value =
          'Could not confirm you still hold this SOS. Check the connection.';
    }
    _next(const Duration(seconds: 15));
  }
}
