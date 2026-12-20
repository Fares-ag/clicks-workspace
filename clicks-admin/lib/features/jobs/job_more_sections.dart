import 'dart:convert';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/app_list.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/constants/job_reassign_reasons.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../payments/money_ui.dart';
import '../payments/payments_api.dart';
import '../payments/refund_detail_sheet.dart';

/// Words in the dialogs.
final TextStyle _muted = AdminTypography.body.copyWith(color: AppColors.muted);

/// Words inside the white lists (the app look: 15 px, never cramped).
final TextStyle _rowText = AdminTypography.body.copyWith(
  fontSize: 15,
  height: 1.4,
  color: AppColors.textPrimary,
);
final TextStyle _rowStrong = _rowText.copyWith(fontWeight: FontWeight.w600);
final TextStyle _rowMuted = _rowText.copyWith(color: AppColors.greyText);

/// The lower half of the website's job page, for the phone: inspection fee
/// state and receipt, payment & refunds (full admins), customer signature,
/// internal notes from the lead, completion notes, reassignment history,
/// pricing & parts, and the receipt download. Each is a grey label over a
/// white rounded list, as the rest of the page (design version 1).
///
/// [data] is the whole `GET /jobs/:id` answer (`job`, `repairs`,
/// `financials`, `archived`), so nothing here loads the job twice.
class JobMoreSections extends StatefulWidget {
  const JobMoreSections({
    super.key,
    required this.jobId,
    required this.data,
    required this.onChanged,
  });

  final String jobId;
  final Map<String, dynamic> data;
  final Future<void> Function() onChanged;

  @override
  State<JobMoreSections> createState() => _JobMoreSectionsState();
}

class _JobMoreSectionsState extends State<JobMoreSections> {
  List<Map<String, dynamic>> _refunds = const [];
  String? _busy;

  bool get _fullAdmin => AdminRoles.currentIsFullAdmin;
  Map<String, dynamic> get _job => mapOf(widget.data['job']) ?? const {};

  @override
  void initState() {
    super.initState();
    _loadRefunds();
  }

  @override
  void didUpdateWidget(covariant JobMoreSections old) {
    super.didUpdateWidget(old);
    // The job changed (payment, refund decision): its refund cases may too.
    if (!identical(old.data, widget.data)) _loadRefunds();
  }

  Future<void> _loadRefunds() async {
    if (!_fullAdmin) return;
    await DioHelper.getWithMemory(
      url: PaymentsApi.refunds,
      query: {'job_id': widget.jobId, 'page': 1, 'limit': 50},
      onData: (data) {
        if (!mounted || data is! Map) return;
        final list = data['refunds'];
        setState(() {
          _refunds =
              list is List
                  ? list
                      .whereType<Map>()
                      .map((e) => Map<String, dynamic>.from(e))
                      .toList()
                  : const [];
        });
      },
    );
  }

  Future<void> _changed() async {
    await widget.onChanged();
    await _loadRefunds();
  }

  // --- Downloads ----------------------------------------------------------

  Future<void> _savePdf(String url, String fileName, String what) async {
    setState(() => _busy = what);
    final res = await DioHelper.getBytes(url: url);
    if (!mounted) return;
    setState(() => _busy = null);
    final bytes = res.data;
    final isPdf =
        bytes != null &&
        bytes.length > 8 &&
        String.fromCharCodes(bytes.take(5)) == '%PDF-';
    if (!DioHelper.isOk(res) || !isPdf) {
      final msg = DioHelper.errorMessage(res);
      showToast(
        context,
        'Could not download the $what${msg == null ? '' : ': $msg'}',
        error: true,
      );
      return;
    }
    try {
      final saved = await FilePicker.saveFile(
        fileName: fileName,
        bytes: Uint8List.fromList(bytes),
        mimeType: 'application/pdf',
        dialogTitle: 'Save the $what',
      );
      if (!mounted) return;
      if (saved != null) showToast(context, '${_cap(what)} saved');
    } catch (_) {
      if (mounted) {
        showToast(context, 'This phone could not save the file', error: true);
      }
    }
  }

  String get _refForFile => (textOf(_job, 'job_reference').isNotEmpty
          ? textOf(_job, 'job_reference')
          : widget.jobId)
      .replaceAll(RegExp(r'[^\w.-]+'), '-');

