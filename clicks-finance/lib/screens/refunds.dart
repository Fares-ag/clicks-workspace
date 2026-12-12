import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/json.dart';
import '../core/models.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../core/words.dart';
import '../widgets/ui.dart';

/// Each pill's refund statuses.
const refundTabs = [
  ['requested', 'failed'],
  ['succeeded', 'processing'],
  ['rejected'],
];

/// Refunds: a finance admin approves or rejects; never the person who asked.
class RefundsScreen extends StatefulWidget {
  const RefundsScreen({super.key});
  @override
  State<RefundsScreen> createState() => _RefundsScreenState();
}

class _RefundsScreenState extends State<RefundsScreen> {
  int _tab = 0;
  final _rows = <int, List<Json>>{};
  final _totals = <int, int>{};
  Object? _error;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final tab = _tab;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final api = context.api;
      final pages = await Future.wait([
        for (final status in refundTabs[tab]) api.get('/finance/refunds', query: {'status': status, 'limit': 50}),
      ]);
      final rows = [for (final p in pages) ...p.map['refunds'].list.map((r) => r.map)]
        ..sort((a, b) => b['createdAt'].str().compareTo(a['createdAt'].str()));
      if (!mounted) return;
      setState(() {
        _rows[tab] = rows;
        _totals[tab] = pages.fold<int>(0, (n, p) => n + p.map['total'].whole);
      });
    } catch (e) {
      if (mounted) setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _select(int i) {
    setState(() => _tab = i);
    _load();
  }

  void _decided() {
    context.desk.refresh();
    _rows.remove(1);
    _rows.remove(2);
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final rows = _rows[_tab];
    final waiting = _totals[0] ?? AppScope.of(context).desk.refundsWaiting;
    return Scaffold(
      body: JPage(
        onRefresh: _load,
        children: [
          BackLink(w.more),
          PageTitle(w.refunds),
          Pills(items: [w.tabToApprove(waiting), w.tabDone, w.tabRejected], active: _tab, onTap: _select),
          if (_error != null && rows == null) ErrorBlock(w.error(_error!), onRetry: _load),
          if (_loading && rows == null) const Loading(),
          if (rows != null && rows.isEmpty)
            EmptyBlock(icon: Icons.undo_rounded, title: [w.emptyToApprove, w.emptyDone, w.emptyRejected][_tab]),
          for (final r in rows ?? const <Json>[]) RefundCard(key: ValueKey(r['_id'].str()), refund: r, onDone: _decided),
          if (_tab == 0 && rows != null && rows.isNotEmpty)
            Text(
              w.onlyAdmins,
              style: const TextStyle(fontSize: 12, color: Jy.g1, height: 1.5),
            ),
        ],
      ),
    );
  }
}

class RefundCard extends StatefulWidget {
  const RefundCard({super.key, required this.refund, required this.onDone});
  final Json refund;
  final VoidCallback onDone;
  @override
  State<RefundCard> createState() => _RefundCardState();
}

class _RefundCardState extends State<RefundCard> {
  final _reference = TextEditingController();
  bool _busy = false;
  String? _error;
  String? _referenceError;

  @override
  void dispose() {
    _reference.dispose();
    super.dispose();
  }

  Json get r => widget.refund;
  String get _id => r['_id'].str(r['id'].str());
  bool get _manual => r['method'].str() == 'manual';

