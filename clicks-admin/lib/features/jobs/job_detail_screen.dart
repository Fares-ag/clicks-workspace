import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_card.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/app_list.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/journey.dart';
import '../../core/components/primary_button.dart';
import '../../core/components/status_pill.dart';
import '../../core/constants/job_reassign_reasons.dart';
import '../../core/constants/job_status_labels.dart';
import '../../core/constants/job_types.dart';
import '../../core/forms/dispatch_fields.dart';
import '../../core/helper/job_origin.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'job_list_query.dart' show jobDisplayId;
import 'job_more_sections.dart';
import 'jobs_screen.dart' show shareJobOnWhatsApp, technicianNameOf, vehicleOf;
import 'reassign_rules.dart';

/// Statuses the office may put on hold (clicks-shared HOLDABLE_JOB_STATUSES).
const _holdable = {'accepted', 'en_route', 'arrived', 'in_progress'};

/// Statuses the office may complete (ADMIN_COMPLETABLE_JOB_STATUSES).
const _completable = {
  'pending',
  'assigned',
  'accepted',
  'en_route',
  'arrived',
  'in_progress',
  'on_hold',
};

const _paidStates = {'paid', 'partially_refunded', 'refunded'};

/// One job, for dispatch: who, where, the technician, and the steps the
/// website offers (assign, reassign, hold, resume, garage ready, complete,
/// cancel, hold requests, the SOS inspection fee), then the website's lower
/// sections (payment & refunds, signature, notes, pricing & parts, receipt).
///
/// Design version 7 ("Journey"): a left-aligned top ("type · date · #ref",
/// the client's name, the status and payment pills), four quick tiles, the
/// banners that need the office, the job's Progress timeline, then grouped
/// white lists (Technician, Details, Actions with Share and Edit) on the
/// grey page. The frame draws the "‹ Back" bar and the "Job Details" title.
class JobDetailScreen extends StatefulWidget {
  const JobDetailScreen({super.key, required this.jobId});
  final String jobId;

  @override
  State<JobDetailScreen> createState() => _JobDetailScreenState();
}

class _JobDetailScreenState extends State<JobDetailScreen> {
  Map<String, dynamic>? _job;

  /// The whole job answer (repairs, financials, archived) for the lower
  /// sections.
  Map<String, dynamic>? _data;
  String? _error;
  bool _loading = true;
  String? _busy;
  String? _pickedTechnician;
  StreamSubscription? _changesSub;
  Timer? _reloadDebounce;

  @override
  void initState() {
    super.initState();
    _load();
    _changesSub = AdminSocketService.instance.changes
        .where(
          (c) =>
              c.topic == AdminTopic.jobs &&
              (c.id == null || c.id == widget.jobId),
        )
        .listen((_) {
          _reloadDebounce?.cancel();
          _reloadDebounce = Timer(const Duration(milliseconds: 400), _load);
        });
  }

