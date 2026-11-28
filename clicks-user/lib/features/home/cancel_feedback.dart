import 'package:clicks_user/core/helper/app_snack_bars.dart';
import 'package:clicks_user/core/helper/booking_errors.dart';
import 'package:clicks_user/core/services/session_sync.dart';
import 'package:clicks_user/core/sos_services/sos_cubit.dart';
import 'package:clicks_user/core/sos_services/sos_support_contact.dart';
import 'package:easy_localization/easy_localization.dart';

/// A cancel the server refused, with the reason it gave.
///
/// The reason used to be dropped on the way to the screen, so every refusal
/// read "check your connection": the customer retried, failed again and had
/// no idea they needed to call.
class CancelRefused implements Exception {
  const CancelRefused(this.message, {this.code});

  /// Already in the customer's language.
  final String message;

  /// The server's reason code ("JOB_NOT_CANCELLABLE"), when it sent one.
  final String? code;

  @override
  String toString() => message;
}

/// Refusals the customer can act on without calling: pick a reason, or use
/// the job screen the app is about to show.
const Set<String> _noCallNeeded = {
  'SOS_CANCEL_REASON_REQUIRED',
  'SOS_JOB_CREATED',
};

/// Whether "Call us" belongs next to this cancel problem.
bool cancelProblemOffersCall(String? code) => !_noCallNeeded.contains(code);

/// Says why a cancel did not go through, with "Call us" one tap away when
/// calling is the next step.
void showCancelProblem(String message, {String? code}) {
  final text = message.trim().isEmpty ? 'home.cancel_failed'.tr() : message;
  if (!cancelProblemOffersCall(code)) {
    AppSnackBars.errorSnackBar(text, duration: const Duration(seconds: 6));
    return;
  }
  AppSnackBars.errorSnackBar(
    text,
    duration: const Duration(seconds: 6),
    actionLabel: 'home.call_us_short'.tr(),
    onAction: SosSupportContact.call,
  );
}

/// For a failed job cancel: a [CancelRefused], a network failure, or
/// anything else that was thrown.
void showCancelError(Object error) {
  showCancelProblem(
    bookingThrownMessage(error),
    code: error is CancelRefused ? error.code : null,
  );
}

/// The SOS screens' answer to a refused cancel. When the SOS has moved on
/// (dispatch created the job, or it was closed), the app also asks the
/// server where the customer should be and goes there: the job screen has
/// its own cancel.
void showSosCancelRefused(SosError state) {
  showCancelProblem(state.message, code: state.code);
  if (state.code == 'SOS_JOB_CREATED' || state.code == 'SOS_NOT_CANCELLABLE') {
    SessionSync.instance.resync(
      reason: 'sos_cancel:${state.code}',
      force: true,
    );
  }
}