  Future<void> _run(Future<Object?> Function() call, String Function(Json) done) async {
    if (_busy) return;
    final w = context.w;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final res = (await call()).map;
      if (!mounted) return;
      toast(context, done(res['refund'].map));
      widget.onDone();
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = w.error(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _approve() {
    final w = context.w;
    final reference = latinDigits(_reference.text.trim());
    if (_manual && reference.isEmpty) {
      setState(() => _referenceError = w.refundRefMissing);
      return;
    }
    _run(
      () => context.api.post('/finance/refunds/$_id/approve', {if (reference.isNotEmpty) 'manual_reference': reference}),
      (refund) => refund['status'] == 'succeeded' ? w.refundDoneToast : w.refundApprovedToast,
    );
  }

  Future<void> _reject() async {
    final w = context.w;
    final api = context.api;
    final why = await askForWords(context, title: w.rejectTitle, label: w.reason, hint: w.rejectHint, button: w.rejectButton);
    if (why == null || !mounted) return;
    await _run(() => api.post('/finance/refunds/$_id/reject', {'reason': why}), (_) => w.refundRejectedToast);
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final me = AppScope.of(context).session.user;
    final status = r['status'].str();
    final job = r['job'] is Map ? r['job'].map : null;
    final isJob = r['kind'].str() == 'job';
    final ref = job?['job_reference'].str() ?? '';
    final heading = isJob ? (ref.isEmpty ? w.jobWord : '${w.id(ref)} · ${w.jobWord}') : w.packageWord;
    final paid = job == null || job['payment_method'].str().isEmpty
        ? ''
        : w.paidBy(w.paymentWord(job['payment_method'].str()));
    final asker = r['requested_by'].map;
    final open = status == 'requested' || status == 'failed';
    final mine = me != null && asker['id'].str() == me.id;
    final canDecide = open && me != null && me.isAdmin && !mine;

    return JCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(heading, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                    if (paid.isNotEmpty) Text(paid, style: const TextStyle(fontSize: 13, color: Jy.g1)),
                  ],
                ),
              ),
              Money(w.money(r['amount'], r['currency'].str()), size: 22),
            ],
          ),
          if (r['reason'].str().isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              w.ar ? '«${r['reason']}»' : '"${r['reason']}"',
              style: const TextStyle(fontSize: 13, height: 1.45, color: Jy.g2),
            ),
          ],
          if (asker['name'].str().isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              w.askedBy(asker['name'].str(), _when(w, r['createdAt'])),
              style: const TextStyle(fontSize: 13, color: Jy.g1),
            ),
          ],
          ..._state(w, status, open, canDecide, mine, me?.isAdmin ?? false),
        ],
      ),
    );
  }

  String _when(Words w, Object? at) {
    final t = Words.when(at);
    if (t == null) return '';
    return DateUtils.isSameDay(t, DateTime.now()) ? w.clock(t) : w.day(t);
  }

  List<Widget> _state(Words w, String status, bool open, bool canDecide, bool mine, bool admin) {
    switch (status) {
      case 'succeeded':
        return [
          const SizedBox(height: 10),
          Row(
            children: [
              const Icon(Icons.check_rounded, size: 18, color: Jy.green),
              const SizedBox(width: 6),
              Expanded(
                child: Text(w.refunded(r['credit_note_number'].str()), style: const TextStyle(fontSize: 13, color: Jy.green)),
              ),
            ],
          ),
        ];
      case 'processing':
        return [
          const SizedBox(height: 10),
          NoteBox(w.refundProcessing, tone: Tone.amber, icon: Icons.hourglass_top_rounded),
        ];
      case 'rejected':
        final by = r['rejected_by'].map['name'].str();
        final why = r['rejection_reason'].str();
        return [
          const SizedBox(height: 10),
          NoteBox([if (why.isNotEmpty) w.ar ? '«$why»' : '"$why"', if (by.isNotEmpty) w.rejectedBy(by)].join('\n'), tone: Tone.bad, icon: Icons.block_rounded),
        ];
    }
    if (!open) return const [];
    return [
      if (status == 'failed' && r['error'].str().isNotEmpty) ...[
        const SizedBox(height: 10),
        NoteBox(w.refundFailed(r['error'].str()), tone: Tone.amber, icon: Icons.warning_amber_rounded),
      ],
      const SizedBox(height: 10),
      NoteBox(_manual ? w.manualNote : w.providerNote),
      if (canDecide) ...[
        if (_manual) ...[
          const SizedBox(height: 12),
          LabeledField(label: w.refundRef, controller: _reference, latin: true, maxLength: 200, error: _referenceError),
        ],
        if (_error != null) ...[const SizedBox(height: 10), NoteBox(_error!, tone: Tone.bad, icon: Icons.error_outline_rounded)],
        const SizedBox(height: 12),
        ButtonPair(secondary: w.reject, onSecondary: _reject, primary: w.approveRefund, onPrimary: _approve, busy: _busy),
      ] else if (mine && admin) ...[
        const SizedBox(height: 10),
        NoteBox(w.youAsked, icon: Icons.info_outline_rounded),
      ],
    ];
  }
}