  @override
  void dispose() {
    _changesSub?.cancel();
    _reloadDebounce?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    // Speed: on first open, show the job as last seen while it refreshes.
    if (_job == null) {
      final seen = DioHelper.remembered(EndPoints.job(widget.jobId));
      if (seen != null &&
          seen.data is Map &&
          (seen.data as Map)['job'] is Map) {
        setState(() {
          _loading = false;
          _job = Map<String, dynamic>.from((seen.data as Map)['job'] as Map);
          _data = Map<String, dynamic>.from(seen.data as Map);
        });
      }
    }
    final res = await DioHelper.getData(url: EndPoints.job(widget.jobId));
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (DioHelper.isOk(res) &&
          res.data is Map &&
          (res.data as Map)['job'] is Map) {
        _job = Map<String, dynamic>.from((res.data as Map)['job'] as Map);
        _data = Map<String, dynamic>.from(res.data as Map);
        _error = null;
      } else if (_job == null) {
        _error = DioHelper.errorMessage(res) ?? 'Could not load the job';
      }
    });
  }

  /// Runs one server step, shows the outcome and reloads.
  Future<bool> _run(
    String key,
    Future<dynamic> Function() call, {
    String? success,
    String failure = 'That did not work',
  }) async {
    setState(() => _busy = key);
    final res = await call();
    if (!mounted) return false;
    setState(() => _busy = null);
    final ok = reportResult(context, res, success: success, failure: failure);
    if (ok) await _load();
    return ok;
  }

  String get _status => (_job?['job_status'] ?? '').toString();
  bool get _feeDue =>
      _job?['inspection_fee'] is Map &&
      (_job!['inspection_fee'] as Map)['status'] == 'due';
  bool get _feeExpired =>
      _job?['inspection_fee'] is Map &&
      (_job!['inspection_fee'] as Map)['status'] == 'expired' &&
      _status != 'cancelled';
  bool get _finished => _status == 'completed' || _status == 'cancelled';
  bool get _isPaid =>
      _paidStates.contains((_job?['payment_status'] ?? '').toString());

  String? get _technicianId {
    final t = _job?['assignedTechnician'];
    if (t is Map) return (t['_id'] ?? t['id'])?.toString();
    return t?.toString();
  }

  String? get _technicianPhone {
    final t = _job?['assignedTechnician'];
    return t is Map ? t['phone']?.toString() : null;
  }

  // --- Actions ---------------------------------------------------------------

  Future<void> _assign() async {
    final id = _pickedTechnician;
    if (id == null || id.isEmpty) {
      showToast(context, 'Pick a technician first', error: true);
      return;
    }
    final ok = await _run(
      'assign',
      () => DioHelper.putData(
        url: EndPoints.job(widget.jobId),
        data: {'assignedTechnician': id},
      ),
      success: 'Technician assigned and notified',
      failure: 'Could not assign the technician',
    );
    if (ok) setState(() => _pickedTechnician = null);
  }

  Future<void> _reassign() async {
    final job = _job;
    if (job == null) return;
    // The technician this window shows is the one the server checks: if the
    // job has moved since (another dispatcher, a stale screen), it refuses.
    final shownTechnicianId = _technicianId;
    final result = await showDialog<Map<String, dynamic>>(
      context: context,
      builder:
          (_) => _ReassignDialog(
            job: Map<String, dynamic>.from(job),
            currentTechnicianId: shownTechnicianId,
          ),
    );
    if (result == null || !mounted) return;
    final ok = await _run(
      'reassign',
      () => DioHelper.postData(
        url: EndPoints.jobReassign(widget.jobId),
        data: {
          ...result,
          if (shownTechnicianId != null && shownTechnicianId.isNotEmpty)
            'expected_technician_id': shownTechnicianId,
        },
      ),
      success: 'Technician changed. Both technicians were told.',
      failure: 'Could not change the technician',
    );
    // Refused because the job changed or the technician set off meanwhile:
    // show the job as it is now (the message says what happened).
    if (!ok && mounted) await _load();
  }

  Future<void> _hold() async {
    final result = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (_) => const _HoldDialog(),
    );
    if (result == null || !mounted) return;
    await _run(
      'hold',
      () => DioHelper.postData(
        url: EndPoints.jobHold(widget.jobId),
        data: result,
      ),
      success: 'Job put on hold',
      failure: 'Could not put the job on hold',
    );
  }

  Future<void> _resume() => _run(
    'resume',
    () => DioHelper.postData(url: EndPoints.jobResume(widget.jobId), data: {}),
    success: 'Job resumed',
    failure: 'Could not resume the job',
  );

  Future<void> _garageReady() async {
    final ok = await confirmAction(
      context,
      title: 'Car ready at the garage?',
      message: 'The technician is told to pick it up and return it.',
      confirm: 'Car is ready',
    );
    if (!ok || !mounted) return;
    await _run(
      'garage',
      () => DioHelper.postData(
        url: EndPoints.jobGarageReady(widget.jobId),
        data: {},
      ),
      success: 'Technician told to collect the car',
      failure: 'Could not mark the car ready',
    );
  }

  Future<void> _approveHold() async {
    final ok = await _run(
      'holdApprove',
      () => DioHelper.postData(
        url: EndPoints.jobHoldRequestApprove(widget.jobId),
        data: {},
      ),
      success: 'Hold approved',
      failure: 'Could not approve the hold',
    );
    if (ok) _holdHandled();
  }

  /// Other dispatchers' hold-request popups for this job close at once.
  void _holdHandled() => AdminSocketService.instance.emitAdminHandled(
    kind: 'hold_request',
    id: widget.jobId,
  );

  Future<void> _rejectHold() async {
    final note = await askText(
      context,
      title: 'Refuse the hold',
      label: 'Note for the technician (optional)',
      confirm: 'Refuse',
      required: false,
    );
    if (note == null || !mounted) return;
    final ok = await _run(
      'holdReject',
      () => DioHelper.postData(
        url: EndPoints.jobHoldRequestReject(widget.jobId),
        data: {'note': note},
      ),
      success: 'Hold refused; the technician carries on',
      failure: 'Could not refuse the hold',
    );
    if (ok) _holdHandled();
  }

  Future<void> _waiveFee() async {
    final answer = await askFeeWaive(
      context,
      fullAdmin: AdminRoles.currentIsFullAdmin,
    );
    if (answer == null || !mounted) return;
    setState(() => _busy = 'fee');
    final res = await DioHelper.postData(
      url: EndPoints.jobInspectionFeeWaive(widget.jobId),
      data: {'reason': answer.$1, 'collect_on_site': answer.$2},
    );
    if (!mounted) return;
    setState(() => _busy = null);
    final serverText =
        res.data is Map ? (res.data as Map)['message']?.toString() : null;
    if (reportResult(
      context,
      res,
      success:
          serverText ??
          (answer.$2
              ? 'Confirmed. The fee is added to the bill and collected on site.'
              : 'Confirmed without the inspection fee.'),
      failure: 'Could not confirm the job. Please try again.',
    )) {
      await _load();
    }
  }

  Future<void> _setPrice() async {
    final current = _job?['price'];
    final text = await askText(
      context,
      title: 'Job price',
      label: 'Price in ${currentCurrency()} (0 for a free job)',
      initial: current?.toString(),
      keyboardType: const TextInputType.numberWithOptions(decimal: true),
      maxLines: 1,
    );
    if (text == null || !mounted) return;
    final price = double.tryParse(text.replaceAll(',', ''));
    if (price == null || price < 0) {
      showToast(context, 'Enter a number of 0 or more', error: true);
      return;
    }
    await _run(
      'price',
      () => DioHelper.putData(
        url: EndPoints.job(widget.jobId),
        data: {'price': price},
      ),
      success: 'Price saved',
      failure: 'Could not save the price',
    );
  }

  Future<void> _editLocation() async {
    final result = await showDialog<Map<String, dynamic>>(
      context: context,
      builder:
          (_) => _LocationDialog(
            jobId: widget.jobId,
            location: (_job?['location'] ?? '').toString(),
            label: (_job?['location_label'] ?? '').toString(),
          ),
    );
    if (result == null || !mounted) return;
    await _run(
      'location',
      () => DioHelper.putData(url: EndPoints.job(widget.jobId), data: result),
      success: 'Place saved. The technician sees the new place.',
      failure: 'Could not save the place',
    );
  }

  Future<void> _complete() async {
    if (_job?['price'] == null) {
      showToast(
        context,
        'Set the job price first (0 for a free job)',
        error: true,
      );
      return;
    }
    final result = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (_) => const _CompleteDialog(),
    );
    if (result == null || !mounted) return;
    await _run(
      'complete',
      () => DioHelper.postData(
        url: EndPoints.jobComplete(widget.jobId),
        data: result,
      ),
      success: 'Job completed',
      failure: 'Could not complete the job',
    );
  }

  Future<void> _cancel() async {
    final fullAdmin = AdminRoles.currentIsFullAdmin;
    if (_isPaid && !fullAdmin) {
      showToast(
        context,
        'This job is paid. An admin cancels it with a refund decision.',
        error: true,
      );
      return;
    }
    final result = await showDialog<Map<String, dynamic>>(
      context: context,
      builder: (_) => _CancelDialog(paid: _isPaid),
    );
    if (result == null || !mounted) return;
    setState(() => _busy = 'cancel');
    final res = await DioHelper.postData(
      url: EndPoints.jobCancel(widget.jobId),
      data: result,
    );
    if (!mounted) return;
    setState(() => _busy = null);
    if (DioHelper.isOk(res)) {
      showToast(context, _cancelledMessage(res.data));
      await _load();
    } else {
      showToast(
        context,
        DioHelper.errorMessage(res) ?? 'Could not cancel the job',
        error: true,
      );
    }
  }

  String _cancelledMessage(dynamic data) {
    if (data is! Map) return 'Job cancelled';
    if (data['already_cancelled'] == true) {
      return 'The job was already cancelled';
    }
    final refund = data['refund'];
    if (refund is! Map) {
      return 'Job cancelled. The technician and customer were told.';
    }
    if (refund['decision']?.toString() == 'none') {
      return 'Job cancelled, no refund';
    }
    final job = data['job'];
    final stored = job is Map ? job['cancellation_refund'] : null;
    final err = stored is Map ? (stored['request_error'] ?? '').toString() : '';
    if (err.isNotEmpty) {
      return 'Job cancelled, but the refund case could not be opened: $err';
    }
    return 'Job cancelled. The refund waits for a second approver.';
  }

  // --- Build -----------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    if (_loading && _job == null) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    final job = _job;
    if (job == null) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
        children: [
          AdminCard(
            child: SizedBox(
              height: 200,
              child: AdminEmptyState(message: _error ?? 'Job not found'),
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          PrimaryButton(label: 'Try again', onPressed: _load),
        ],
      );
    }

    final ref = (job['job_reference'] ?? '').toString();
    final tech = technicianNameOf(job);
    final techStatus =
        job['assignedTechnician'] is Map
            ? (job['assignedTechnician'] as Map)['currentStatus']?.toString()
            : null;
    final holdReq =
        job['hold_request'] is Map ? job['hold_request'] as Map : const {};
    final holdPending = holdReq['status'] == 'pending';
    final garageAt =
        job['garage'] is Map && (job['garage'] as Map)['phase'] == 'at_garage';
    final clientPhone = job['clientMobileNumber']?.toString();
    final hasClientPhone =
        (clientPhone ?? '').replaceAll(RegExp(r'\D'), '').isNotEmpty;
    final payment = (job['payment_status'] ?? 'unpaid').toString();
    final canPick = canPickInitialTechnician(job);
    final source = formatJobSourceLabel(job);
    final steps = _steps(job, holdPending: holdPending, garageAt: garageAt);

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _load,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(top: 4, bottom: 32),
        children: [
          Align(
            alignment: Alignment.topCenter,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 680),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Who: the client, the job, its status and payment.
                  _hero(job, ref: ref, payment: payment),

                  // Quick contact tiles
                  QuickActions(
                    actions: [
                      QuickAction(
                        icon: Icons.call_outlined,
                        label: 'Call client',
                        onTap:
                            hasClientPhone
                                ? () => callNumber(context, clientPhone)
                                : null,
                      ),
                      QuickAction(
                        icon: Icons.chat_outlined,
                        label: 'WhatsApp',
                        onTap:
                            hasClientPhone
                                ? () => openWhatsApp(context, clientPhone)
                                : null,
                      ),
                      QuickAction(
                        icon: Icons.map_outlined,
                        label: 'Map',
                        onTap: _hasPlace(job) ? () => _openJobMap(job) : null,
                      ),
                      QuickAction(
                        icon: Icons.headset_mic_outlined,
                        label: 'Call technician',
                        onTap:
                            (_technicianPhone ?? '').isNotEmpty
                                ? () => callNumber(context, _technicianPhone)
                                : null,
                      ),
                    ],
                  ),

                  if (_feeDue || _feeExpired)
                    _banner(
                      icon:
                          _feeExpired
                              ? Icons.error_outline
                              : Icons.hourglass_top_rounded,
                      title:
                          _feeExpired
                              ? 'Fee not paid: call the customer'
                              : 'Waiting for the inspection fee',
                      text:
                          _feeExpired
                              ? '${currentCurrency()} ${(job['inspection_fee'] as Map)['amount'] ?? ''} was '
                                  'not paid in time. The request is still open.'
                              : 'The customer was asked to pay ${currentCurrency()} '
                                  '${(job['inspection_fee'] as Map)['amount'] ?? ''} in the app. '
                                  'The technician is assigned once it is paid'
                                  '${(job['inspection_fee'] as Map)['due_until'] != null ? ' (until ${QatarDate.formatShort((job['inspection_fee'] as Map)['due_until'])})' : ''}.',
                      actions: [
                        SmallAction(
                          label: 'Confirm without payment',
                          primary: true,
                          loading: _busy == 'fee',
                          onPressed: _waiveFee,
                        ),
                      ],
                    ),

                  if (holdPending)
                    _banner(
                      icon: Icons.pause_circle_outline,
                      title: 'Technician asks to put this job on hold',
                      text: [
                        (holdReq['reason'] ?? '').toString().trim().isEmpty
                            ? 'No reason given'
                            : holdReq['reason'].toString(),
                        if (holdReq['requested_at'] != null)
                          'Asked ${QatarDate.formatShort(holdReq['requested_at'])}',
                      ].join('\n'),
                      actions: [
                        SmallAction(
                          label: 'Approve hold',
                          primary: true,
                          loading: _busy == 'holdApprove',
                          onPressed: _busy == null ? _approveHold : null,
                        ),
                        SmallAction(
                          label: 'Refuse',
                          loading: _busy == 'holdReject',
                          onPressed: _busy == null ? _rejectHold : null,
                        ),
                      ],
                    ),

                  // Where the job is on its way, step by step.
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                    child: JourneyCard(
                      title: 'Progress',
                      trailing: source == '—' ? null : source,
                      child: JourneyTimeline(
                        journey: JobJourney.of(job),
                        technicianName: tech,
                      ),
                    ),
                  ),

                  if (_status == 'on_hold')
                    _banner(
                      icon:
                          garageAt
                              ? Icons.car_repair
                              : Icons.pause_circle_outline,
                      title: garageAt ? 'At the garage' : 'On hold',
                      text: [
                        (job['hold_reason'] ?? '').toString(),
                        if (job['scheduled_return_at'] != null)
                          'Back on ${QatarDate.formatDay(job['scheduled_return_at'])}',
                      ].where((s) => s.trim().isNotEmpty).join('\n'),
                      tone: AppColors.warning,
                    ),

                  if (_status == 'cancelled')
                    _banner(
                      icon: Icons.block,
                      title: 'Cancelled',
                      text: [
                        (job['cancellation_reason'] ?? '').toString(),
                        if (job['cancelled_at'] != null)
                          QatarDate.formatShort(job['cancelled_at']),
                      ].where((s) => s.trim().isNotEmpty).join('\n'),
                      tone: AppColors.muted,
                    ),

                  // Technician
                  const SectionLabel('Technician'),
                  ListGroup(
                    // The picker sits under the words, so its line does too.
                    lineIndent: canPick ? 16 : 59,
                    children: [
                      if (tech.isEmpty)
                        const ListRow(
                          leading: IconSquare(icon: Icons.person_outline),
                          title: 'No technician yet',
                          danger: true,
                        )
                      else
                        ListRow(
                          leading: InitialsCircle(
                            name: tech,
                            size: 34,
                            online:
                                techStatus == 'Online' ||
                                techStatus == 'On Job',
                          ),
                          title: tech,
                          subtitle: techStatus,
                        ),
                      if (canPick)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              TechnicianPicker(
                                jobType: job['jobType']?.toString(),
                                value: _pickedTechnician,
                                enabled: !_feeDue,
                                onChanged:
                                    (v) =>
                                        setState(() => _pickedTechnician = v),
                              ),
                              PrimaryButton(
                                label:
                                    _feeDue
                                        ? 'Assigned when the fee is paid'
                                        : 'Assign technician',
                                loading: _busy == 'assign',
                                onPressed:
                                    _feeDue ||
                                            _pickedTechnician == null ||
                                            _busy != null
                                        ? null
                                        : _assign,
                              ),
                            ],
                          ),
                        ),
                      if (canReassignJob(job))
                        _stepRow(
                          icon: Icons.swap_horiz,
                          title: 'Change technician',
                          loading: _busy == 'reassign',
                          onTap: _busy == null ? _reassign : null,
                        ),
                    ],
                  ),

                  // Details
                  const SectionLabel('Details'),
                  ListGroup(
                    lineIndent: 16,
                    children: [
                      KeyValueRow(
                        label: 'Phone',
                        value: (job['clientMobileNumber'] ?? '—').toString(),
                      ),
                      KeyValueRow(
                        label: 'Car',
                        value: vehicleOf(job).isEmpty ? '—' : vehicleOf(job),
                      ),
                      KeyValueRow(
                        label: 'Issue',
                        value: (job['issue'] ?? '—').toString(),
                      ),
                      _PlaceRow(
                        name: (job['location_label'] ?? '').toString().trim(),
                        location: (job['location'] ?? '—').toString(),
                        note: (job['customer_note'] ?? '').toString().trim(),
                        showChange: !_finished,
                        onChange: _busy == null ? _editLocation : null,
                      ),
                      KeyValueRow(label: 'Source', value: source),
                      KeyValueRow(
                        // The job's own price; with parts it is the
                        // Total under Job Pricing & Parts.
                        label: 'Base price',
                        value:
                            job['price'] == null
                                ? 'Not set'
                                : withCurrency('${job['price']}'),
                      ),
                      KeyValueRow(
                        label: 'Payment',
                        value: JobStatusLabels.labelFor(payment),
                      ),
                      if (job['completed_at'] != null)
                        KeyValueRow(
                          label: 'Completed',
                          value: QatarDate.formatDateTime(job['completed_at']),
                        ),
                    ],
                  ),

                  // Steps
                  if (steps.isNotEmpty) ...[
                    const SectionLabel('Actions'),
                    ListGroup(children: steps),
                  ],

                  // The rest of the website's job page: fee, payment &
                  // refunds, signature, notes, reassignments, pricing &
                  // parts, receipt.
                  if (_data != null)
                    JobMoreSections(
                      jobId: widget.jobId,
                      data: _data!,
                      onChanged: _load,
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// The top of the page, left-aligned: "service · date · #reference" in
  /// grey (without a typed reference, the short id the Jobs list shows), the
  /// client's name large, then the job status and payment pills.
  Widget _hero(
    Map<String, dynamic> job, {
    required String ref,
    required String payment,
  }) {
    final name = (job['clientName'] ?? 'Job').toString();
    final shortId = jobDisplayId(job);
    final line = [
      jobTypeLabel(job['jobType']?.toString()),
      QatarDate.formatDateTime(job['dateTime']),
      if (ref.isNotEmpty) '#$ref' else if (shortId != 'N/A') shortId,
    ].where((s) => s.isNotEmpty).join(' · ');
    return Padding(
      // With the list's own 4 above: 4 under the title bar.
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (line.isNotEmpty)
            Text(
              line,
              style: AdminTypography.body.copyWith(
                fontSize: 13.5,
                height: 1.35,
                color: AppColors.greyText,
              ),
            ),
          Padding(
            padding: const EdgeInsets.only(top: 2, bottom: 8),
            child: Text(
              name,
              style: AdminTypography.pageTitle.copyWith(
                fontSize: 26,
                height: 1.2,
                fontWeight: FontWeight.w700,
                color: AppColors.textPrimary,
              ),
            ),
          ),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              StatusPill(
                label: JobStatusLabels.labelFor(_status),
                status: _status,
              ),
              if (payment.trim().isNotEmpty)
                StatusPill(
                  label: JobStatusLabels.labelFor(payment),
                  status: payment,
                ),
            ],
          ),
        ],
      ),
    );
  }

  /// The rows of the Actions group, in the website's order; Cancel job last.
  /// Share (the job's details on WhatsApp) is there for every job, finished
  /// and cancelled ones too.
  List<Widget> _steps(
    Map<String, dynamic> job, {
    required bool holdPending,
    required bool garageAt,
  }) {
    final share = _stepRow(
      icon: Icons.share_outlined,
      title: 'Share',
      onTap: () => shareJobOnWhatsApp(context, job),
    );
    if (_finished && _status != 'completed') return [share];
    return [
      if (!_finished)
        _stepRow(
          icon: Icons.edit_outlined,
          title: 'Edit job',
          onTap:
              _busy == null
                  ? () async {
                    final changed = await Navigator.of(
                      context,
                    ).pushNamed(Routes.jobEditPath(widget.jobId));
                    if (changed == true) _load();
                  }
                  : null,
        ),
      share,
      if (!_isPaid && (_status != 'completed' || AdminRoles.currentIsFullAdmin))
        _stepRow(
          icon: Icons.payments_outlined,
          title: job['price'] == null ? 'Set price' : 'Change price',
          loading: _busy == 'price',
          onTap: _busy == null ? _setPrice : null,
        ),
      if (_holdable.contains(_status) && !holdPending)
        _stepRow(
          icon: Icons.pause_circle_outline,
          title: 'Put on hold',
          loading: _busy == 'hold',
          onTap: _busy == null ? _hold : null,
        ),
      if (_status == 'on_hold' && garageAt)
        _stepRow(
          icon: Icons.car_repair,
          title: 'Car is ready at the garage',
          main: true,
          loading: _busy == 'garage',
          onTap: _busy == null ? _garageReady : null,
        ),
      if (_status == 'on_hold' && !garageAt)
        _stepRow(
          icon: Icons.play_circle_outline,
          title: 'Resume job',
          main: true,
          loading: _busy == 'resume',
          onTap: _busy == null ? _resume : null,
        ),
      if (_completable.contains(_status) && (_technicianId ?? '').isNotEmpty)
        _stepRow(
          icon: Icons.task_alt,
          title: 'Mark completed',
          main: true,
          loading: _busy == 'complete',
          onTap: _busy == null ? _complete : null,
        ),
      if (!_finished)
        _stepRow(
          icon: Icons.close,
          title: 'Cancel job',
          danger: true,
          loading: _busy == 'cancel',
          onTap: _busy == null ? _cancel : null,
        ),
    ];
  }

  /// The job's point on the map, when it has a real one.
  (double, double)? _point(Map<String, dynamic> job) {
    final geo = job['locationCoordinates'];
    if (geo is Map &&
        geo['coordinates'] is List &&
        (geo['coordinates'] as List).length == 2) {
      final c = geo['coordinates'] as List;
      final lng = (c[0] as num?)?.toDouble();
      final lat = (c[1] as num?)?.toDouble();
      if (lat != null && lng != null && !(lat == 0 && lng == 0)) {
        return (lat, lng);
      }
    }
    return null;
  }

  bool _hasPlace(Map<String, dynamic> job) =>
      _point(job) != null ||
      (job['location'] ?? '').toString().trim().isNotEmpty;

  void _openJobMap(Map<String, dynamic> job) {
    final p = _point(job);
    if (p != null) {
      openMaps(context, lat: p.$1, lng: p.$2);
      return;
    }
    openMaps(context, query: job['location']?.toString());
  }

  /// A white rounded notice under the quick tiles. Red ring when the office
  /// must act (fee, hold request), amber for on hold, plain for cancelled.
  Widget _banner({
    required IconData icon,
    required String title,
    required String text,
    List<Widget> actions = const [],
    Color tone = AppColors.primary,
  }) {
    final urgent = tone == AppColors.primary;
    final warn = tone == AppColors.warning;
    final titleColor =
        urgent
            ? AppColors.primary
            : (warn ? const Color(0xFFB45309) : AppColors.textPrimary);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
      child: Container(
        padding: const EdgeInsets.fromLTRB(14, 14, 16, 14),
        decoration: BoxDecoration(
          color: warn ? const Color(0xFFFFF7E6) : AppColors.surface,
          borderRadius: BorderRadius.circular(AppRadii.card),
          border:
              urgent ? Border.all(color: AppColors.primary, width: 1.5) : null,
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 36,
              height: 36,
              decoration: BoxDecoration(
                color:
                    urgent
                        ? AppColors.primary
                        : (warn ? const Color(0xFFFDE7C2) : AppColors.softFill),
                shape: BoxShape.circle,
              ),
              alignment: Alignment.center,
              child: Icon(
                icon,
                size: 20,
                color:
                    urgent
                        ? Colors.white
                        : (warn ? const Color(0xFFB45309) : AppColors.greyText),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 7),
                    child: Text(
                      title,
                      style: AdminTypography.body.copyWith(
                        fontSize: 16,
                        height: 1.3,
                        fontWeight: FontWeight.w700,
                        color: titleColor,
                      ),
                    ),
                  ),
                  if (text.trim().isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      text,
                      style: AdminTypography.body.copyWith(
                        fontSize: 14,
                        height: 1.4,
                        color:
                            warn
                                ? const Color(0xFF7C4A03)
                                : const Color(0xFF374151),
                      ),
                    ),
                  ],
                  if (actions.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: Wrap(spacing: 8, runSpacing: 8, children: actions),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One row of an actions list: a grey icon square (red for the main step and
/// for Cancel), the step's name, an arrow; a spinner while it runs. Faded
/// while another step runs.
Widget _stepRow({
  required IconData icon,
  required String title,
  required VoidCallback? onTap,
  bool loading = false,
  bool main = false,
  bool danger = false,
}) {
  final row = ListRow(
    leading: IconSquare(
      icon: icon,
      color: main || danger ? AppColors.primary : null,
    ),
    title: title,
    danger: danger,
    onTap: loading ? null : onTap,
    chevron: !danger && !loading,
    trailing:
        loading
            ? const SizedBox(
              width: 18,
              height: 18,
              child: CircularProgressIndicator(strokeWidth: 2),
            )
            : null,
  );
  if (onTap == null && !loading) return Opacity(opacity: 0.45, child: row);
  return row;
}

/// The job's place in the Details list: the place name over the address or
/// map link, the customer's note about it, and "Change" while the job is
/// open.
class _PlaceRow extends StatelessWidget {
  const _PlaceRow({
    required this.name,
    required this.location,
    required this.note,
    required this.showChange,
    required this.onChange,
  });

  final String name;
  final String location;
  final String note;
  final bool showChange;
  final VoidCallback? onChange;

  @override
  Widget build(BuildContext context) {
    final value = AdminTypography.body.copyWith(
      fontSize: 15,
      height: 1.35,
      color: AppColors.textPrimary,
    );
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 13, 16, showChange ? 4 : 13),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 104,
            child: Text(
              'Place',
              style: AdminTypography.body.copyWith(
                fontSize: 15,
                height: 1.35,
                color: AppColors.greyText,
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                if (name.isNotEmpty)
                  Text(
                    name,
                    textAlign: TextAlign.right,
                    style: value.copyWith(fontWeight: FontWeight.w600),
                  ),
                Text(
                  location.trim().isEmpty ? '—' : location,
                  textAlign: TextAlign.right,
                  style: value,
                ),
                if (note.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Padding(
                          padding: EdgeInsets.only(top: 2, right: 6),
                          child: Icon(
                            Icons.sticky_note_2_outlined,
                            size: 16,
                            color: AppColors.greyText,
                          ),
                        ),
                        Flexible(
                          child: Text(
                            note,
                            textAlign: TextAlign.right,
                            style: value.copyWith(
                              fontSize: 14,
                              color: const Color(0xFF374151),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                if (showChange)
                  TextButton.icon(
                    onPressed: onChange,
                    style: TextButton.styleFrom(
                      padding: EdgeInsets.zero,
                      minimumSize: const Size(0, 40),
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    icon: const Icon(
                      Icons.edit_location_alt_outlined,
                      size: 18,
                    ),
                    label: const Text('Change'),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// --- Dialogs -----------------------------------------------------------------

/// Move the job to another technician. Like the website's window (12 Dec
/// 2026): it names the job first (a move once landed on the wrong job), says
/// where the current technician is with it, and when they are on the way or
/// at the customer it needs the "Yes, take this job from …" tick.
class _ReassignDialog extends StatefulWidget {
  const _ReassignDialog({required this.job, this.currentTechnicianId});

  /// The job as the page showed it when the window opened.
  final Map<String, dynamic> job;
  final String? currentTechnicianId;

  @override
  State<_ReassignDialog> createState() => _ReassignDialogState();
}

class _ReassignDialogState extends State<_ReassignDialog> {
  String? _tech;
  String _reason = kJobReassignReasons.first.value;
  final _note = TextEditingController();
  bool _takeConfirmed = false;
  String? _error;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  String get _currentName {
    final name = technicianNameOf(widget.job);
    return name.isEmpty ? 'the current technician' : name;
  }

  bool get _onTheWay => isOnTheWay(widget.job['job_status']?.toString());

  Widget _jobCard() {
    final job = widget.job;
    final title = [job['jobType'], job['subSource']]
        .map((v) => (v ?? '').toString().trim())
        .where((v) => v.isNotEmpty)
        .join(' · ');
    final client = (job['clientName'] ?? '').toString().trim();
    final facts = [
      'Job ID ${jobDisplayId(job)}',
      if (client.isNotEmpty) client,
    ].join(' · ');
    return Container(
      key: const ValueKey('reassign-job-card'),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title.isEmpty ? 'Job' : title,
            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15),
          ),
          const SizedBox(height: 2),
          Text(
            facts,
            style: const TextStyle(color: AppColors.muted, fontSize: 13),
          ),
          const SizedBox(height: 6),
          Text.rich(
            TextSpan(
              text: 'Now with ',
              children: [
                TextSpan(
                  text: _currentName,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ],
            ),
            style: const TextStyle(fontSize: 13),
          ),
        ],
      ),
    );
  }

  Widget? _stepBanner() {
    final step = reassignStep(widget.job, _currentName);
    if (step == null) return null;
    final tone = step.warn ? AppColors.warning : AppColors.info;
    return Container(
      key: const ValueKey('reassign-step'),
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: tone.withValues(alpha: 0.10),
        border: Border.all(color: tone.withValues(alpha: 0.45)),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(
        step.warn
            ? '${step.text} Moving the job takes it away from them.'
            : step.text,
        style: const TextStyle(fontSize: 13, height: 1.35),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final banner = _stepBanner();
    return AlertDialog(
      title: const Text('Change technician'),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              _jobCard(),
              if (banner != null) banner,
              const SizedBox(height: 8),
              TechnicianPicker(
                jobType: widget.job['jobType']?.toString(),
                value: _tech,
                excludeId: widget.currentTechnicianId,
                label: 'New technician',
                onChanged: (v) => setState(() => _tech = v),
              ),
              DropdownButtonFormField<String>(
                // Keeps the keyboard from jumping back to the last text box.
                onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
                initialValue: _reason,
                // Long reasons ran off the edge of the window on phones.
                isExpanded: true,
                decoration: const InputDecoration(labelText: 'Reason'),
                items:
                    kJobReassignReasons
                        .map(
                          (r) => DropdownMenuItem(
                            value: r.value,
                            child: Text(
                              r.label,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        )
                        .toList(),
                onChanged: (v) => setState(() => _reason = v ?? _reason),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _note,
                maxLines: 2,
                minLines: 1,
                maxLength: 500,
                decoration: InputDecoration(
                  labelText:
                      _reason == 'other'
                          ? 'Note (required)'
                          : 'Note (optional)',
                  counterText: '',
                ),
              ),
              if (_onTheWay)
                CheckboxListTile(
                  key: const ValueKey('reassign-take-confirm'),
                  value: _takeConfirmed,
                  onChanged:
                      (v) => setState(() {
                        _takeConfirmed = v ?? false;
                        if (_takeConfirmed) _error = null;
                      }),
                  controlAffinity: ListTileControlAffinity.leading,
                  contentPadding: EdgeInsets.zero,
                  dense: true,
                  activeColor: AppColors.primary,
                  title: Text.rich(
                    TextSpan(
                      text: 'Yes, take this job from ',
                      children: [
                        TextSpan(
                          text: _currentName,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ],
                    ),
                    style: const TextStyle(fontSize: 14),
                  ),
                ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                ),
              const Padding(
                padding: EdgeInsets.only(top: 10),
                child: Text(
                  'The job goes back to Assigned and both technicians are told.',
                  style: TextStyle(color: AppColors.muted, fontSize: 12),
                ),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back'),
        ),
        FilledButton(
          onPressed: () {
            if (_tech == null || _tech!.isEmpty) {
              setState(() => _error = 'Pick the new technician');
              return;
            }
            if (_reason == 'other' && _note.text.trim().isEmpty) {
              setState(() => _error = 'Say why in the note');
              return;
            }
            if (_onTheWay && !_takeConfirmed) {
              setState(
                () =>
                    _error =
                        'Tick the box to take the job from $_currentName',
              );
              return;
            }
            Navigator.pop(context, {
              'technician_id': _tech,
              'reason': _reason,
              if (_note.text.trim().isNotEmpty)
                'reason_note': _note.text.trim(),
              if (_onTheWay) 'confirm_on_the_way': true,
            });
          },
          child: const Text('Change'),
        ),
      ],
    );
  }
}

class _HoldDialog extends StatefulWidget {
  const _HoldDialog();

  @override
  State<_HoldDialog> createState() => _HoldDialogState();
}

class _HoldDialogState extends State<_HoldDialog> {
  final _reason = TextEditingController();
  DateTime? _returnDay;
  String? _error;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Put job on hold'),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Dispatch and the technician see this reason on the job.',
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _reason,
              autofocus: true,
              maxLines: 3,
              minLines: 2,
              maxLength: 2000,
              decoration: InputDecoration(
                labelText: 'Reason',
                hintText: 'Car sent to garage for 2-day maintenance',
                errorText: _error,
                counterText: '',
              ),
            ),
            const SizedBox(height: 4),
            OutlinedButton.icon(
              icon: const Icon(Icons.event_outlined, size: 18),
              label: Text(
                _returnDay == null
                    ? 'Return day (optional)'
                    : 'Back on ${QatarDate.toLocalDateString(_returnDay!)}',
              ),
              onPressed: () async {
                final now = DateTime.now();
                final d = await showDatePicker(
                  context: context,
                  firstDate: DateTime(now.year, now.month, now.day),
                  lastDate: now.add(const Duration(days: 365)),
                  initialDate: _returnDay ?? now,
                );
                if (d != null) setState(() => _returnDay = d);
              },
            ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back'),
        ),
        FilledButton(
          onPressed: () {
            final reason = _reason.text.trim();
            if (reason.isEmpty) {
              setState(() => _error = 'Enter a reason');
              return;
            }
            Navigator.pop(context, {
              'reason': reason,
              // A day, as the website sends it (YYYY-MM-DD).
              if (_returnDay != null)
                'scheduled_return_at': QatarDate.toLocalDateString(_returnDay!),
            });
          },
          child: const Text('Confirm hold'),
        ),
      ],
    );
  }
}

class _LocationDialog extends StatefulWidget {
  const _LocationDialog({
    required this.jobId,
    required this.location,
    required this.label,
  });
  final String jobId;
  final String location;
  final String label;

  @override
  State<_LocationDialog> createState() => _LocationDialogState();
}

class _LocationDialogState extends State<_LocationDialog> {
  late final _loc = TextEditingController(text: widget.location);
  late final _label = TextEditingController(text: widget.label);

  @override
  void initState() {
    super.initState();
    _loc.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _loc.dispose();
    _label.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Change the place'),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: _loc,
                maxLines: 3,
                minLines: 1,
                decoration: const InputDecoration(
                  labelText: 'Location',
                  hintText: 'Map link, coordinates or address',
                ),
              ),
              LocationPreview(value: _loc.text, jobId: widget.jobId),
              const SizedBox(height: 8),
              TextField(
                controller: _label,
                maxLength: 500,
                decoration: const InputDecoration(
                  labelText: 'Place name for the technician',
                  counterText: '',
                ),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back'),
        ),
        FilledButton(
          onPressed: () {
            final loc = _loc.text.trim();
            if (loc.isEmpty) return;
            Navigator.pop(context, {
              'location': loc,
              'location_label': _label.text.trim(),
            });
          },
          child: const Text('Save'),
        ),
      ],
    );
  }
}

class _CompleteDialog extends StatefulWidget {
  const _CompleteDialog();

  @override
  State<_CompleteDialog> createState() => _CompleteDialogState();
}

class _CompleteDialogState extends State<_CompleteDialog> {
  final _ref = TextEditingController();
  final _notes = TextEditingController();

  @override
  void dispose() {
    _ref.dispose();
    _notes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Mark job as completed'),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'This closes the job. If nobody collected yet, the customer '
                'still owes the bill ("pay later").',
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _ref,
                maxLength: 64,
                decoration: const InputDecoration(
                  labelText: 'Job reference (optional)',
                ),
              ),
              TextField(
                controller: _notes,
                maxLines: 3,
                minLines: 1,
                maxLength: 2000,
                decoration: const InputDecoration(
                  labelText: 'Notes (optional)',
                ),
              ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back'),
        ),
        FilledButton(
          onPressed:
              () => Navigator.pop(context, {
                if (_notes.text.trim().isNotEmpty)
                  'completion_notes': _notes.text.trim(),
                if (_ref.text.trim().isNotEmpty)
                  'job_reference': _ref.text.trim(),
              }),
          child: const Text('Mark completed'),
        ),
      ],
    );
  }
}

class _CancelDialog extends StatefulWidget {
  const _CancelDialog({required this.paid});
  final bool paid;

  @override
  State<_CancelDialog> createState() => _CancelDialogState();
}

class _CancelDialogState extends State<_CancelDialog> {
  final _reason = TextEditingController();
  final _amount = TextEditingController();
  final _refundReason = TextEditingController();
  String _refund = 'full';
  String? _error;

  @override
  void dispose() {
    _reason.dispose();
    _amount.dispose();
    _refundReason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Cancel job'),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'The technician is released and the customer is told.',
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _reason,
                autofocus: true,
                maxLength: 500,
                decoration: const InputDecoration(
                  labelText: 'Reason',
                  counterText: '',
                ),
              ),
              if (widget.paid) ...[
                const SizedBox(height: 12),
                Text(
                  'This job is paid. What happens to the money?',
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                RadioGroup<String>(
                  groupValue: _refund,
                  onChanged: (v) => setState(() => _refund = v ?? 'full'),
                  child: const Column(
                    children: [
                      RadioListTile<String>(
                        value: 'full',
                        title: Text('Full refund'),
                        dense: true,
                      ),
                      RadioListTile<String>(
                        value: 'partial',
                        title: Text('Partial refund'),
                        dense: true,
                      ),
                      RadioListTile<String>(
                        value: 'none',
                        title: Text('No refund'),
                        dense: true,
                      ),
                    ],
                  ),
                ),
                if (_refund == 'partial')
                  TextField(
                    controller: _amount,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: 'Refund amount (${currentCurrency()})',
                    ),
                  ),
                TextField(
                  controller: _refundReason,
                  decoration: const InputDecoration(
                    labelText: 'Refund reason (for finance)',
                  ),
                ),
              ],
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    _error!,
                    style: const TextStyle(color: AppColors.danger),
                  ),
                ),
            ],
          ),
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Back'),
        ),
        FilledButton(
          style: FilledButton.styleFrom(backgroundColor: AppColors.danger),
          onPressed: () {
            final reason = _reason.text.trim();
            if (reason.isEmpty) {
              setState(() => _error = 'Enter a reason');
              return;
            }
            final body = <String, dynamic>{'reason': reason};
            if (widget.paid) {
              body['refund'] = _refund;
              body['refund_reason'] =
                  _refundReason.text.trim().isEmpty
                      ? reason
                      : _refundReason.text.trim();
              if (_refund == 'partial') {
                final amount = double.tryParse(_amount.text.trim());
                if (amount == null || amount <= 0) {
                  setState(() => _error = 'Enter the refund amount');
                  return;
                }
                body['refund_amount'] = amount;
              }
            }
            Navigator.pop(context, body);
          },
          child: const Text('Cancel job'),
        ),
      ],
    );
  }
}