  Future<void> _downloadReceipt() => _savePdf(
    '/receipts/job/${widget.jobId}/download',
    'sanad-receipt-$_refForFile.pdf',
    'receipt',
  );

  Future<void> _downloadFeeReceipt() => _savePdf(
    '/receipts/job/${widget.jobId}/inspection-fee/download',
    'sanad-inspection-fee-receipt-$_refForFile.pdf',
    'fee receipt',
  );

  // --- Payment actions ----------------------------------------------------

  Future<void> _markPaid() async {
    final done = await showDialog<String>(
      context: context,
      builder: (_) => _MarkPaidDialog(jobId: widget.jobId),
    );
    if (done == null || !mounted) return;
    showToast(context, done);
    await _changed();
  }

  Future<void> _requestRefund() async {
    final ok = await requestRefund(
      context,
      jobId: widget.jobId,
      label:
          textOf(_job, 'job_reference').isEmpty
              ? null
              : 'Job ${textOf(_job, 'job_reference')}',
    );
    if (!ok || !mounted) return;
    showToast(
      context,
      'Refund requested. Another Super Admin must approve it.',
    );
    await _changed();
  }

  Future<void> _openRefund(String id) async {
    await showRefundDetail(context, id);
    if (mounted) await _changed();
  }

  // --- Build ----------------------------------------------------------------

  @override
  Widget build(BuildContext context) {
    final job = _job;
    final status = textOf(job, 'job_status');
    final fee = mapOf(job['inspection_fee']);
    final feeStatus = textOf(fee, 'status');
    final hasFeeReceipt =
        textOf(fee, 'attempt_id').isNotEmpty &&
        (feeStatus == 'paid' || feeStatus == 'refunded');
    final feeLine = _feeView(job);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.data['archived'] == true || job['archived'] == true)
          _note(
            'This job was deleted. It is shown for reference only; nothing on '
            'it can be changed.',
            tone: Tone.muted,
          ),

