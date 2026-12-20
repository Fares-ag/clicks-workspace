import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/api/dio_helper.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../payments/money_ui.dart';

/// Endpoints (website: store/financeApi.js, the admin money-request calls).
abstract final class MoneyRequestsApi {
  static const list = '/finance-overview/money-requests';
  static String photo(String id) => '$list/$id/photo';
  static String approve(String id) => '$list/$id/approve';
  static String refuse(String id) => '$list/$id/refuse';
  static String sent(String id) => '$list/$id/sent';
}

const purposeLabels = {'job_part': 'Parts', 'battery_stock': 'Battery refill'};

/// Purposes whose money, with a job given, also becomes a cost on that job.
const _jobCostPurposes = {'job_part'};
const _reasonMin = 3;
const _reasonMax = 300;

/// How the money went (owner, 5 Dec 2026). Old sent requests read as Fawran.
const transferMethods = [
  ('fawran', 'Fawran'),
  ('bank_transfer', 'Bank transfer'),
  ('cash', 'Cash'),
];
const defaultTransferMethod = 'fawran';

const staleMessage =
    'Someone else already acted on this request (here or in the finance portal). The list is up to date now.';

String requestLabel(Map<String, dynamic> r) {
  if (textOf(r, 'label').isNotEmpty) return textOf(r, 'label');
  return textOf(r, 'number').isNotEmpty
      ? 'MR-${textOf(r, 'number')}'
      : 'Request';
}

String purposeLabel(Map<String, dynamic> r) {
  if (textOf(r, 'purpose_label').isNotEmpty) return textOf(r, 'purpose_label');
  return purposeLabels[textOf(r, 'purpose')] ?? 'Purchase';
}

String purposeWithJob(Map<String, dynamic> r) {
  final ref = textOf(mapOf(r['job']), 'reference');
  if (ref.isEmpty) return purposeLabel(r);
  return '${purposeLabel(r)}${textOf(r, 'purpose') == 'job_part' ? ' for job ' : ' · job '}$ref';
}

String techName(Map<String, dynamic> r) {
  final n = textOf(mapOf(r['technician']), 'name');
  return n.isEmpty ? 'Technician' : n;
}

String firstName(Map<String, dynamic> r) {
  final n = textOf(mapOf(r['technician']), 'name');
  return n.isEmpty ? 'the technician' : n.split(RegExp(r'\s+')).first;
}

String transferMethodLabel(Map<String, dynamic> r) {
  if (textOf(r, 'transfer_method_label').isNotEmpty) {
    return textOf(r, 'transfer_method_label');
  }
  final m = textOf(r, 'transfer_method');
  for (final t in transferMethods) {
    if (t.$1 == m) return t.$2;
  }
  return textOf(r, 'status') == 'sent' ? 'Fawran' : '';
}

String requestMoney(Map<String, dynamic> r, dynamic value) =>
    formatMoney(value, currency: textOf(r, 'currency'));

/// The result of an action: a message for the page, or "someone was first".
class ActionOutcome {
  const ActionOutcome({this.message, this.stale = false});
  final String? message;
  final bool stale;
}

enum RequestAction { approve, refuse, sent }

/// Opens the form for [action]; returns what happened, or null if cancelled.
Future<ActionOutcome?> openRequestAction(
  BuildContext context,
  RequestAction action,
  Map<String, dynamic> request,
) {
  final title = switch (action) {
    RequestAction.approve => 'Approve money request',
    RequestAction.refuse => 'Refuse money request',
    RequestAction.sent => 'Mark as sent',
  };
  return showMoneySheet<ActionOutcome>(
    context,
    title: title,
    builder: (_) => _ActionForm(action: action, request: request),
  );
}

class _ActionForm extends StatefulWidget {
  const _ActionForm({required this.action, required this.request});
  final RequestAction action;
  final Map<String, dynamic> request;

  @override
  State<_ActionForm> createState() => _ActionFormState();
}

class _ActionFormState extends State<_ActionForm> {
  late final Map<String, dynamic> r = widget.request;
  late final TextEditingController _amount;
  final _text = TextEditingController();
  // The payment batch: needed to approve (owner, 9 Dec 2026).
  final _batch = TextEditingController();
  late String _date = QatarDate.toLocalDateString(DateTime.now());
  String _method = defaultTransferMethod;
  String _error = '';
  bool _busy = false;

  num get _asked => moneyNum(r['amount_requested']) ?? 0;
  num get _approved => moneyNum(r['amount_approved']) ?? _asked;

