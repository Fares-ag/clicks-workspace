import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'money_ui.dart';

/// Full-admin payment tooling (website: store/paymentsApi.js).
abstract final class PaymentsApi {
  static const refunds = '/payments/refunds';
  static String refund(String id) => '$refunds/$id';
  static String approve(String id) => '$refunds/$id/approve';
  static String reject(String id) => '$refunds/$id/reject';
  static String creditNote(String id) => '$refunds/$id/credit-note';
  static const attempts = '/payments/payment-attempts';
  static const failedOutbox = '/payments/outbox/failed';
  static String replay(String id) => '/payments/outbox/$id/replay';
}

/// Roles the server lets approve or reject refunds (never the requester).
const refundApproverRoles = {'Super Admin'};

bool get iAmRefundApprover =>
    refundApproverRoles.contains(AdminRoles.currentRole());

/// (label, short label, tone) for a refund status.
(String, String, Tone) refundStatus(String status) => switch (status) {
  'requested' => ('Awaiting approval', 'Awaiting approval', Tone.pending),
  'processing' => (
    'Sent to SkipCash — awaiting confirmation',
    'Awaiting SkipCash',
    Tone.info,
  ),
  'succeeded' => ('Refunded', 'Refunded', Tone.success),
  'failed' => ('Failed', 'Failed', Tone.danger),
  'rejected' => ('Rejected', 'Rejected', Tone.muted),
  _ => (
    status.isEmpty ? '—' : status,
    status.isEmpty ? '—' : status,
    Tone.muted,
  ),
};

/// Approve / reject are possible on a fresh case or a failed attempt.
bool isRefundOpen(String status) => status == 'requested' || status == 'failed';

String shortId(dynamic id) {
  final s = (id ?? '').toString();
  if (s.isEmpty || s == 'null') return '—';
  return '#${s.length > 6 ? s.substring(s.length - 6) : s}';
}

/// "admin · Super Admin (you)", as the website writes who acted.
String actorLabel(dynamic actor, String myId) {
  final a = mapOf(actor);
  if (a == null) return '—';
  final type = textOf(a, 'type');
  final role = textOf(a, 'role');
  final name = textOf(a, 'name');
  final id = textOf(a, 'id');
  final who =
      name.isNotEmpty
          ? name
          : (role.isNotEmpty ? role : (type.isNotEmpty ? type : 'system'));
  final tail = id.isNotEmpty && name.isEmpty ? ' ${shortId(id)}' : '';
  final prefix =
      type.isNotEmpty && type != 'admin' && who != type ? '$type · ' : '';
  final mine = id.isNotEmpty && myId.isNotEmpty && id == myId ? ' (you)' : '';
  return '$prefix$who$tail$mine';
}

/// "JOB-REF · Client" from the server's job summary, else the id.
String jobLabel(Map<String, dynamic> row) {
  final job = mapOf(row['job']);
  if (job != null) {
    final ref = textOf(job, 'job_reference');
    final head = ref.isNotEmpty ? ref : shortId(job['_id']);
    return textOf(job, 'clientName').isNotEmpty
        ? '$head · ${textOf(job, 'clientName')}'
        : head;
  }
  if (textOf(row, 'job_id').isNotEmpty) return 'Job ${shortId(row['job_id'])}';
  if (textOf(row, 'subscription_id').isNotEmpty) {
    return 'Membership ${shortId(row['subscription_id'])}';
  }
  return '—';
}

String? jobIdOf(Map<String, dynamic> row) {
  final id = textOf(mapOf(row['job']), '_id');
  if (id.isNotEmpty) return id;
  final raw = textOf(row, 'job_id');
  return raw.isEmpty ? null : raw;
}

void openJob(BuildContext context, String? id) {
  if (id == null || id.isEmpty) return;
  Navigator.of(context).pushNamed(Routes.jobDetailPath(id));
}