        // Inspection fee (except while it can still be confirmed without
        // payment: the page's banner above shows that, with its button).
        if (feeLine != null &&
            feeStatus != 'due' &&
            !(feeStatus == 'expired' && status != 'cancelled'))
          _section('Inspection fee', [
            _block(
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(feeLine.$1, style: _rowStrong),
                        if (feeLine.$2.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(feeLine.$2, style: _rowMuted),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(width: 10),
                  _TonePill(feeLine.$3, tone: feeLine.$4),
                ],
              ),
            ),
            if (hasFeeReceipt)
              _actionRow(
                icon: Icons.receipt_long_outlined,
                title: 'Fee receipt',
                loading: _busy == 'fee receipt',
                onTap: _busy == null ? _downloadFeeReceipt : null,
              ),
          ]),

        if (_fullAdmin) _paymentSection(job, status),

        if (const ['arrived', 'in_progress', 'completed'].contains(status))
          _signatureSection(job),

        _internalNotes(job),

        if (status == 'completed') _completionNotes(job),

        _reassignments(job),

        _pricing(),

        if (status == 'completed')
          Padding(
            padding: const EdgeInsets.only(top: 20),
            child: ListGroup(
              children: [
                _actionRow(
                  icon: Icons.download_outlined,
                  title:
                      _busy == 'receipt'
                          ? 'Downloading...'
                          : 'Download Receipt',
                  main: true,
                  loading: _busy == 'receipt',
                  onTap: _busy == null ? _downloadReceipt : null,
                ),
              ],
            ),
          ),
      ],
    );
  }

  Widget _paymentSection(Map<String, dynamic> job, String status) {
    final payment =
        textOf(job, 'payment_status').isEmpty
            ? 'unpaid'
            : textOf(job, 'payment_status');
    final paid = payment == 'paid' || payment == 'partially_refunded';
    final canMarkPaid = payment == 'unpaid' && status != 'cancelled';
    final decision = mapOf(job['cancellation_refund']);
    final refunded = moneyNum(job['refunded_amount']) ?? 0;
    const decisionLabel = {
      'full': 'Full refund',
      'partial': 'Partial refund',
      'none': 'No refund',
    };

    return _section(
      'Payment & refunds',
      [
        _block(
          Text.rich(
            TextSpan(
              style: _rowText,
              children: [
                const TextSpan(text: 'Payment: '),
                TextSpan(text: payment, style: _rowStrong),
                if (textOf(job, 'payment_method').isNotEmpty)
                  TextSpan(
                    text:
                        ' via ${textOf(job, 'payment_method').replaceAll('_', ' ')}',
                  ),
                if (refunded > 0)
                  TextSpan(text: ' · refunded ${formatMoney(refunded)}'),
              ],
            ),
          ),
        ),
        if (textOf(decision, 'decision').isNotEmpty)
          _block(
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Cancelled with: '
                  '${decisionLabel[textOf(decision, 'decision')] ?? textOf(decision, 'decision')}'
                  '${textOf(decision, 'decision') == 'partial' ? ' of ${formatMoney(decision?['amount'])}' : ''}'
                  '${textOf(decision, 'reason').isNotEmpty ? ' — ${textOf(decision, 'reason')}' : ''}',
                  style: _rowText,
                ),
                if (textOf(decision, 'request_error').isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(
                      'The refund case could not be opened automatically: '
                      '${textOf(decision, 'request_error')}. Request it manually below.',
                      style: _rowText.copyWith(color: AppColors.danger),
                    ),
                  ),
              ],
            ),
          ),
        for (final r in _refunds)
          InkWell(
            onTap: () => _openRefund(textOf(r, '_id')),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
              child: Row(
                children: [
                  Expanded(
                    child: Text.rich(
                      TextSpan(
                        style: _rowText,
                        children: [
                          TextSpan(
                            text: formatMoney(r['amount']),
                            style: _rowStrong,
                          ),
                          TextSpan(text: ' · ${textOf(r, 'reason')}'),
                          TextSpan(
                            text:
                                ' · ${QatarDate.formatDateTime(r['createdAt'])}',
                            style: _rowMuted,
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  _TonePill(
                    refundStatus(textOf(r, 'status')).$2,
                    tone: refundStatus(textOf(r, 'status')).$3,
                  ),
                  const SizedBox(width: 4),
                  const Icon(
                    Icons.chevron_right_rounded,
                    size: 22,
                    color: AppColors.chevron,
                  ),
                ],
              ),
            ),
          ),
      ],
      after: [
        if (canMarkPaid)
          _actionRow(
            icon: Icons.price_check,
            title: 'Mark paid / waive',
            onTap: _busy == null ? _markPaid : null,
          ),
        if (paid)
          _actionRow(
            icon: Icons.undo,
            title: 'Request refund',
            onTap: _busy == null ? _requestRefund : null,
          ),
      ],
    );
  }

  Widget _signatureSection(Map<String, dynamic> job) {
    final url = textOf(job, 'customerSignatureUrl');
    final cleared = job['customerSignatureInvalidatedAt'];
    Widget body;
    if (url.isNotEmpty) {
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            height: 140,
            width: double.infinity,
            decoration: BoxDecoration(
              color: Colors.white,
              border: Border.all(color: AppColors.rowLine),
              borderRadius: BorderRadius.circular(12),
            ),
            padding: const EdgeInsets.all(8),
            child: _picture(url, fit: BoxFit.contain),
          ),
          if (job['customerSignedAt'] != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                'Signed ${QatarDate.formatDateTime(job['customerSignedAt'])}',
                style: _rowMuted,
              ),
            ),
        ],
      );
    } else if (cleared != null) {
      body = Text(
        'Signature cleared — technician must re-collect before completing '
        'the job.\nCleared ${QatarDate.formatDateTime(cleared)}',
        style: _rowText.copyWith(color: const Color(0xFFB54708)),
      );
    } else {
      body = Text('Not signed yet', style: _rowMuted);
    }
    return _section('Customer signature', [_block(body)]);
  }

  Widget _internalNotes(Map<String, dynamic> job) {
    final lead = job['lead_id'];
    final leadId =
        lead is Map ? (lead['_id'] ?? '').toString() : (lead ?? '').toString();
    if (leadId.isEmpty || leadId == 'null') return const SizedBox.shrink();
    final notes =
        lead is Map ? (lead['internalNotes'] ?? '').toString().trim() : '';
    return _section('Internal notes', [
      _block(
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'From the lead record — edit on the lead page.',
              style: _rowMuted.copyWith(fontSize: 13),
            ),
            const SizedBox(height: 6),
            Text(
              notes.isEmpty ? 'No internal notes on this lead.' : notes,
              style: notes.isEmpty ? _rowMuted : _rowText,
            ),
          ],
        ),
      ),
      ListRow(
        title: 'View lead',
        onTap:
            () =>
                Navigator.of(context).pushNamed(Routes.leadDetailPath(leadId)),
      ),
    ]);
  }

  Widget _completionNotes(Map<String, dynamic> job) {
    final notes = textOf(job, 'completion_notes');
    final tech = mapOf(job['assignedTechnician']);
    final who =
        tech != null
            ? '${textOf(tech, 'firstName')} ${textOf(tech, 'lastName')}'.trim()
            : textOf(job, 'legacyTechnicianName');
    return _section('Technician completion notes', [
      _block(
        notes.isEmpty
            ? Text('No notes provided', style: _rowMuted)
            : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  [
                    who.isEmpty ? 'Technician' : who,
                    if (job['completed_at'] != null)
                      QatarDate.formatDateTime(job['completed_at']),
                  ].join(' · '),
                  style: _rowMuted.copyWith(fontSize: 13),
                ),
                const SizedBox(height: 4),
                Text(notes, style: _rowText),
              ],
            ),
      ),
    ]);
  }

  Widget _reassignments(Map<String, dynamic> job) {
    final list = job['reassignment_history'];
    if (list is! List || list.isEmpty) return const SizedBox.shrink();
    String name(dynamic t) {
      final m = mapOf(t);
      if (m == null) return '—';
      final n = '${textOf(m, 'firstName')} ${textOf(m, 'lastName')}'.trim();
      return n.isEmpty ? '—' : n;
    }

    return _section('Reassignment History', lineIndent: 59, [
      for (final raw in list.whereType<Map>())
        Padding(
          padding: const EdgeInsets.fromLTRB(14, 11, 16, 11),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const IconSquare(icon: Icons.sync_alt),
              const SizedBox(width: 13),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text.rich(
                      TextSpan(
                        style: _rowText,
                        children: [
                          const TextSpan(
                            text: 'From ',
                            style: TextStyle(fontWeight: FontWeight.w600),
                          ),
                          TextSpan(text: name(raw['from_technician'])),
                          const TextSpan(
                            text: ' to ',
                            style: TextStyle(fontWeight: FontWeight.w600),
                          ),
                          TextSpan(text: name(raw['to_technician'])),
                        ],
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      [
                        if (raw['reassigned_at'] != null)
                          QatarDate.formatDateTime(raw['reassigned_at']),
                        if ((raw['reason'] ?? '').toString().isNotEmpty)
                          jobReassignReasonLabel(raw['reason']?.toString()) +
                              ((raw['reason_note'] ?? '').toString().isNotEmpty
                                  ? ' — ${raw['reason_note']}'
                                  : ''),
                      ].join(' • '),
                      style: _rowMuted.copyWith(fontSize: 13),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
    ]);
  }

  Widget _pricing() {
    final f = mapOf(widget.data['financials']) ?? const {};
    final repairs =
        widget.data['repairs'] is List
            ? (widget.data['repairs'] as List)
                .whereType<Map>()
                .map((e) => Map<String, dynamic>.from(e))
                .toList()
            : const <Map<String, dynamic>>[];
    num n(String k) => moneyNum(f[k]) ?? 0;
    String q(num v) => formatMoney(v);
    String orNa(String k) => n(k) == 0 ? 'N/A' : q(n(k));
    final profit = n('currentProfit');

    return _section(
      'Job Pricing & Parts',
      [
        // Base price with parts and repairs (less any membership cover).
        KeyValueRow(label: 'Total price', value: q(n('currentEstimate'))),
        KeyValueRow(label: 'Parts Cost', value: q(n('totalCost'))),
        KeyValueRow(label: 'Service Charge', value: q(n('serviceCharge'))),
        KeyValueRow(
          label: 'Profit',
          value: q(profit),
          valueColor: profit >= 0 ? AppColors.success : AppColors.danger,
        ),
        KeyValueRow(
          label: 'Dispatcher Estimate',
          value: orNa('dispatcherEstimate'),
        ),
        KeyValueRow(
          label: 'Technician Estimate',
          value: orNa('technicianEstimate'),
        ),
        if (f['finalPrice'] != null)
          KeyValueRow(label: 'Final Price', value: q(n('finalPrice'))),
      ],
      after: [
        if (repairs.isEmpty)
          _block(Text('No repair procedures added yet', style: _rowMuted))
        else
          for (final r in repairs) _repairRow(r),
      ],
      afterLineIndent: 16,
    );
  }

  Widget _repairRow(Map<String, dynamic> r) {
    final qty = moneyNum(r['quantity']) ?? 1;
    final cost = (moneyNum(r['cost']) ?? 0) * qty;
    final name =
        textOf(r, 'name').isNotEmpty
            ? textOf(r, 'name')
            : textOf(r, 'description');
    final receipt = textOf(r, 'receipt_image_url');
    return Padding(
      padding: EdgeInsets.fromLTRB(16, 13, 16, receipt.isNotEmpty ? 4 : 13),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(name.isEmpty ? 'Repair' : name, style: _rowStrong),
          const SizedBox(height: 3),
          Text(
            'Parts cost ${formatMoney(cost)} · Quantity ${qty == qty.roundToDouble() ? qty.toInt() : qty} · '
            'Price ${formatMoney(moneyNum(r['price']) ?? 0)}',
            style: _rowMuted.copyWith(fontSize: 14),
          ),
          if (receipt.isNotEmpty)
            TextButton.icon(
              style: TextButton.styleFrom(
                padding: EdgeInsets.zero,
                minimumSize: const Size(0, 40),
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              onPressed: () => _showPicture(receipt, 'Receipt Image'),
              icon: const Icon(Icons.image_outlined, size: 18),
              label: const Text('View Receipt'),
            ),
        ],
      ),
    );
  }

  // --- Small pieces ---------------------------------------------------------

  /// A grey uppercase label over a white rounded list; [after] is a second
  /// list right under it (the section's buttons, the repairs).
  Widget _section(
    String title,
    List<Widget> rows, {
    double lineIndent = 16,
    List<Widget> after = const [],
    double afterLineIndent = 59,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel(title),
        ListGroup(lineIndent: lineIndent, children: rows),
        if (after.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: ListGroup(lineIndent: afterLineIndent, children: after),
          ),
      ],
    );
  }

  /// Words inside a list, with the list's side and row spacing.
  Widget _block(Widget child) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
    child: child,
  );

  Widget _note(String text, {Tone tone = Tone.info}) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 20, 16, 0),
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: toneBack(tone),
        borderRadius: BorderRadius.circular(14),
      ),
      child: Text(
        text,
        style: _rowText.copyWith(fontSize: 14, color: toneText(tone)),
      ),
    ),
  );

  /// A picture kept as a link or, without file storage, inside the record.
  Widget _picture(String src, {BoxFit fit = BoxFit.contain}) {
    if (src.startsWith('data:image')) {
      final comma = src.indexOf(',');
      try {
        return Image.memory(base64Decode(src.substring(comma + 1)), fit: fit);
      } catch (_) {
        return Text('The picture could not be shown', style: _muted);
      }
    }
    return Image.network(
      src,
      fit: fit,
      errorBuilder:
          (_, _, _) => Center(
            child: TextButton(
              onPressed:
                  () => launchUrl(
                    Uri.parse(src),
                    mode: LaunchMode.externalApplication,
                  ),
              child: const Text('Open the picture'),
            ),
          ),
    );
  }

  void _showPicture(String src, String title) {
    showDialog<void>(
      context: context,
      builder:
          (ctx) => Dialog(
            insetPadding: const EdgeInsets.all(16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 4, 0),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(title, style: AdminTypography.heading),
                      ),
                      IconButton(
                        onPressed: () => Navigator.of(ctx).pop(),
                        icon: const Icon(Icons.close),
                      ),
                    ],
                  ),
                ),
                Flexible(
                  child: InteractiveViewer(
                    child: Padding(
                      padding: const EdgeInsets.all(12),
                      child: _picture(src),
                    ),
                  ),
                ),
              ],
            ),
          ),
    );
  }
}

