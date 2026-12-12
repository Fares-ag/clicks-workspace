import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/json.dart';
import '../core/models.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../core/words.dart';
import '../widgets/ui.dart';

/// Packages sold by technicians: the Fawran payments waiting for finance to
/// see the money arrive, then the month's sales by how they were paid.
class PackageSalesScreen extends StatefulWidget {
  const PackageSalesScreen({super.key});
  @override
  State<PackageSalesScreen> createState() => _PackageSalesScreenState();
}

class _PackageSalesScreenState extends State<PackageSalesScreen> {
  Json? _data;
  Object? _error;
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = (await context.api.get('/finance/package-sales')).map;
      if (mounted) setState(() => _data = res);
    } catch (e) {
      if (mounted) setState(() => _error = e);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  /// A sale was decided: it leaves the waiting list.
  void _decided(String id) {
    final data = _data;
    if (data == null) return;
    setState(() => _data = {...data, 'waiting_fawran': data['waiting_fawran'].list.where((s) => s.map['id'].str() != id).toList()});
    context.desk.refresh();
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final data = _data;
    final waiting = data?['waiting_fawran'].list.map((s) => s.map).toList() ?? const <Json>[];
    return Scaffold(
      body: JPage(
        onRefresh: _load,
        children: [
          BackLink(w.more),
          PageTitle(w.packageSales, below: data == null ? null : w.month(data['month'].str())),
          if (_error != null && data == null) ErrorBlock(w.error(_error!), onRetry: _load),
          if (_loading && data == null) const Loading(),
          if (data != null && waiting.isEmpty) EmptyBlock(icon: Icons.inventory_2_outlined, title: w.noFawranWaiting, text: w.noFawranText),
          for (final sale in waiting) FawranCard(key: ValueKey(sale['id'].str()), sale: sale, onDone: () => _decided(sale['id'].str())),
          if (data != null) _MonthCard(month: data['month'].str(), totals: data['totals'].map),
        ],
      ),
    );
  }
}

/// One Fawran sale: did the money arrive?
class FawranCard extends StatefulWidget {
  const FawranCard({super.key, required this.sale, required this.onDone});
  final Json sale;
  final VoidCallback onDone;
  @override
  State<FawranCard> createState() => _FawranCardState();
}

class _FawranCardState extends State<FawranCard> {
  final _reference = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _reference.dispose();
    super.dispose();
  }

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
      toast(context, done(res));
      widget.onDone();
    } on ApiError catch (e) {
      if (mounted) setState(() => _error = w.error(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _arrived() {
    final w = context.w;
    _run(
      () => context.api.post('/finance/package-sales/${widget.sale['id']}/confirm-fawran', {'reference': latinDigits(_reference.text.trim()), 'note': ''}),
      (res) => res['outcome'] == 'paid_duplicate' ? w.duplicateToast : w.confirmedToast,
    );
  }

  Future<void> _notReceived() async {
    final w = context.w;
    final api = context.api;
    final why = await askForWords(context, title: w.notReceivedTitle, label: w.reason, hint: w.notReceivedHint, button: w.notReceivedButton);
    if (why == null || !mounted) return;
    await _run(() => api.post('/finance/package-sales/${widget.sale['id']}/reject-fawran', {'note': why}), (_) => w.notReceivedToast);
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final s = widget.sale;
    final plan = nameIn(w, s['plan'].map);
    final seller = s['sold_by'].map['name'].str();
    final customer = s['customer'].map['name'].str();
    final car = s['vehicle'].map['label'].str();
    return JCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: StatusPill(w.fawranToConfirm, tone: PillTone.amber),
          ),
          const SizedBox(height: 10),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text(
                  w.id(s['number'].str()),
                  style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                ),
              ),
              Money(w.money(s['price'], s['currency'].str()), size: 22),
            ],
          ),
          Text(
            [plan, if (seller.isNotEmpty) w.soldBy(seller), w.ago(s['created_at'])].where((x) => x.isNotEmpty).join(' · '),
            style: const TextStyle(fontSize: 13, color: Jy.g1, height: 1.45),
          ),
          if (customer.isNotEmpty || car.isNotEmpty)
            Text(
              [customer, car].where((x) => x.isNotEmpty).join(' · '),
              style: const TextStyle(fontSize: 13, color: Jy.g1, height: 1.45),
            ),
          const SizedBox(height: 12),
          LabeledField(label: w.fawranRef, controller: _reference, hint: w.fawranRefHint, latin: true, maxLength: 80),
          if (_error != null) ...[const SizedBox(height: 10), NoteBox(_error!, tone: Tone.bad, icon: Icons.error_outline_rounded)],
          const SizedBox(height: 12),
          ButtonPair(secondary: w.notReceived, onSecondary: _notReceived, primary: w.moneyArrived, onPrimary: _arrived, busy: _busy),
        ],
      ),
    );
  }
}

class _MonthCard extends StatelessWidget {
  const _MonthCard({required this.month, required this.totals});
  final String month;
  final Json totals;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final currency = totals['currency'].str('QAR');
    final all = totals['amount'].number ?? 0;
    Widget bar(String method, String countKey, String amountKey) {
      final amount = totals[amountKey].number ?? 0;
      return Padding(
        padding: const EdgeInsets.only(top: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text('${w.method(method)} · ${w.n(totals[countKey])}', style: const TextStyle(fontSize: 13, fontFeatures: tabular)),
                ),
                Money(w.money(amount, currency), size: 14, weight: FontWeight.w600),
              ],
            ),
            const SizedBox(height: 5),
            ProgressLine(all <= 0 ? 0 : amount / all),
          ],
        ),
      );
    }

    return JCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          CardTitle(w.soFar(w.month(month)), trailing: w.sold(totals['sold'].whole, w.money(all, currency))),
          bar('cash', 'cash', 'cash_amount'),
          bar('card', 'card', 'card_amount'),
          bar('fawran', 'fawran', 'fawran_amount'),
        ],
      ),
    );
  }
}