/// Server message plus a plain hint for the codes staff will hit.
String paymentError(Response res, {String fallback = 'Request failed'}) {
  final data = mapOf(res.data) ?? const {};
  final message = DioHelper.errorMessage(res) ?? fallback;
  switch (textOf(data, 'code')) {
    case 'REFUND_SAME_APPROVER':
      return '$message. Ask another Super Admin to approve it.';
    case 'REFUND_APPROVER_ROLE':
      return '$message. Only a Super Admin can approve or reject refunds.';
    case 'REFUND_REFERENCE_REQUIRED':
      return '$message. Enter the reference of the cash / bank / portal refund.';
    case 'REFUND_PROVIDER_FAILED':
      return '$message The case is now Failed.';
    case 'REFUND_DECISION_FORBIDDEN':
      return '$message.';
    default:
      return message;
  }
}

/// One text field in a [showPaymentForm].
class PayField {
  const PayField(
    this.key,
    this.label, {
    this.required = false,
    this.number = false,
    this.multiline = false,
    this.hint,
  });
  final String key;
  final String label;
  final bool required;
  final bool number;
  final bool multiline;
  final String? hint;
}

/// A small form that stays open until the server accepts, so a refusal
/// shows next to the inputs (website: FormModal). [confirm] builds the
/// "are you sure" question from the typed values (null: none); [submit]
/// sends and returns the response.
Future<Response?> showPaymentForm(
  BuildContext context, {
  required String title,
  String? intro,
  List<PayField> fields = const [],
  required String confirmLabel,
  bool danger = false,
  String? Function(Map<String, String> values)? validate,
  required (String title, String message)? Function(Map<String, String> values)
  confirm,
  required Future<Response> Function(Map<String, String> values) submit,
  VoidCallback? onFailed,
}) {
  return showMoneySheet<Response>(
    context,
    title: title,
    builder:
        (_) => _PaymentForm(
          intro: intro,
          fields: fields,
          confirmLabel: confirmLabel,
          danger: danger,
          validate: validate,
          confirm: confirm,
          submit: submit,
          onFailed: onFailed,
        ),
  );
}

class _PaymentForm extends StatefulWidget {
  const _PaymentForm({
    required this.intro,
    required this.fields,
    required this.confirmLabel,
    required this.danger,
    required this.validate,
    required this.confirm,
    required this.submit,
    required this.onFailed,
  });

  final String? intro;
  final List<PayField> fields;
  final String confirmLabel;
  final bool danger;
  final String? Function(Map<String, String>)? validate;
  final (String, String)? Function(Map<String, String>) confirm;
  final Future<Response> Function(Map<String, String>) submit;
  final VoidCallback? onFailed;

  @override
  State<_PaymentForm> createState() => _PaymentFormState();
}

class _PaymentFormState extends State<_PaymentForm> {
  late final Map<String, TextEditingController> _ctrl = {
    for (final f in widget.fields) f.key: TextEditingController(),
  };
  String _error = '';
  bool _busy = false;