String _cap(String s) => s.isEmpty ? s : s[0].toUpperCase() + s.substring(1);

/// A round status pill without an outline, in a [Tone]'s colours.
class _TonePill extends StatelessWidget {
  const _TonePill(this.label, {required this.tone});
  final String label;
  final Tone tone;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: toneBack(tone),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        maxLines: 1,
        style: AdminTypography.caption.copyWith(
          color: toneText(tone),
          fontWeight: FontWeight.w600,
          fontSize: 12.5,
        ),
      ),
    );
  }
}

/// One button row of a list: a grey icon square (red for the main one), its
/// name, an arrow; a spinner while it runs. Faded while something else runs.
Widget _actionRow({
  required IconData icon,
  required String title,
  required VoidCallback? onTap,
  bool loading = false,
  bool main = false,
}) {
  final row = ListRow(
    leading: IconSquare(icon: icon, color: main ? AppColors.primary : null),
    title: title,
    onTap: loading ? null : onTap,
    chevron: !loading,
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

/// (label, detail, badge, tone) for the job's inspection fee, as the
/// website's feeView; null when the job has none.
(String, String, String, Tone)? _feeView(Map<String, dynamic> job) {
  final fee = mapOf(job['inspection_fee']);
  final status = textOf(fee, 'status');
  if (fee == null || status.isEmpty || status == 'none') return null;
  final n = moneyNum(fee['amount']) ?? 0;
  final amount = withCurrency(
    n == n.roundToDouble() ? '${n.toInt()}' : n.toStringAsFixed(2),
  );
  final unassigned =
      textOf(job, 'job_status') == 'pending' &&
      (job['assignedTechnician'] == null ||
          textOf(job, 'assignedTechnician').isEmpty);
  switch (status) {
    case 'expired':
      return (
        'Fee not paid: call the customer',
        '$amount was not paid in time. The request is still open.',
        'Not paid',
        Tone.danger,
      );
    case 'paid':
      return unassigned
          ? (
            'Fee paid: assign a technician',
            '$amount is paid, but the technician chosen could not be assigned.',
            'Assign',
            Tone.danger,
          )
          : ('Inspection fee paid', '$amount by card', 'Paid', Tone.success);
    case 'waived':
      final onBill = fee['collect_on_site'] == true;
      return (
        onBill ? 'Inspection fee on the bill' : 'No inspection fee',
        [
          if (onBill) '$amount, collected on site',
          if (textOf(fee, 'waived_reason').isNotEmpty)
            textOf(fee, 'waived_reason'),
        ].join('. '),
        onBill ? 'On the bill' : 'Waived',
        Tone.muted,
      );
    case 'refunded':
      return ('Inspection fee refunded', amount, 'Refunded', Tone.muted);
    case 'due':
      return ('Awaiting inspection fee', amount, 'Waiting', Tone.pending);
  }
  return null;
}

/// Website: MarkPaidModal. Stays open until the server accepts, so a refusal
/// shows next to the inputs. Pops with the success text.
class _MarkPaidDialog extends StatefulWidget {
  const _MarkPaidDialog({required this.jobId});
  final String jobId;

  @override
  State<_MarkPaidDialog> createState() => _MarkPaidDialogState();
}

class _MarkPaidDialogState extends State<_MarkPaidDialog> {
  static const _methods = [
    ('waived', 'Waive the balance (no payment)'),
    ('cash', 'Cash'),
    ('card', 'Card (outside SkipCash)'),
    ('wallet', 'Wallet'),
    ('fawran', 'Fawran'),
  ];

  String _method = 'waived';
  final _reference = TextEditingController();
  final _reason = TextEditingController();
  String? _error;
  bool _busy = false;

  bool get _waive => _method == 'waived';

  @override
  void dispose() {
    _reference.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final ref = _reference.text.trim();
    final why = _reason.text.trim();
    if (_waive && why.isEmpty) {
      setState(() => _error = 'A reason is required to waive a balance');
      return;
    }
    if (!_waive && ref.isEmpty) {
      setState(() => _error = 'Enter the payment reference');
      return;
    }
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _busy = true;
      _error = null;
    });
    final res = await DioHelper.postData(
      url: '/jobs/${widget.jobId}/mark-paid',
      data: {
        'payment_method': _method,
        if (ref.isNotEmpty) 'reference': ref,
        if (why.isNotEmpty) 'reason': why,
      },
    );
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(_waive ? 'Balance waived' : 'Job marked paid');
      return;
    }
    setState(() {
      _busy = false;
      _error = DioHelper.errorMessage(res) ?? 'Mark paid failed';
    });
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Mark paid / waive'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Records the job as paid outside the app, issues the receipt and '
              'releases the unpaid hold. Audited with your name.',
              style: _muted,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _method,
              isExpanded: true,
              onTap: () => FocusManager.instance.primaryFocus?.unfocus(),
              decoration: const InputDecoration(
                labelText: 'How was it settled?',
              ),
              items: [
                for (final m in _methods)
                  DropdownMenuItem(value: m.$1, child: Text(m.$2)),
              ],
              selectedItemBuilder:
                  (_) => [
                    for (final m in _methods)
                      Text(m.$2, maxLines: 1, overflow: TextOverflow.ellipsis),
                  ],
              onChanged:
                  _busy
                      ? null
                      : (v) => setState(() {
                        _method = v ?? 'waived';
                        _error = null;
                      }),
            ),
            if (!_waive) ...[
              const SizedBox(height: 8),
              TextField(
                controller: _reference,
                enabled: !_busy,
                maxLength: 200,
                decoration: const InputDecoration(
                  labelText: 'Payment reference',
                  hintText: 'Receipt / transfer / terminal reference',
                ),
              ),
            ],
            const SizedBox(height: 8),
            TextField(
              controller: _reason,
              enabled: !_busy,
              maxLength: 1000,
              minLines: 2,
              maxLines: 4,
              textCapitalization: TextCapitalization.sentences,
              decoration: InputDecoration(
                labelText: _waive ? 'Reason for waiving' : 'Note (optional)',
              ),
            ),
            if (_error != null)
              Text(
                _error!,
                style: AdminTypography.body.copyWith(color: AppColors.danger),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _busy ? null : () => Navigator.of(context).pop(),
          child: const Text('Go Back'),
        ),
        FilledButton(
          onPressed: _busy ? null : _submit,
          child: Text(
            _busy ? 'Saving...' : (_waive ? 'Waive balance' : 'Mark paid'),
          ),
        ),
      ],
    );
  }
}

