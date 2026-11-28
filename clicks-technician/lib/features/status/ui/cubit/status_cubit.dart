import 'dart:async';

import 'package:bloc/bloc.dart';
import 'package:equatable/equatable.dart';

import '../../../../core/api/dio_helper.dart';
import '../../../../core/api/end_points/end_points.dart';
import '../../../../core/helper/cache_helper.dart';
import '../../../../core/helper/extensions.dart';
import '../../../../core/l10n/tr.dart';
import '../../../../core/notifications/job_notification_service.dart';
import '../../../../core/routing/routes.dart';
import '../../../../core/sos_services/technician_socket_service.dart';
import 'package:flutter/material.dart';

part 'status_state.dart';

class StatusCubit extends Cubit<StatusState> {
  StatusCubit({StatusType initialStatus = StatusType.pending}) : super(StatusInitial()) {
    currentStatus = initialStatus;
    displayName = CacheHelper.get('technician_name')?.toString() ?? '';
    displayPhone = CacheHelper.get('technician_phone')?.toString() ?? '';
    displayEmail = CacheHelper.get('technician_email')?.toString() ?? '';
    rejectionReason = CacheHelper.get('rejection_reason')?.toString() ?? '';
    // The timer is set before the first check so that check can stop it.
    _timer = Timer.periodic(const Duration(seconds: 15), (_) => _poll());
    _poll();
  }

  static String get _notFound =>
      t('We could not find your application. Sign out and sign in again.');
  static String get _cannotCheck =>
      t("Can't check right now. We will try again shortly.");

  StatusType currentStatus = StatusType.pending;
  String displayName = '';
  String displayPhone = '';
  String displayEmail = '';
  String rejectionReason = '';
  Timer? _timer;

  /// Why the last check gave no answer, in words for the screen; null when
  /// it did. Without it a failed check looked like "Pending" for good.
  String? checkProblem;

  void _checkFailed(String problem, {bool stop = false}) {
    if (stop) _timer?.cancel();
    checkProblem = problem;
    if (!isClosed) emit(StatusCheckFailedState(problem));
  }

  Future<void> _poll() async {
    final phone = CacheHelper.get('technician_phone')?.toString();
    if (phone == null || phone.isEmpty) {
      // Nothing to ask the server about, now or in 15 seconds.
      _checkFailed(_notFound, stop: true);
      return;
    }
    try {
      final res = await DioHelper.getData(
        url: EndPoints.applicationStatus,
        auth: false,
        query: {"phone": phone},
      );
      if (res.statusCode == 404) {
        _checkFailed(_notFound, stop: true);
        return;
      }
      if (res.statusCode != 200 || res.data is! Map) {
        _checkFailed(_cannotCheck);
        return;
      }
      final data = res.data as Map;
      final status = (data['status'] ?? '').toString();
      displayName =
          "${data['firstName'] ?? ''} ${data['lastName'] ?? ''}".trim().isNotEmpty
              ? "${data['firstName'] ?? ''} ${data['lastName'] ?? ''}".trim()
              : displayName;
      displayPhone = data['phone']?.toString() ?? displayPhone;
      displayEmail = data['email']?.toString() ?? displayEmail;
      rejectionReason = data['rejectionReason']?.toString() ?? rejectionReason;
      await CacheHelper.save('application_status', status);
      if (status == 'Approved') {
        currentStatus = StatusType.approved;
      } else if (status == 'Rejected') {
        currentStatus = StatusType.rejected;
        // A rejection does not change by waiting, so stop asking.
        _timer?.cancel();
      } else {
        currentStatus = StatusType.pending;
      }
      checkProblem = null;
      if (!isClosed) emit(ChangeStatusTypeStatusState(currentStatus));
    } catch (_) {
      _checkFailed(_cannotCheck);
    }
  }

  /// Signs the applicant out the way Settings does for a working technician:
  /// drop the live connection and the push token, then forget the saved
  /// session. An applicant was never online, so no Offline status is sent.
  Future<void> signOut() async {
    _timer?.cancel();
    try {
      await JobNotificationService.instance
          .cancelUrgentJobNotification(markHandled: false);
    } catch (_) {}
    try {
      TechnicianSocketService()
        ..clearHandlers()
        ..disconnect();
      // Best effort: a dead connection must not keep the applicant here.
      await JobNotificationService.instance
          .clearTokenOnBackend()
          .timeout(const Duration(seconds: 5));
    } catch (_) {}
    await CacheHelper.clear();
  }

  void goHomeIfApproved(BuildContext context) {
    if (currentStatus == StatusType.approved && context.mounted) {
      context.offAllNamed(Routes.home);
    }
  }

  void changeStatus(StatusType newStatus) {
    currentStatus = newStatus;
    emit(ChangeStatusTypeStatusState(currentStatus));
  }

  @override
  Future<void> close() {
    _timer?.cancel();
    return super.close();
  }
}

enum StatusType { pending, approved, rejected }
