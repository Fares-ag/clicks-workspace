import 'package:clicks_technician/core/constants/job_status_labels.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:dio/dio.dart';

/// Turns API error payloads into technician-friendly messages.
class ActionErrors {
  ActionErrors._();

  static String fromResponse(Response<dynamic> response) {
    final data = response.data;
    if (data is Map) {
      final mapped = _fromMap(data);
      if (mapped != null) return mapped;
    }
    return _defaultForStatus(response.statusCode);
  }

  static String? _fromMap(Map<dynamic, dynamic> data) {
    final error = data['error']?.toString().trim();
    final message = data['message']?.toString().trim();
    final details = data['details']?.toString().trim();

    final primary = (error != null && error.isNotEmpty)
        ? error
        : (message != null && message.isNotEmpty)
            ? message
            : null;
    if (primary == null) return null;

    return _humanize(primary, details: details);
  }

  static String _humanize(String primary, {String? details}) {
    final lower = primary.toLowerCase();

    if (lower == 'mark completed failed') {
      if (details != null && details.isNotEmpty) {
        return t('Could not complete the job: {details}', {'details': details});
      }
      return t('Could not complete the job. Try again, or contact dispatch if this keeps happening.');
    }

    if (lower.startsWith('cannot complete job with status:')) {
      final status = primary.split(':').last.trim();
      final label = JobStatusLabels.labelFor(status);
      return t(
        'This job is still "{status}". Go back to the job screen and tap Start Job before completing.',
        {'status': label},
      );
    }

    if (lower.contains('payment must be collected')) {
      return t('Collect payment before completing the job.');
    }

    if (lower.contains('customer signature is required')) {
      return t('Customer signature is required. Tap "Collect customer signature" and save it before completing.');
    }

    if (lower == 'hold reason is required') {
      return t('Enter a reason for putting this job on hold.');
    }

    if (lower.contains('hold request is already pending')) {
      return t('A hold request is already pending for this job.');
    }

    if (lower.contains('cannot go offline while you have an active job')) {
      return t('Finish or accept pending jobs before going offline.');
    }

    if (lower.startsWith('cannot put job on hold from status:')) {
      final status = primary.split(':').last.trim();
      final label = JobStatusLabels.labelFor(status);
      return t('This job cannot be put on hold from "{status}".', {'status': label});
    }

    if (lower.startsWith('cannot request hold from status:')) {
      final status = primary.split(':').last.trim();
      final label = JobStatusLabels.labelFor(status);
      return t('This job cannot be put on hold from "{status}".', {'status': label});
    }

    if (lower.contains('job id is required')) {
      return t('Enter the Job ID before completing.');
    }

    if (lower.contains('job id is already used')) {
      return t('This Job ID is already used on another of your jobs. Check your book and enter the right number.');
    }

    if (lower.contains('job id must be 64 characters')) {
      return t('Job ID is too long (max 64 characters).');
    }

    if (lower == 'job not found') {
      return t('This job is no longer available. Pull to refresh or reopen the job from Activity.');
    }

    if (lower == 'forbidden') {
      return t('You are not assigned to this job anymore.');
    }

    // Anything else is the server's own sentence, shown as it came.
    if (details != null && details.isNotEmpty && details != primary) {
      return '$primary ($details)';
    }

    return primary;
  }

  static String _defaultForStatus(int? statusCode) {
    switch (statusCode) {
      case 401:
        return t('Session expired — log in again.');
      case 403:
        return t('You do not have permission to do that.');
      case 404:
        return t('Job not found. Pull to refresh and try again.');
      case 409:
        return t('This action conflicted with another update. Pull to refresh and try again.');
      case 503:
        return t('Server is busy. Wait a moment and try again.');
      default:
        if (statusCode != null && statusCode >= 500) {
          return t('Server error. Try again, or contact dispatch if this continues.');
        }
        return t('Action failed. Check your connection and try again.');
    }
  }

  /// Client-side checks that mirror tech-api `/complete` gates.
  static String? completionReadiness(Map<String, dynamic>? job) {
    if (job == null) {
      return t('Job not found. Go back and reopen it from Activity.');
    }

    final status = (job['job_status'] ?? job['status'] ?? '').toString();
    if (status != 'in_progress') {
      final label = JobStatusLabels.labelFor(status);
      if (status.isEmpty) {
        return t('Job status is unknown. Go back and tap Start Job first.');
      }
      return t(
        'Job must be In progress before completing (currently {status}). '
        'Go back and tap Start Job.',
        {'status': label},
      );
    }

    final price = job['price'];
    if (price == null || price.toString().trim().isEmpty) {
      return t('Set the job price before completing.');
    }

    if (job['payment_status']?.toString() != 'paid') {
      return t('Collect payment before completing the job.');
    }

    final sigUrl = job['customerSignatureUrl']?.toString() ?? '';
    final signedAt = job['customerSignedAt'];
    if (sigUrl.isEmpty || signedAt == null) {
      return t('Customer signature is required. Tap "Collect customer signature" first.');

    }

    return null;
  }
}