/// Website: InspectionFeePanel's "Confirm without the inspection fee?".
/// Returns (reason, collect on site), or null when kept waiting. Only a
/// full admin may leave the fee off the bill.
Future<(String, bool)?> askFeeWaive(
  BuildContext context, {
  required bool fullAdmin,
}) {
  return showDialog<(String, bool)>(
    context: context,
    builder: (_) => _FeeWaiveDialog(fullAdmin: fullAdmin),
  );
}

class _FeeWaiveDialog extends StatefulWidget {
  const _FeeWaiveDialog({required this.fullAdmin});
  final bool fullAdmin;

  @override
  State<_FeeWaiveDialog> createState() => _FeeWaiveDialogState();
}

class _FeeWaiveDialogState extends State<_FeeWaiveDialog> {
  final _reason = TextEditingController();
  bool _onBill = true;
  String? _error;

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Confirm without the inspection fee?'),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              "The technician is assigned now, without waiting for the "
              "customer's card payment. Use this for a real emergency, or when "
              'the customer cannot pay by card.',
              style: _muted,
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _reason,
              maxLength: 500,
              minLines: 2,
              maxLines: 4,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(
                labelText: 'Why (required)',
                hintText:
                    'e.g. Customer has no card, stranded on the highway at night',
              ),
            ),
            if (widget.fullAdmin)
              CheckboxListTile(
                value: _onBill,
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                onChanged: (v) => setState(() => _onBill = v ?? true),
                title: const Text(
                  'Add the fee to the bill, to be collected on site',
                ),
              )
            else
              Text(
                'The fee goes on the bill and is collected on site.',
                style: _muted,
              ),
            if (_error != null)
              Text(
                _error!,
                style: AdminTypography.body.copyWith(color: AppColors.danger),
              ),
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Keep waiting'),
        ),
        FilledButton(
          onPressed: () {
            final why = _reason.text.trim();
            if (why.isEmpty) {
              setState(
                () =>
                    _error =
                        'Say why the job is being confirmed without the payment.',
              );
              return;
            }
            Navigator.of(context).pop((why, widget.fullAdmin ? _onBill : true));
          },
          child: const Text('Confirm job'),
        ),
      ],
    );
  }
}