  @override
  void initState() {
    super.initState();
    final start = switch (widget.action) {
      RequestAction.approve => moneyNum(r['amount_requested']),
      RequestAction.sent => _approved == 0 ? null : _approved,
      RequestAction.refuse => null,
    };
    _amount = TextEditingController(text: start == null ? '' : _plain(start));
    _amount.addListener(() => setState(() {}));
    _text.addListener(() => setState(() {}));
    _batch.addListener(() => setState(() {}));
  }

  String _plain(num n) =>
      n == n.roundToDouble() ? n.toStringAsFixed(0) : n.toStringAsFixed(2);

  @override
  void dispose() {
    _amount.dispose();
    _text.dispose();
    _batch.dispose();
    super.dispose();
  }

  String _money(dynamic v) => requestMoney(r, v);

  Future<void> _submit() async {
    final id = textOf(r, 'id');
    final label = requestLabel(r);
    final value = parseAmount(_amount.text);
    final reason = _text.text.trim();
    String url;
    Map<String, dynamic> body;
    String confirmTitle;
    String confirmText;
    String confirmButton;
    switch (widget.action) {
      case RequestAction.approve:
        if (value == null) {
          return setState(() => _error = 'Enter the amount to approve.');
        }
        final batch = _batch.text.trim();
        if (batch.isEmpty) {
          return setState(() => _error = 'Enter the batch number.');
        }
        url = MoneyRequestsApi.approve(id);
        body = {'amount': value, 'batch_number': batch, 'note': reason};
        confirmTitle = 'Approve $label?';
        confirmText =
            'Approve ${_money(value)} for ${techName(r)} (${purposeWithJob(r)}).'
            '${value != _asked ? ' They asked for ${_money(_asked)}.' : ''}'
            ' Batch $batch.'
            ' ${firstName(r)} is told at once.';
        confirmButton = 'Approve ${_money(value)}';
      case RequestAction.refuse:
        if (reason.length < _reasonMin) {
          return setState(
            () => _error = 'Say why, so the technician knows what to do.',
          );
        }
        url = MoneyRequestsApi.refuse(id);
        body = {'reason': reason};
        final amount =
            textOf(r, 'status') == 'approved'
                ? r['amount_approved']
                : r['amount_requested'];
        confirmTitle = 'Refuse $label?';
        confirmText =
            'Refuse ${_money(amount)} for ${techName(r)} (${purposeWithJob(r)}). '
            '${firstName(r)} sees your reason in the app.';
        confirmButton = 'Refuse';
      case RequestAction.sent:
        if (value == null) {
          return setState(() => _error = 'Enter the amount sent.');
        }
        if (QatarDate.parseLocalDate(_date) == null) {
          return setState(() => _error = 'Pick the date sent.');
        }
        url = MoneyRequestsApi.sent(id);
        body = {'amount': value, 'date': _date, 'method': _method};
        final methodLabel =
            transferMethods.firstWhere((t) => t.$1 == _method).$2;
        confirmTitle = 'Mark $label as sent?';
        confirmText =
            '${_money(value)} sent to ${techName(r)} by $methodLabel on '
            '${DateFormat('d MMM y').format(QatarDate.parseLocalDate(_date)!)}. '
            'This books it in ${firstName(r)}\'s settlement.';
        confirmButton = 'Mark as sent';
    }
    setState(() => _error = '');
    final ok = await confirmAction(
      context,
      title: confirmTitle,
      message: confirmText,
      confirm: confirmButton,
      danger: widget.action == RequestAction.refuse,
    );
    if (!ok || !mounted) return;
    setState(() => _busy = true);
    final res = await DioHelper.postData(url: url, data: body);
    if (!mounted) return;
    if (DioHelper.isOk(res)) {
      String message;
      switch (widget.action) {
        case RequestAction.approve:
          message =
              'Approved $label for ${_money(value)}. ${firstName(r)} was told. '
              'Mark it as sent once the money is transferred.';
        case RequestAction.refuse:
          message = 'Refused $label. ${firstName(r)} was told why.';
        case RequestAction.sent:
          final settlement = mapOf(mapOf(res.data)?['settlement']);
          message =
              settlement != null
                  ? '$label marked as sent. Added to settlement ${textOf(settlement, 'number')}.'
                  : '$label marked as sent. It goes into ${firstName(r)}\'s next settlement.';
      }
      Navigator.of(context).pop(ActionOutcome(message: message));
      return;
    }
    if (res.statusCode == 409) {
      Navigator.of(context).pop(const ActionOutcome(stale: true));
      return;
    }
    setState(() {
      _busy = false;
      _error =
          DioHelper.errorMessage(res) ??
          'Could not save. Check your connection and try again.';
    });
  }

