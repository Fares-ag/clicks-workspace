import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'money_ui.dart';
import 'payments_api.dart';

const _banners = {
  'requested': (
    Tone.pending,
    'Waiting for a Super Admin (or finance admin) other than the requester to approve or reject it. No money has moved.',
  ),
  'processing': (
    Tone.info,
    'Sent to SkipCash — awaiting confirmation. The credit note and the job\'s payment status update when SkipCash confirms the refund.',
  ),
  'failed': (
    Tone.danger,
    'The refund did not go through. Retry it, or refund in the SkipCash portal / by cash and record the reference.',
  ),
  'succeeded': (Tone.success, 'Refunded.'),
  'rejected': (Tone.muted, 'Rejected.'),
};

/// Refund case detail with approve / reject / credit note.
Future<void> showRefundDetail(BuildContext context, String refundId) {
  return showMoneySheet<void>(
    context,
    title: 'Refund',
    builder: (_) => _RefundDetail(refundId: refundId),
  );
}

class _RefundDetail extends StatefulWidget {
  const _RefundDetail({required this.refundId});
  final String refundId;

  @override
  State<_RefundDetail> createState() => _RefundDetailState();
}

class _RefundDetailState extends State<_RefundDetail> {
  Map<String, dynamic>? _refund;
  bool _loading = true;
  String? _error;
  bool _downloading = false;
  final String _myId = myAdminId();

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() => _loading = true);
    final res = await DioHelper.getWithMemory(
      url: PaymentsApi.refund(widget.refundId),
      onData: (data) {
        if (mounted) setState(() => _refund = mapOf(mapOf(data)?['refund']));
      },
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      _error =
          DioHelper.isOk(res)
              ? null
              : (DioHelper.errorMessage(res) ?? 'Refund not found.');
    });
  }

  void _done() => _load();

  Future<void> _approve(Map<String, dynamic> refund) async {
    final manual = textOf(refund, 'method') == 'manual';
    final failed = textOf(refund, 'status') == 'failed';
    final amount = formatMoney(refund['amount']);
    final requester = actorLabel(refund['requested_by'], _myId);
    final intro =
        manual
            ? 'Approve a refund of $amount. This payment was not taken by card: refund the customer yourself '
                '(cash / bank / wallet) and record the reference.'
            : failed
            ? 'The last SkipCash attempt failed: ${textOf(refund, 'error').isEmpty ? 'unknown error' : textOf(refund, 'error')}. '
                'Leave the reference empty to retry at SkipCash, or refund in the SkipCash portal and enter its reference to close the case.'
            : 'Approve a refund of $amount. It is sent to SkipCash and stays "awaiting confirmation" until '
                'SkipCash confirms it; the credit note is issued then.';
    final res = await showPaymentForm(
      context,
      title: failed ? 'Retry / complete refund' : 'Approve refund',
      intro: intro,
      fields:
          manual || failed
              ? [
                PayField(
                  'manual_reference',
                  'Refund reference',
                  required: manual,
                ),
              ]
              : const [],
      confirmLabel: failed && !manual ? 'Submit' : 'Approve',
      confirm:
          (v) => (
            failed ? 'Retry / complete this refund?' : 'Approve this refund?',
            '$amount to the customer of ${jobLabel(refund)}. Requested by $requester.'
                '${v['manual_reference']?.isNotEmpty == true ? ' Reference: ${v['manual_reference']}.' : (manual ? '' : ' Money goes back through SkipCash.')}',
          ),
      submit:
          (v) => DioHelper.postData(
            url: PaymentsApi.approve(textOf(refund, '_id')),
            data:
                v['manual_reference']?.isNotEmpty == true
                    ? {'manual_reference': v['manual_reference']}
                    : {},
          ),
      // A failed SkipCash call still moved the case to `failed`.
      onFailed: _done,
    );
    if (res != null && mounted) {
      showToast(context, 'Refund approved');
      _done();
    }
  }

  Future<void> _reject(Map<String, dynamic> refund) async {
    final amount = formatMoney(refund['amount']);
    final res = await showPaymentForm(
      context,
      title: 'Reject refund',
      intro: 'Close this case without refunding $amount.',
      fields: const [
        PayField('reason', 'Reason', required: true, multiline: true),
      ],
      confirmLabel: 'Reject',
      danger: true,
      confirm:
          (v) => (
            'Reject this refund?',
            '$amount on ${jobLabel(refund)}, requested by ${actorLabel(refund['requested_by'], _myId)}. '
                'No money is refunded. Reason: ${v['reason']}',
          ),
      submit:
          (v) => DioHelper.postData(
            url: PaymentsApi.reject(textOf(refund, '_id')),
            data: {'reason': v['reason']},
          ),
    );
    if (res != null && mounted) {
      showToast(context, 'Refund rejected');
      _done();
    }
  }

  @override
  Widget build(BuildContext context) {
    final refund = _refund;
    if (refund == null) {
      return Padding(
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: Center(
          child:
              _loading
                  ? const CircularProgressIndicator(strokeWidth: 2)
                  : Text(
                    _error ?? 'Refund not found.',
                    style: const TextStyle(color: AppColors.danger),
                  ),
        ),
      );
    }
    return _body(refund);
  }

  Widget _body(Map<String, dynamic> refund) {
    final status = textOf(refund, 'status');
    final st = refundStatus(status);
    final banner = _banners[status];
    final job = mapOf(refund['job']);
    final approver = iAmRefundApprover;
    final requesterId = textOf(mapOf(refund['requested_by']), 'id');
    final iRequested = requesterId.isNotEmpty && requesterId == _myId;
    final jobId = jobIdOf(refund);
    final open = isRefundOpen(status);

    final rows = <(String, String)>[
      ('Status', st.$1),
      ('Amount', formatMoney(refund['amount'])),
      (
        textOf(refund, 'kind') == 'membership' ? 'Membership' : 'Job',
        jobLabel(refund),
      ),
      if (job != null)
        (
          'Job payment',
          [
            textOf(job, 'payment_status'),
            textOf(job, 'payment_method'),
            if ((moneyNum(job['refunded_amount']) ?? 0) > 0)
              'refunded ${formatMoney(job['refunded_amount'])}',
          ].where((s) => s.isNotEmpty).join(' · '),
        ),
      (
        'Reason',
        textOf(refund, 'reason').isEmpty ? '—' : textOf(refund, 'reason'),
      ),
      (
        'Method',
        textOf(refund, 'method') == 'manual'
            ? 'Manual (cash / bank / portal reference)'
            : 'SkipCash card refund',
      ),
      (
        'Source',
        textOf(refund, 'source').isEmpty ? '—' : textOf(refund, 'source'),
      ),
      (
        'Requested by',
        '${actorLabel(refund['requested_by'], _myId)} · ${QatarDate.formatDateTime(refund['createdAt'])}',
      ),
      if (refund['approved_by'] != null)
        (
          'Approved by',
          '${actorLabel(refund['approved_by'], _myId)} · ${QatarDate.formatDateTime(refund['approved_at'])}',
        ),
      if (refund['provider_submitted_at'] != null)
        (
          'Sent to SkipCash',
          QatarDate.formatDateTime(refund['provider_submitted_at']),
        ),
      if (textOf(refund, 'provider_refund_id').isNotEmpty)
        ('SkipCash refund id', textOf(refund, 'provider_refund_id')),
      if (refund['provider_confirmed_at'] != null)
        (
          'Confirmed by SkipCash',
          QatarDate.formatDateTime(refund['provider_confirmed_at']),
        ),
      if (textOf(refund, 'manual_reference').isNotEmpty)
        ('Manual reference', textOf(refund, 'manual_reference')),
      if (refund['completed_at'] != null)
        ('Completed', QatarDate.formatDateTime(refund['completed_at'])),
      if (textOf(refund, 'error').isNotEmpty)
        ('Last error', textOf(refund, 'error')),
      if (refund['rejected_by'] != null)
        ('Rejected by', actorLabel(refund['rejected_by'], _myId)),
      if (textOf(refund, 'rejection_reason').isNotEmpty)
        ('Rejection reason', textOf(refund, 'rejection_reason')),
      if (textOf(refund, 'credit_note_number').isNotEmpty)
        ('Credit note', textOf(refund, 'credit_note_number')),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Refund ${formatMoney(refund['amount'])}',
                style: AdminTypography.heading,
              ),
            ),
            ToneBadge(st.$2, tone: st.$3),
          ],
        ),
        const SizedBox(height: AppSpacing.sm),
        if (banner != null) ToneBanner(banner.$2, tone: banner.$1),
        DetailRows(rows, errorLabels: const {'Last error'}),
        const SizedBox(height: AppSpacing.md),
        if (open && !approver)
          const ToneBanner(
            'Only a Super Admin who did not request this refund can approve or reject it.',
            tone: Tone.muted,
          ),
        if (open && approver && iRequested)
          const ToneBanner(
            'You requested this refund, so you cannot approve it — ask another Super Admin.',
            tone: Tone.danger,
          ),
        CardActions(
          children: [
            if (jobId != null)
              SmallAction(
                label: 'Open job',
                icon: Icons.work_outline,
                onPressed: () => openJob(context, jobId),
              ),
            if (hasCreditNote(refund))
              SmallAction(
                label: 'Download credit note',
                icon: Icons.download_outlined,
                loading: _downloading,
                onPressed: () async {
                  setState(() => _downloading = true);
                  await downloadCreditNote(context, refund);
                  if (mounted) setState(() => _downloading = false);
                },
              ),
            if (open && approver) ...[
              SmallAction(label: 'Reject', onPressed: () => _reject(refund)),
              SmallAction(
                label: status == 'failed' ? 'Retry / complete' : 'Approve',
                primary: true,
                // Two-person rule: the requester never approves their own case.
                onPressed: iRequested ? null : () => _approve(refund),
              ),
            ],
          ],
        ),
      ],
    );
  }
}
