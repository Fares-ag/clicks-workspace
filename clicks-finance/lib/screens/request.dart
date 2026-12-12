import 'dart:convert';

import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/desk.dart';
import '../core/json.dart';
import '../core/models.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../core/words.dart';
import '../widgets/ui.dart';
import 'requests.dart' show statusWord;

/// "350", "350.5": an amount to put in a box, typed left to right.
String plainAmount(double? v) {
  if (v == null) return '';
  return v == v.roundToDouble() ? v.round().toString() : v.toStringAsFixed(2);
}

/// One money request: approve it with its batch number, refuse it, or mark
/// the money as sent (how, how much, which day), as drawn on 10 Dec 2026.
class RequestScreen extends StatefulWidget {
  const RequestScreen({super.key, required this.request});
  final MoneyRequest request;

  @override
  State<RequestScreen> createState() => _RequestScreenState();
}

class _RequestScreenState extends State<RequestScreen> {
  late MoneyRequest _r = widget.request;
  bool _busy = false;
  String? _error;

  late final _approveAmount = TextEditingController(text: plainAmount(_r.asked));
  final _batch = TextEditingController();
  final _note = TextEditingController();
  String? _amountError;
  String? _batchError;

  late final _sentAmount = TextEditingController(text: plainAmount(_r.approvedAmount ?? _r.asked));
  final _reference = TextEditingController();
  String _method = 'fawran';
  DateTime _day = DateUtils.dateOnly(DateTime.now());

  @override
  void initState() {
    super.initState();
    _approveAmount.addListener(_redraw);
    _sentAmount.addListener(_redraw);
  }

  void _redraw() => setState(() {});

  @override
  void dispose() {
    for (final c in [_approveAmount, _batch, _note, _sentAmount, _reference]) {
      c.dispose();
    }
    super.dispose();
  }

  /// Runs an action; on success takes the request the server sends back.
  Future<void> _act(Future<Object?> Function() call, String Function(Json res) done) async {
    if (_busy) return;
    final w = context.w;
    final desk = context.desk;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = (await call()).map;
      if (!mounted) return;
      if (res['request'] is Map) {
        _r = MoneyRequest(res['request'].map);
        _sentAmount.text = plainAmount(_r.approvedAmount ?? _r.asked);
      }
      toast(context, done(res));
      desk.refresh();
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = w.error(e));
      if (e.status == 409) desk.refresh();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _approve() {
    final w = context.w;
    final amount = typedAmount(_approveAmount.text);
    final batch = _batch.text.trim();
    setState(() {
      _amountError = amount == null ? w.amountMissing : null;
      _batchError = batch.isEmpty ? w.batchMissing : null;
    });
    if (amount == null || batch.isEmpty) return;
    _act(
      () => context.api.post('/finance/money-requests/${_r.id}/approve', {'amount': amount, 'batch_number': batch, 'note': _note.text.trim()}),
      (_) => w.approvedToast,
    );
  }

  Future<void> _refuse() async {
    final w = context.w;
    final api = context.api;
    final reason = await askForWords(context, title: w.refuseTitle, label: w.reason, hint: w.refuseHint, button: w.refuseButton);
    if (reason == null || !mounted) return;
    await _act(() => api.post('/finance/money-requests/${_r.id}/refuse', {'reason': reason}), (_) => w.refusedToast);
  }

  void _markSent() {
    final w = context.w;
    final amount = typedAmount(_sentAmount.text);
    setState(() => _amountError = amount == null ? w.amountMissing : null);
    if (amount == null) return;
    _act(
      () => context.api.post('/finance/money-requests/${_r.id}/sent', {
        'amount': amount,
        'method': _method,
        'reference': latinDigits(_reference.text.trim()),
        'date': Desk.isoDay(_day),
      }),
      (res) => w.sentToast(res['settlement'] is Map ? res['settlement'].map['number'] : null),
    );
  }