  @override
  Widget build(BuildContext context) {
    final value = parseAmount(_amount.text);
    final cur =
        textOf(r, 'currency').isEmpty
            ? currentCurrency()
            : textOf(r, 'currency');
    final children = <Widget>[
      Text(
        [
          techName(r),
          purposeWithJob(r),
          requestLabel(r),
          if (widget.action == RequestAction.refuse)
            _money(
              textOf(r, 'status') == 'approved'
                  ? r['amount_approved']
                  : r['amount_requested'],
            ),
          if (widget.action == RequestAction.sent)
            'approved ${_money(_approved)}',
        ].join(' · '),
        style: AdminTypography.caption,
      ),
      const SizedBox(height: AppSpacing.md),
    ];

    switch (widget.action) {
      case RequestAction.approve:
        children.addAll([
          DetailRows([
            ('Asked', _money(_asked)),
            if (textOf(r, 'shop').isNotEmpty) ('Shop', textOf(r, 'shop')),
            if (textOf(r, 'note').isNotEmpty) ('Note', textOf(r, 'note')),
          ]),
          const SizedBox(height: AppSpacing.md),
          _amountField('Amount to approve ($cur)'),
          const SizedBox(height: 4),
          Text(
            value != null && value < _asked
                ? 'Less than asked. The technician sees the new amount and your note.'
                : value != null && value > _asked
                ? 'More than asked. The technician sees the new amount and your note.'
                : 'The technician is told as soon as you approve.',
            style: AdminTypography.caption,
          ),
          const SizedBox(height: AppSpacing.md),
          TextField(
            controller: _batch,
            maxLength: 40,
            enabled: !_busy,
            autocorrect: false,
            decoration: const InputDecoration(
              labelText: 'Batch number',
              helperText: 'The payment batch this request is paid in.',
              counterText: '',
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          TextField(
            controller: _text,
            maxLines: 3,
            minLines: 2,
            maxLength: 500,
            enabled: !_busy,
            decoration: const InputDecoration(
              labelText: 'Note to the technician (optional)',
            ),
          ),
        ]);
      case RequestAction.refuse:
        children.addAll([
          TextField(
            controller: _text,
            autofocus: true,
            maxLines: 3,
            minLines: 2,
            maxLength: _reasonMax,
            enabled: !_busy,
            decoration: const InputDecoration(labelText: 'Reason'),
          ),
          Text(
            'The technician sees this reason in the app.',
            style: AdminTypography.caption,
          ),
        ]);
      case RequestAction.sent:
        final shown = value ?? _approved;
        final addsJobCost =
            textOf(mapOf(r['job']), 'reference').isNotEmpty &&
            _jobCostPurposes.contains(textOf(r, 'purpose'));
        final spendLine =
            textOf(r, 'purpose') == 'battery_stock'
                ? 'Battery restock — Fawran'
                : 'Work expense — Fawran';
        final methodLabel =
            transferMethods.firstWhere((t) => t.$1 == _method).$2;
        children.addAll([
          Text(
            'Do this after the money has gone to ${firstName(r)}.',
            style: AdminTypography.body,
          ),
          const SizedBox(height: AppSpacing.md),
          _amountField('Amount sent ($cur)'),
          const SizedBox(height: AppSpacing.md),
          DayField(
            label: 'Date sent',
            value: _date,
            last: DateTime.now(),
            onChanged: (v) => setState(() => _date = v),
          ),
          const SizedBox(height: AppSpacing.md),
          Text('Transfer method', style: AdminTypography.label),
          Wrap(
            spacing: 8,
            children: [
              for (final t in transferMethods)
                ChoiceChip(
                  label: Text(t.$2),
                  selected: _method == t.$1,
                  onSelected:
                      _busy ? null : (_) => setState(() => _method = t.$1),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: AppColors.selection,
              borderRadius: BorderRadius.circular(AppRadii.md),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Added to ${firstName(r)}\'s open settlement',
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 4),
                _line('Fawran sent by company', _money(shown)),
                _line(spendLine, _money(shown)),
                const SizedBox(height: 4),
                Text(
                  'They cancel out: the cash to collect from ${firstName(r)} does not change.'
                  '${_method != defaultTransferMethod ? ' The lines keep these names; their note says "$methodLabel".' : ''}'
                  '${addsJobCost ? ' ${_money(shown)} is also added to job ${textOf(mapOf(r['job']), 'reference')}\'s costs.' : ''}'
                  ' With no open settlement, the lines go into the next one.',
                  style: AdminTypography.caption,
                ),
              ],
            ),
          ),
        ]);
    }

    final submitLabel = switch (widget.action) {
      RequestAction.approve => 'Approve ${_money(value ?? _asked)}',
      RequestAction.refuse => 'Refuse',
      RequestAction.sent => 'Mark as sent',
    };
    final canSubmit = switch (widget.action) {
      RequestAction.refuse => _text.text.trim().length >= _reasonMin,
      _ => value != null,
    };
    children.addAll([
      if (_error.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(top: AppSpacing.sm),
          child: Text(
            _error,
            style: AdminTypography.body.copyWith(color: AppColors.danger),
          ),
        ),
      const SizedBox(height: AppSpacing.md),
      Row(
        children: [
          Expanded(
            child: PrimaryButton(
              label: 'Cancel',
              outlined: true,
              onPressed: _busy ? null : () => Navigator.of(context).pop(),
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            flex: 2,
            child: PrimaryButton(
              label: submitLabel,
              loading: _busy,
              onPressed: _busy || !canSubmit ? null : _submit,
            ),
          ),
        ],
      ),
    ]);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: children,
    );
  }

