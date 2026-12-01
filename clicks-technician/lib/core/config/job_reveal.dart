/// What a technician is shown of a job, by how far the job has come.
///
/// Owner's rule (27 Nov 2026):
///
///  - the **place** stays hidden until the technician taps Start En Route.
///    Before that the app shows only how long the drive is (the ETA);
///  - the **price** stays hidden until the technician has arrived.
///
/// And (2 Dec 2026): the **job type** (what the work is: the issue, the
/// service) stays hidden until the technician accepts the job.
///
/// A job the technician added themselves is theirs from the start: they
/// typed the place and the price, so nothing is held back.
///
/// The rule is read from the job's status, and from the times the server
/// stamps on the way (`en_route_at`, `arrived_at`) so that a job put on hold
/// keeps showing what had already been shown.
library;

import 'package:clicks_technician/core/l10n/tr.dart';

class JobReveal {
  JobReveal._();

  static const _afterEnRoute = {'en_route', 'arrived', 'in_progress', 'completed'};
  static const _afterArrival = {'arrived', 'in_progress', 'completed'};

  static String statusOf(Map<String, dynamic>? job) =>
      (job?['job_status'] ?? job?['status'] ?? '').toString();

  static bool _stamped(Map<String, dynamic> job, String key) {
    final value = job[key];
    return value != null && value.toString().trim().isNotEmpty;
  }

  /// Whether the customer's place (address, pin, route, Navigate) may show.
  static bool locationVisible(Map<String, dynamic>? job, {bool ownJob = false}) {
    if (job == null) return false;
    if (ownJob) return true;
    if (_afterEnRoute.contains(statusOf(job))) return true;
    return _stamped(job, 'en_route_at') || _stamped(job, 'arrived_at');
  }

  /// Whether the job's price may show.
  static bool priceVisible(Map<String, dynamic>? job, {bool ownJob = false}) {
    if (job == null) return false;
    if (ownJob) return true;
    if (_afterArrival.contains(statusOf(job))) return true;
    return _stamped(job, 'arrived_at');
  }

  /// Whether the job type (the issue, the service) may show: once the
  /// technician has accepted the job. Read from the status first, so a job
  /// given to this technician after someone else accepted it stays hidden
  /// until this technician accepts it.
  static bool typeVisible(Map<String, dynamic>? job, {bool ownJob = false}) {
    if (job == null) return false;
    if (ownJob) return true;
    final status = statusOf(job);
    if (_beforeAccept.contains(status)) return false;
    // A hold is asked for after accepting; one placed by the office on a job
    // nobody accepted yet keeps the work hidden.
    if (status == 'on_hold') {
      final before = (job['status_before_hold'] ?? '').toString();
      return before.isEmpty || !_beforeAccept.contains(before);
    }
    if (status == 'cancelled') return _stamped(job, 'accepted_at');
    return true;
  }

  static const _beforeAccept = {'', 'pending', 'assigned'};

  /// Said in place of the job type, in the app's language.
  static String get typeHiddenText =>
      t('The job type shows when you accept the job.');

  /// Said in place of the address, in the app's language.
  static String get locationHiddenText =>
      t('The location shows when you start en route.');

  /// Said where the map will be, in the app's language.
  static String get mapHiddenText =>
      t('The map shows when you start en route.');

  /// Said in place of the price, in the app's language.
  static String get priceHiddenText => t('The price shows when you arrive.');

}
