import 'package:flutter/material.dart';

import '../core/desk.dart';
import '../core/json.dart';
import '../core/models.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../core/words.dart';
import '../widgets/ui.dart';
import 'request.dart';

/// The four lists, in the order of the pills.
const requestStatuses = ['waiting', 'approved', 'sent', 'refused,cancelled'];

class _List {
  List<MoneyRequest> rows = [];
  int total = 0;
  int page = 0;
  bool loading = false;
  Object? error;
  bool get more => rows.length < total;
}

/// The Requests tab: Asked, Approved, Sent and Refused, newest first.
/// [tab] is shared with Home, whose steps open the matching pill.
class RequestsScreen extends StatefulWidget {
  const RequestsScreen({super.key, required this.tab});
  final ValueNotifier<int> tab;

  @override
  State<RequestsScreen> createState() => _RequestsScreenState();
}

class _RequestsScreenState extends State<RequestsScreen> {
  final _lists = List.generate(4, (_) => _List());
  Json _counts = const {};
  Json _summary = const {};
  Desk? _desk;
  DateTime? _seen;

  int get _tab => widget.tab.value;

  @override
  void initState() {
    super.initState();
    widget.tab.addListener(_tabChanged);
    WidgetsBinding.instance.addPostFrameCallback((_) => _load(_tab));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final desk = context.desk;
    if (_desk != desk) {
      _desk?.removeListener(_deskChanged);
      _desk = desk..addListener(_deskChanged);
      _seen = desk.at;
    }
  }

  @override
  void dispose() {
    widget.tab.removeListener(_tabChanged);
    _desk?.removeListener(_deskChanged);
    super.dispose();
  }

  void _tabChanged() {
    setState(() {});
    _load(_tab);
  }

  /// The figures were read again (an alert, the app came back): so is the list.
  void _deskChanged() {
    final at = _desk?.at;
    if (at == null || at == _seen) return;
    _seen = at;
    if (mounted) _load(_tab);
  }

  Future<void> _load(int i, {bool more = false}) async {
    final list = _lists[i];
    if (list.loading) return;
    setState(() {
      list.loading = true;
      list.error = null;
    });
    final page = more ? list.page + 1 : 1;
    try {
      final res = (await context.api.get('/finance/money-requests', query: {'status': requestStatuses[i], 'page': page, 'limit': 25})).map;
      final rows = res['requests'].list.map((r) => MoneyRequest(r.map)).toList();
      if (!mounted) return;
      setState(() {
        list.rows = more ? [...list.rows, ...rows] : rows;
        list.page = page;
        list.total = res['total'].whole;
        _counts = res['counts'].map;
        _summary = res['summary'].map;
      });
    } catch (e) {
      if (mounted) setState(() => list.error = e);
    } finally {
      if (mounted) setState(() => list.loading = false);
    }
  }

  /// After an action there the figures are read again, and this list with
  /// them (see _deskChanged).
  void _open(MoneyRequest r) => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => RequestScreen(request: r)));

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final desk = AppScope.of(context).desk;
    final list = _lists[_tab];
    final asked = _counts.isEmpty ? desk.asked : _counts['waiting'].whole;
    final approved = _counts.isEmpty ? desk.approved : _counts['approved'].whole;
    final children = <Widget>[
      PageTitle(w.requests),
      Pills(
        items: [w.tabAsked(asked), w.tabApproved(approved), w.tabSent, w.tabRefused],
        active: _tab,
        onTap: (i) => widget.tab.value = i,
      ),
      if (_tab == 2 && _summary.isNotEmpty) _SentSummary(summary: _summary['sent'].map, journey: desk.journey),
      if (list.error != null && list.rows.isEmpty) ErrorBlock(w.error(list.error!), onRetry: () => _load(_tab)),
      if (list.loading && list.rows.isEmpty) const Loading(),
      if (!list.loading && list.error == null && list.rows.isEmpty) _empty(w),
      for (final r in list.rows) RequestRow(key: ValueKey('mr-${r.id}'), request: r, onTap: () => _open(r)),
      if (list.more)
        Center(
          child: list.loading
              ? const Padding(padding: EdgeInsets.all(12), child: Spinner(color: Jy.red))
              : TextButton(onPressed: () => _load(_tab, more: true), child: Text(w.showMore)),
        ),
    ];
    return JPage(gap: 12, onRefresh: () => _load(_tab), children: children);
  }

  Widget _empty(Words w) => switch (_tab) {
    0 => EmptyBlock(icon: Icons.inbox_outlined, title: w.emptyAsked, text: w.emptyAskedText),
    1 => EmptyBlock(icon: Icons.task_alt_rounded, title: w.emptyApproved),
    2 => EmptyBlock(icon: Icons.payments_outlined, title: w.emptySent),
    _ => EmptyBlock(icon: Icons.block_rounded, title: w.emptyRefused),
  };
}

