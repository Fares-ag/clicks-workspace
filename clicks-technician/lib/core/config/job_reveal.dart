/// What a technician is shown of a job, by how far the job has come.
///
/// Owner's rules:
///
///  - the **place** (address, map, route, Navigate) stays hidden until the
///    technician accepts the job (12 Dec 2026; from 27 Nov until then, until
///    they tapped Start En Route). Before that the app shows only how long
///    the drive is (the ETA);
///  - the **price** stays hidden until the technician accepts the job
///    (6 Dec 2026; before that, until they had arrived);
///  - the **job type** (what the work is: the issue, the service) stays
///    hidden until the technician accepts the job (2 Dec 2026);
///  - the customer's **phone number** shows hidden ("•••• ••45"); once the
///    job is accepted the technician may tap Reveal, and every tap is
///    written to the office's Technician Logs (12 Dec 2026).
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

  static String statusOf(Map<String, dynamic>? job) =>
      (job?['job_status'] ?? job?['status'] ?? '').toString();

  static bool _stamped(Map<String, dynamic> job, String key) {
    final value = job[key];
    return value != null && value.toString().trim().isNotEmpty;
  }

  /// Whether the customer's place (address, pin, map, route, Navigate) may
  /// show: once the technician has accepted the job, the same moment as the
  /// price and the job type.
  static bool locationVisible(Map<String, dynamic>? job, {bool ownJob = false}) {
    if (job == null) return false;
    if (ownJob) return true;
    // Given to this technician and not accepted yet: hidden, even when an
    // earlier technician had set off (the stamps below are theirs).
    if (_beforeAccept.contains(statusOf(job))) return false;
    if (typeVisible(job)) return true;
    // A job put on hold keeps what had already been shown.
    return _stamped(job, 'en_route_at') || _stamped(job, 'arrived_at');
  }

  /// Whether the technician may tap Reveal for the customer's number: once
  /// they have accepted the job, never on a cancelled one. The server checks
  /// the same and logs every tap.
  static bool phoneRevealable(Map<String, dynamic>? job, {bool ownJob = false}) {
    if (job == null) return false;
    if (statusOf(job) == 'cancelled') return false;
    return typeVisible(job, ownJob: ownJob);
  }

  /// Whether the job's price may show: once the technician has accepted
  /// the job, the same moment the job type shows.
  static bool priceVisible(Map<String, dynamic>? job, {bool ownJob = false}) =>
      typeVisible(job, ownJob: ownJob);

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
      t('The location shows when you accept the job.');

  /// Said where the map will be, in the app's language.
  static String get mapHiddenText =>
      t('The map shows when you accept the job.');

  /// Said in place of the price, in the app's language.
  static String get priceHiddenText => 
      t('The price shows when you accept the job.');

}