  Future<void> _pickDay() async {
    final today = DateUtils.dateOnly(DateTime.now());
    final picked = await showDatePicker(
      context: context,
      initialDate: _day,
      firstDate: today.subtract(const Duration(days: 90)),
      lastDate: today,
    );
    if (picked != null) setState(() => _day = picked);
  }

  Future<void> _photo() async {
    final w = context.w;
    final api = context.api;
    showDialog<void>(
      context: context,
      builder: (dialog) => Dialog(
        insetPadding: const EdgeInsets.all(16),
        clipBehavior: Clip.antiAlias,
        child: FutureBuilder<Object?>(
          future: api.get('/finance/money-requests/${_r.id}/photo'),
          builder: (context, snap) {
            Widget body;
            if (snap.hasError) {
              body = Padding(padding: const EdgeInsets.all(20), child: ErrorBlock(w.error(snap.error!)));
            } else if (!snap.hasData) {
              body = const SizedBox(height: 240, child: Center(child: Spinner(color: Jy.red)));
            } else {
              body = InteractiveViewer(child: _image(snap.data.map['photo'].str()));
            }
            return Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsetsDirectional.fromSTEB(20, 8, 8, 0),
                  child: Row(
                    children: [
                      Expanded(
                        child: Text(w.photoTitle, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                      ),
                      IconButton(
                        tooltip: MaterialLocalizations.of(context).closeButtonTooltip,
                        icon: const Icon(Icons.close_rounded),
                        onPressed: () => Navigator.of(dialog).pop(),
                      ),
                    ],
                  ),
                ),
                Flexible(child: body),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _image(String src) {
    if (src.startsWith('data:')) {
      final comma = src.indexOf(',');
      try {
        return Image.memory(base64Decode(src.substring(comma + 1)), fit: BoxFit.contain);
      } catch (_) {
        return const SizedBox(height: 120, child: Icon(Icons.broken_image_outlined, color: Jy.g1));
      }
    }
    return Image.network(src, fit: BoxFit.contain);
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final r = _r;
    return Scaffold(
      body: JPage(
        gap: 12,
        children: [
          BackLink(w.requests, right: r.label),
          _header(w, r),
          ..._details(w, r),
          ...switch (r.status) {
            'waiting' => _approveForm(w, r),
            'approved' => _sendForm(w, r),
            'sent' => _sentView(w, r),
            _ => _closedView(w, r),
          },
        ],
      ),
    );
  }

  /// The top of the receipt: who asked, the amount large in the middle,
  /// its status word, then how far the money has gone.
  Widget _header(Words w, MoneyRequest r) {
    final sub = [r.purposeIn(w), if (r.batch.isNotEmpty) w.batch(r.batch)].join(' · ');
    final differs = r.status != 'waiting' && r.asked != null && (r.amount - r.asked!).abs() > 0.005;
    return JCard(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Initials(r.technician, size: 44),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      r.technician,
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, height: 1.3, color: Jy.ink),
                    ),
                    Text(sub, style: const TextStyle(fontSize: 13, color: Jy.g1, fontFeatures: tabular)),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              StatusPill(statusWord(w, r), tone: StatusPill.ofRequest(r.status, settled: r.settled)),
            ],
          ),
          const SizedBox(height: 14),
          const DashedRule(),
          const SizedBox(height: 14),
          Center(
            child: FittedBox(
              fit: BoxFit.scaleDown,
              child: Money(w.money(r.amount, r.currency), size: 36, color: r.closed ? Jy.g1 : Jy.ink, struck: r.closed),
            ),
          ),
          if (differs)
            Center(
              child: Text(
                w.askedFor(w.money(r.asked, r.currency)),
                style: const TextStyle(fontSize: 13, color: Jy.g1, fontFeatures: tabular),
              ),
            ),
          const SizedBox(height: 16),
          SegBar(r.step),
          const SizedBox(height: 6),
          _stepLabels(w, r),
        ],
      ),
    );
  }

  /// "9:58" today, "7 Dec" another day.
  String _short(Words w, Object? at) {
    final t = Words.when(at);
    if (t == null) return '';
    return DateUtils.isSameDay(t, DateTime.now()) ? w.clock(t) : w.day(t);
  }

  Widget _stepLabels(Words w, MoneyRequest r) {
    final asked = r.status == 'waiting' ? w.ago(r.createdAt) : _short(w, r.createdAt);
    final sent = switch (r.status) {
      'approved' => w.now,
      'sent' => r.sentDate.isNotEmpty ? w.isoDay(r.sentDate) : _short(w, r.sentAt),
      _ => '',
    };
    final current = switch (r.status) {
      'waiting' => 0,
      'approved' || 'sent' when !r.settled => 2,
      'sent' => 3,
      _ => -1,
    };
    return StepLabels(
      current: current,
      items: [
        (w.stepAsked, asked),
        (w.stepApproved, _short(w, r.approvedAt)),
        (w.stepSent, sent),
        (w.stepSettled, r.settled ? '#${w.n(r.settlement?['number'])}' : ''),
      ],
    );
  }

  List<Widget> _details(Words w, MoneyRequest r) {
    final vendor = r.vendorName(w);
    // An approved request shows its vendor under "Send to" instead.
    final showVendor = r.status != 'approved' && vendor.isNotEmpty;
    return [
      JCard(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (r.note.isNotEmpty)
              Container(
                padding: const EdgeInsets.symmetric(vertical: 11),
                decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Jy.lineSoft))),
                child: Text(
                  w.ar ? '«${r.note}»' : '"${r.note}"',
                  style: const TextStyle(fontSize: 14, height: 1.5, color: Jy.g2),
                ),
              ),
            _Line(w.jobId, r.jobRef.isEmpty ? w.noJobId : w.id(r.jobRef), last: !showVendor),
            if (showVendor) _Line(w.vendor, vendor, last: true),
          ],
        ),
      ),
      if (r.hasPhoto)
        Align(
          alignment: AlignmentDirectional.centerStart,
          child: TextButton.icon(onPressed: _photo, icon: const Icon(Icons.photo_outlined, size: 20), label: Text(w.seePhoto)),
        ),
    ];
  }

  Widget? _errorNote() => _error == null ? null : NoteBox(_error!, tone: Tone.bad, icon: Icons.error_outline_rounded);

  List<Widget> _approveForm(Words w, MoneyRequest r) {
    final typed = typedAmount(_approveAmount.text) ?? r.asked ?? 0;
    return [
      LabeledField(
        label: w.amountToApprove,
        controller: _approveAmount,
        prefix: w.currency(r.currency),
        keyboard: const TextInputType.numberWithOptions(decimal: true),
        latin: true,
        error: _amountError,
      ),
      LabeledField(
        label: w.batchNumber,
        controller: _batch,
        hint: w.batchHint,
        latin: true,
        maxLength: 40,
        error: _batchError,
        onChanged: (_) {
          if (_batchError != null) setState(() => _batchError = null);
        },
      ),
      LabeledField(label: w.noteOptional, controller: _note, hint: w.noteHint, maxLength: 500),
      ?_errorNote(),
      ButtonPair(secondary: w.refuse, onSecondary: _refuse, primary: w.approveAmount(w.money(typed, r.currency)), onPrimary: _approve, busy: _busy),
    ];
  }

  List<Widget> _sendForm(Words w, MoneyRequest r) {
    final typed = typedAmount(_sentAmount.text) ?? r.approvedAmount ?? 0;
    final details = r.transferDetails.trim();
    final vendor = r.vendorName(w);
    final today = DateUtils.isSameDay(_day, DateTime.now());
    return [
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: Jy.soft, borderRadius: BorderRadius.circular(14), border: Border.all(color: Jy.softEdge)),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(w.sendTo, style: const TextStyle(fontSize: 12, color: Jy.g1)),
                  const SizedBox(height: 2),
                  Text(
                    vendor.isEmpty ? r.technician : vendor,
                    style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
                  ),
                  Text(
                    details.isEmpty ? (r.vendorPhone.isNotEmpty ? r.vendorPhone : w.noTransferDetails) : details,
                    style: TextStyle(fontSize: details.isEmpty && r.vendorPhone.isEmpty ? 12 : 14, color: Jy.g3, height: 1.45),
                  ),
                ],
              ),
            ),
            if (details.isNotEmpty || r.vendorPhone.isNotEmpty) ...[
              const SizedBox(width: 10),
              SizedBox(
                width: 44,
                height: 44,
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    padding: EdgeInsets.zero,
                    minimumSize: const Size(44, 44),
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                  ),
                  onPressed: () => copyText(context, [vendor, details.isEmpty ? r.vendorPhone : details].where((s) => s.isNotEmpty).join('\n')),
                  child: Icon(Icons.copy_rounded, size: 20, semanticLabel: w.copyTransfer),
                ),
              ),
            ],
          ],
        ),
      ),
      Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            w.howSent,
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Jy.g3),
          ),
          const SizedBox(height: 8),
          MethodButtons(
            options: [for (final m in const ['fawran', 'bank_transfer', 'cash']) (m, w.method(m))],
            value: _method,
            onChanged: (m) => setState(() => _method = m),
          ),
        ],
      ),
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: LabeledField(
              label: w.amountSent,
              controller: _sentAmount,
              prefix: w.currency(r.currency),
              keyboard: const TextInputType.numberWithOptions(decimal: true),
              latin: true,
              error: _amountError,
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: PickerField(label: w.daySent, value: today ? w.todayIs(w.day(_day)) : w.day(_day), onTap: _pickDay),
          ),
        ],
      ),
      LabeledField(label: w.referenceOptional, controller: _reference, hint: w.referenceHint, latin: true, maxLength: 60),
      ?_errorNote(),
      PrimaryButton(w.markSent(w.money(typed, r.currency)), busy: _busy, onPressed: _markSent),
      Text(
        w.sentFootnote(r.technician),
        style: const TextStyle(fontSize: 12, color: Jy.g1, height: 1.5),
      ),
      Align(
        alignment: AlignmentDirectional.centerStart,
        child: TextButton(onPressed: _busy ? null : _refuse, child: Text(w.refuseInstead)),
      ),
    ];
  }

  List<Widget> _sentView(Words w, MoneyRequest r) {
    final s = r.settlement;
    return [
      JCard(
        padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (r.approvedBy.isNotEmpty) _Line(w.stepApproved, r.approvedBy),
            _Line(w.sentHow, [w.method(r.method), if (r.reference.isNotEmpty) w.id(r.reference)].join(' · ')),
            if (r.sentBy.isNotEmpty) _Line(w.stepSent, r.sentBy),
            _Line(w.daySent, r.sentDate.isNotEmpty ? w.isoDay(r.sentDate) : w.day(r.sentAt)),
            _Line(w.stepSettled, s == null ? w.notOnSettlement : w.settlement(s['number'], r.settled), last: true),
          ],
        ),
      ),
      if (r.jobCostNote.isNotEmpty) NoteBox(r.jobCostNote, tone: Tone.amber, icon: Icons.info_outline_rounded),
    ];
  }

  List<Widget> _closedView(Words w, MoneyRequest r) => [
    NoteBox(
      r.status == 'cancelled'
          ? w.cancelledByTechnician
          : [if (r.refusedReason.isNotEmpty) w.ar ? '«${r.refusedReason}»' : '"${r.refusedReason}"', if (r.refusedBy.isNotEmpty) w.refusedBy(r.refusedBy)].join('\n'),
      tone: Tone.bad,
      icon: Icons.block_rounded,
    ),
  ];
}

class _Line extends StatelessWidget {
  const _Line(this.label, this.value, {this.last = false});
  final String label;
  final String value;
  final bool last;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(vertical: 11),
    decoration: BoxDecoration(
      border: last ? null : const Border(bottom: BorderSide(color: Jy.lineSoft)),
    ),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(fontSize: 14, color: Jy.g2)),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600, fontFeatures: tabular),
          ),
        ),
      ],
    ),
  );
}
