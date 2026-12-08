/// Mirror of clicks-api/clicks-shared/constants/jobReassignReasons.js and
/// clicks-interface/src/utils/jobReassign.js.
class JobReassignReason {
  const JobReassignReason(this.value, this.label);
  final String value;
  final String label;
}

const kJobReassignReasons = <JobReassignReason>[
  JobReassignReason('technician_unavailable', 'Technician unavailable'),
  JobReassignReason('vehicle_issue', 'Vehicle or equipment issue'),
  JobReassignReason('customer_request', 'Customer request'),
  JobReassignReason('dispatch_error', 'Dispatch error'),
  JobReassignReason('other', 'Other'),
];

/// Statuses where a job may move to another technician.
const kJobReassignAllowedStatuses = {
  'assigned',
  'accepted',
  'en_route',
  'arrived',
};

String jobReassignReasonLabel(String? code) {
  for (final r in kJobReassignReasons) {
    if (r.value == code) return r.label;
  }
  return code ?? '';
}

bool _hasTechnician(Map<String, dynamic>? job) {
  final t = job?['assignedTechnician'];
  if (t == null) return false;
  if (t is Map) return (t['_id'] ?? t['id']) != null;
  return t.toString().isNotEmpty;
}

/// Mirrors canReassignJob() on the website.
bool canReassignJob(Map<String, dynamic>? job) {
  if (job == null || !_hasTechnician(job)) return false;
  final status = job['job_status']?.toString() ?? '';
  if (status == 'on_hold') return false;
  return kJobReassignAllowedStatuses.contains(status);
}

/// A job with no technician yet that is still open can be given one
/// (mirrors canPickInitialTechnician on the website's job page).
bool canPickInitialTechnician(Map<String, dynamic>? job) {
  if (job == null || _hasTechnician(job)) return false;
  if ((job['legacyTechnicianName'] ?? '').toString().trim().isNotEmpty) {
    return false;
  }
  final status = job['job_status']?.toString() ?? '';
  return status != 'completed' && status != 'cancelled';
}