/// Top of the Sent tab: what went out this month, and where it is.
class _SentSummary extends StatelessWidget {
  const _SentSummary({required this.summary, required this.journey});
  final Json summary;
  final Json journey;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final currency = journey['currency'].str('QAR');
    final withTechs = journey['sent'].map['count'].whole;
    final settled = journey['settled'].map['count'].whole;
    return HeroCard(
      label: w.sentIn(w.month(summary['month'].str())),
      figure: w.money(summary['month_amount'], currency),
      caption: [
        w.requestCount(summary['month_count'].whole),
        if (journey.isNotEmpty) w.settledThisMonth(settled),
        if (journey.isNotEmpty) w.withTechnicians(withTechs),
      ].join(' · '),
      icon: Icons.north_east_rounded,
    );
  }
}

/// A request's status as the pill shows it: "Asked", "Approved", "Sent",
/// "Settled", "Refused", "Cancelled".
String statusWord(Words w, MoneyRequest r) {
  final word = w.status(r.status == 'sent' && r.settled ? 'settled' : r.status);
  return word.isEmpty || w.ar ? word : word[0].toUpperCase() + word.substring(1);
}

/// One request in a list: who, what for, how much, and how far it has gone.
class RequestRow extends StatelessWidget {
  const RequestRow({super.key, required this.request, required this.onTap});
  final MoneyRequest request;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final r = request;
    final when = r.status == 'waiting'
        ? w.ago(r.createdAt)
        : r.status == 'sent'
        ? (r.sentDate.isNotEmpty ? w.isoDay(r.sentDate) : w.day(r.sentAt))
        : w.day(r.createdAt);
    final sub = [r.purposeIn(w), if (r.jobRef.isNotEmpty) w.id(r.jobRef), if (r.vendorName(w).isNotEmpty) r.vendorName(w), when].join(' · ');
    final under = switch (r.status) {
      'sent' => w.method(r.method),
      'approved' => r.batch.isEmpty ? w.status('approved') : w.batch(r.batch),
      'refused' || 'cancelled' => w.status(r.status),
      _ => '',
    };
    return JCard(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(14, 14, 16, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Initials(r.technician, size: 42),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      r.technician,
                      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Jy.ink),
                    ),
                    Text(
                      sub,
                      style: const TextStyle(fontSize: 12.5, color: Jy.g1, height: 1.45, fontFeatures: tabular),
                    ),
                    if (under.isNotEmpty && !r.closed && under != w.status(r.status))
                      Text(
                        under,
                        style: const TextStyle(fontSize: 12.5, color: Jy.g3, height: 1.45, fontWeight: FontWeight.w500, fontFeatures: tabular),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 10),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Money(w.money(r.amount, r.currency), size: 17, color: r.closed ? Jy.g1 : Jy.ink, struck: r.closed),
                  const SizedBox(height: 6),
                  StatusPill(statusWord(w, r), tone: StatusPill.ofRequest(r.status, settled: r.settled)),
                ],
              ),
            ],
          ),
          if (!r.closed) ...[const SizedBox(height: 12), SegBar(r.step)],
        ],
      ),
    );
  }
}