  Widget _amountField(String label) => TextField(
    controller: _amount,
    enabled: !_busy,
    keyboardType: const TextInputType.numberWithOptions(decimal: true),
    decoration: InputDecoration(labelText: label),
  );

  Widget _line(String a, String b) => Padding(
    padding: const EdgeInsets.only(top: 2),
    child: Row(
      children: [
        Expanded(
          child: Text(a, style: AdminTypography.body.copyWith(fontSize: 13)),
        ),
        Text(
          b,
          style: AdminTypography.body.copyWith(
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
      ],
    ),
  );
}

/// The photo the technician sent with a request.
Future<void> showRequestPhoto(
  BuildContext context,
  Map<String, dynamic> request,
) {
  return showMoneySheet<void>(
    context,
    title: 'Photo from the technician',
    builder: (_) => _PhotoView(request: request),
  );
}

class _PhotoView extends StatefulWidget {
  const _PhotoView({required this.request});
  final Map<String, dynamic> request;

  @override
  State<_PhotoView> createState() => _PhotoViewState();
}

class _PhotoViewState extends State<_PhotoView> {
  Uint8List? _bytes;
  String? _url;
  String? _message;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await DioHelper.getData(
      url: MoneyRequestsApi.photo(textOf(widget.request, 'id')),
    );
    if (!mounted) return;
    final photo = textOf(mapOf(res.data), 'photo');
    Uint8List? bytes;
    String? url;
    String? message;
    if (!DioHelper.isOk(res)) {
      message =
          res.statusCode == 404
              ? 'This request has no photo.'
              : 'Could not load the photo. Try again.';
    } else if (photo.startsWith('data:')) {
      try {
        bytes = UriData.parse(photo).contentAsBytes();
      } catch (_) {
        message = 'Could not load the photo. Try again.';
      }
    } else if (photo.startsWith('http')) {
      url = photo;
    } else {
      message = 'This request has no photo.';
    }
    setState(() {
      _loading = false;
      _bytes = bytes;
      _url = url;
      _message = message;
    });
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.request;
    Widget body;
    if (_loading) {
      body = const Padding(
        padding: EdgeInsets.all(AppSpacing.xl),
        child: Center(child: Text('Loading the photo…')),
      );
    } else if (_bytes != null || _url != null) {
      body = InteractiveViewer(
        maxScale: 5,
        child:
            _bytes != null
                ? Image.memory(_bytes!, fit: BoxFit.contain)
                : Image.network(_url!, fit: BoxFit.contain),
      );
    } else {
      body = Padding(
        padding: const EdgeInsets.all(AppSpacing.xl),
        child: Center(child: Text(_message ?? 'This request has no photo.')),
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          '${requestLabel(r)} · ${techName(r)} · ${purposeLabel(r)}',
          style: AdminTypography.caption,
        ),
        const SizedBox(height: AppSpacing.md),
        body,
        const SizedBox(height: AppSpacing.md),
        SmallAction(
          label: 'Close',
          onPressed: () => Navigator.of(context).pop(),
        ),
      ],
    );
  }
}