  @override
  void dispose() {
    for (final c in _ctrl.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _go() async {
    final values = {for (final e in _ctrl.entries) e.key: e.value.text.trim()};
    for (final f in widget.fields) {
      if (f.required && values[f.key]!.isEmpty) {
        setState(() => _error = '${f.label} is required');
        return;
      }
    }
    final invalid = widget.validate?.call(values);
    if (invalid != null) {
      setState(() => _error = invalid);
      return;
    }
    final question = widget.confirm(values);
    if (question != null) {
      final ok = await confirmAction(
        context,
        title: question.$1,
        message: question.$2,
        confirm: widget.confirmLabel,
        danger: widget.danger,
      );
      if (!ok || !mounted) return;
    }
    setState(() {
      _busy = true;
      _error = '';
    });
    final res = await widget.submit(values);
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      Navigator.of(context).pop(res);
      return;
    }
    widget.onFailed?.call();
    setState(() {
      _busy = false;
      _error = paymentError(res);
    });
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (widget.intro != null)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.md),
            child: Text(widget.intro!, style: AdminTypography.body),
          ),
        for (final f in widget.fields) ...[
          TextField(
            controller: _ctrl[f.key],
            enabled: !_busy,
            maxLines: f.multiline ? 4 : 1,
            minLines: f.multiline ? 2 : 1,
            maxLength: f.multiline ? 1000 : (f.number ? 20 : 200),
            keyboardType:
                f.number
                    ? const TextInputType.numberWithOptions(decimal: true)
                    : null,
            decoration: InputDecoration(
              labelText: f.required ? f.label : '${f.label} (optional)',
              helperText: f.hint,
              helperMaxLines: 2,
              // A "0/200" counter only means something on the long text box.
              counterText: f.multiline ? null : '',
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
        if (_error.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: AppSpacing.sm),
            child: Text(
              _error,
              style: AdminTypography.body.copyWith(color: AppColors.danger),
            ),
          ),
        const SizedBox(height: AppSpacing.sm),
        Row(
          children: [
            Expanded(
              child: PrimaryButton(
                label: 'Go Back',
                outlined: true,
                onPressed: _busy ? null : () => Navigator.of(context).pop(),
              ),
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: PrimaryButton(
                label: widget.confirmLabel,
                loading: _busy,
                onPressed: _busy ? null : _go,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

/// Opens a refund case on a job (website: RequestRefundModal). A different
/// Super Admin must approve it before any money moves. True when opened.
Future<bool> requestRefund(
  BuildContext context, {
  required String jobId,
  String? attemptId,
  String? label,
}) async {
  final res = await showPaymentForm(
    context,
    title: 'Request refund',
    intro:
        '${label == null ? '' : '$label. '}Opens a refund case. A different Super Admin '
        '(or a finance admin) must approve it before any money moves.',
    fields: [
      PayField(
        'amount',
        'Amount (${currentCurrency()})',
        number: true,
        hint: 'Leave empty to refund everything still refundable',
      ),
      const PayField('reason', 'Reason', required: true, multiline: true),
    ],
    confirmLabel: 'Request refund',
    validate:
        (v) =>
            v['amount']!.isNotEmpty && parseAmount(v['amount']!) == null
                ? 'Enter a positive amount, or leave it empty'
                : null,
    confirm:
        (v) => (
          'Request this refund?',
          '${v['amount']!.isEmpty ? 'Everything still refundable' : formatMoney(parseAmount(v['amount']!))}'
              '${label == null ? '' : ' on $label'}. Reason: ${v['reason']}',
        ),
    submit:
        (v) => DioHelper.postData(
          url: PaymentsApi.refunds,
          data: {
            'job_id': jobId,
            if (attemptId != null) 'attempt_id': attemptId,
            'reason': v['reason'],
            if (v['amount']!.isNotEmpty) 'amount': parseAmount(v['amount']!),
          },
        ),
  );
  return res != null;
}

/// The credit note exists only after the refund has succeeded.
bool hasCreditNote(Map<String, dynamic> refund) =>
    textOf(refund, 'status') == 'succeeded' &&
    textOf(refund, 'credit_note_number').isNotEmpty &&
    textOf(refund, 'job_id').isNotEmpty;

/// Fetches the credit note PDF and lets the person choose where to save it.
Future<void> downloadCreditNote(
  BuildContext context,
  Map<String, dynamic> refund,
) async {
  final id = textOf(refund, '_id');
  final res = await DioHelper.getBytes(url: PaymentsApi.creditNote(id));
  if (!context.mounted) return;
  final bytes = res.data;
  if (!DioHelper.isOk(res) || bytes == null || bytes.isEmpty) {
    showToast(context, 'Failed to download the credit note', error: true);
    return;
  }
  final number =
      textOf(refund, 'credit_note_number').isEmpty
          ? id
          : textOf(refund, 'credit_note_number');
  final name =
      'sanadcom-credit-note-${number.replaceAll(RegExp(r'[^\w.-]+'), '-')}.pdf';
  try {
    final saved = await FilePicker.saveFile(
      fileName: name,
      bytes: Uint8List.fromList(bytes),
      mimeType: 'application/pdf',
      dialogTitle: 'Save the credit note',
    );
    if (!context.mounted) return;
    if (saved != null) showToast(context, 'Credit note saved');
  } catch (_) {
    if (context.mounted) {
      showToast(context, 'This phone could not save the file', error: true);
    }
  }
}
