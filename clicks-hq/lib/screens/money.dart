import 'dart:io';

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';

String _month(DateTime t) => '${t.year}-${t.month.toString().padLeft(2, '0')}';

String _monthWords(String m) {
  final t = DateTime.tryParse('$m-01');
  if (t == null) return m;
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return '${names[t.month - 1]} ${t.year}';
}

String _shortMonth(String m) {
  final t = DateTime.tryParse('$m-01');
  if (t == null) return m;
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return names[t.month - 1];
}

/// The month in money: the group in dollars, the budget, each country in its
/// own currency. Same figures as the website's Financials page.
class MoneyScreen extends StatefulWidget {
  const MoneyScreen({super.key});
  @override
  State<MoneyScreen> createState() => _MoneyScreenState();
}

class _MoneyScreenState extends State<MoneyScreen> {
  late String month = _month(DateTime.now().toUtc());

  void _step(int by) {
    final t = DateTime.parse('$month-01');
    final next = DateTime.utc(t.year, t.month + by);
    final now = DateTime.now().toUtc();
    if (next.isAfter(DateTime.utc(now.year, now.month))) return;
    setState(() => month = _month(next));
  }

  @override
  Widget build(BuildContext context) {
    final current = month == _month(DateTime.now().toUtc());
    return Live(
      title: 'Money',
      args: month,
      every: const Duration(minutes: 2),
      keepAs: 'money',
      load: (api) async {
        final r = await Future.wait([
          api.get('/super/insights/financials', query: {'month': month}),
          api.get('/super/insights/financials/trend', query: {'month': month, 'months': 6}),
        ]);
        return {'fin': r[0], 'trend': r[1]};
      },
      builder: (context, data, state) {
        final fin = data.map['fin'].map;
        final t = fin['total'].map;
        final budget = fin['budget'].map;
        final countries = fin['countries'].list.map((c) => c.map).toList();
        final trend = data.map['trend'].map;
        final months = trend['months'].list.map((m) => '$m').toList();
        final revenueByMonth = trend['total'].list.map((p) => F.d(p.map['revenue_usd']) ?? 0).toList();
        final profit = F.d(t['profit_usd']) ?? 0;
        final unpaid = F.d(t['unpaid_usd']) ?? 0;
        return HqPage(
          kicker: current ? 'This month so far' : 'A month that has ended',
          title: 'Money',
          onRefresh: refreshOf(state),
          actions: [IconBox(icon: Icons.ios_share_rounded, label: 'Board pack', onTap: () => _boardPack(context, month))],
          children: [
            InHeader(_MonthSwitch(words: _monthWords(month), onBefore: () => _step(-1), onAfter: current ? null : () => _step(1))),
            Freshness(state),
            HeroTile(
              label: countries.length > 1 ? 'Revenue, all countries' : 'Revenue',
              value: F.d(t['revenue_usd']),
              format: F.usd,
              side: F.change(t['revenue_change']),
              sub: current && t['forecast_revenue_usd'] != null
                  ? 'Heading for ${F.usd(t['forecast_revenue_usd'])} by the end of the month'
                  : '${F.num(t['jobs'])} jobs completed',
              child: revenueByMonth.length > 1 ? _MonthBars(months: months, values: revenueByMonth) : null,
            ),
            if (t['complete'] == false)
              Note(
                'Left out of the dollar total: ${t['missing_rate'].list.join(', ')}. Set their dollar rate on the website.',
                tone: Tone.warn,
                icon: Icons.currency_exchange_rounded,
              ),
            ListBox(
              plain: true,
              children: [
                _MoneyRow(
                  icon: Icons.trending_up_rounded,
                  color: Hq.good,
                  label: 'Profit',
                  sub: 'after ${F.usd(t['running_costs_usd'])} running costs',
                  value: F.usd(t['profit_usd']),
                  valueColor: profit < 0 ? Hq.bad : null,
                ),
                _MoneyRow(
                  icon: Icons.pie_chart_rounded,
                  color: Hq.info,
                  label: 'Margin',
                  sub: 'gross profit ${F.usd(t['gross_profit_usd'])}',
                  value: F.percent(t['margin']),
                ),
                _MoneyRow(
                  icon: Icons.account_balance_wallet_rounded,
                  color: Hq.body,
                  label: 'Cash with technicians',
                  sub: 'in cash boxes ${F.usd(t['cash_in_boxes_usd'])}',
                  value: F.usd(t['cash_with_technicians_usd']),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CashChaseScreen())),
                ),
                _MoneyRow(
                  icon: Icons.receipt_long_rounded,
                  color: Hq.warn,
                  label: 'Unpaid jobs',
                  sub: 'finished, not paid yet',
                  value: F.usd(t['unpaid_usd']),
                  valueColor: unpaid > 0 ? Hq.warn : null,
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CashChaseScreen(unpaid: true))),
                  last: true,
                ),
              ],
            ),
            if (budget.isNotEmpty) ...[const SectionLabel('Budget'), _Budget(budget)],
            const SectionLabel('Countries'),
            for (var i = 0; i < countries.length; i++)
              _CountryMoney(
                c: countries[i],
                index: i,
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => CountryMoneyScreen(c: countries[i]))),
              ),
            Box(
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CashChaseScreen())),
              padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
              child: const Row(
                children: [
                  IconDot(Icons.savings_outlined, color: Hq.red, size: 46),
                  SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Cash to chase', style: TextStyle(fontWeight: FontWeight.w600, fontSize: 15.5, height: 1.4)),
                        Text('Who holds cash, and jobs still unpaid', style: TextStyle(fontSize: 13.5, color: Hq.dim, height: 1.4)),
                      ],
                    ),
                  ),
                  Icon(Icons.chevron_right_rounded, color: Hq.faint),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}

/// < December 2026 > in the red header.
class _MonthSwitch extends StatelessWidget {
  const _MonthSwitch({required this.words, required this.onBefore, required this.onAfter});
  final String words;
  final VoidCallback onBefore;
  final VoidCallback? onAfter;

  @override
  Widget build(BuildContext context) {
    Widget btn(IconData icon, String label, VoidCallback? onTap) => Semantics(
      button: true,
      label: label,
      enabled: onTap != null,
      child: Material(
        color: Colors.white.withValues(alpha: onTap == null ? 0.06 : 0.18),
        shape: const CircleBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            width: 40,
            height: 40,
            child: Icon(icon, color: Colors.white.withValues(alpha: onTap == null ? 0.32 : 1)),
          ),
        ),
      ),
    );
    return Container(
      height: 48,
      padding: const EdgeInsets.symmetric(horizontal: 4),
      decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(24)),
      child: Row(
        children: [
          btn(Icons.chevron_left_rounded, 'Month before', onBefore),
          Expanded(
            child: Text(
              words,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, color: Colors.white),
            ),
          ),
          btn(Icons.chevron_right_rounded, 'Month after', onAfter),
        ],
      ),
    );
  }
}

class _MoneyRow extends StatelessWidget {
  const _MoneyRow({
    required this.icon,
    required this.color,
    required this.label,
    required this.sub,
    required this.value,
    this.valueColor,
    this.onTap,
    this.last = false,
  });
  final IconData icon;
  final Color color;
  final String label, sub, value;
  final Color? valueColor;
  final VoidCallback? onTap;
  final bool last;

  @override
  Widget build(BuildContext context) => RowTile(
    lead: IconDot(icon, color: color, size: 44),
    title: label,
    sub: sub,
    trail: Text(
      value,
      style: TextStyle(fontSize: 18, fontWeight: FontWeight.w600, letterSpacing: -0.2, color: valueColor ?? Hq.ink),
    ),
    onTap: onTap,
    last: last,
  );
}

/// The last months' revenue as rounded bars; this month in white.
class _MonthBars extends StatelessWidget {
  const _MonthBars({required this.months, required this.values});
  final List<String> months;
  final List<double> values;
  @override
  Widget build(BuildContext context) {
    final top = values.fold<double>(0, (a, b) => a > b ? a : b);
    return Semantics(
      label: 'Revenue in the last ${values.length} months',
      child: TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: const Duration(milliseconds: 800),
        curve: Curves.easeOutCubic,
        builder: (_, t, _) => Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            for (var i = 0; i < values.length; i++)
              Expanded(
                child: Column(
                  children: [
                    SizedBox(
                      height: 62,
                      child: Align(
                        alignment: Alignment.bottomCenter,
                        child: Container(
                          width: 34,
                          height: top <= 0 ? 3 : (62 * values[i] / top * t).clamp(3, 62).toDouble(),
                          decoration: BoxDecoration(
                            color: Colors.white.withValues(alpha: i == values.length - 1 ? 1 : 0.28),
                            borderRadius: const BorderRadius.vertical(top: Radius.circular(8), bottom: Radius.circular(4)),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      i < months.length ? _shortMonth(months[i]) : '',
                      style: TextStyle(
                        fontSize: 12.5,
                        height: 1.3,
                        fontWeight: i == values.length - 1 ? FontWeight.w600 : FontWeight.w400,
                        color: Colors.white.withValues(alpha: i == values.length - 1 ? 1 : 0.72),
                      ),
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

class _Budget extends StatelessWidget {
  const _Budget(this.b);
  final Json b;

  @override
  Widget build(BuildContext context) {
    Widget line(String label, Json l, String Function(Object?) fmt) {
      final reached = F.d(l['reached']) ?? 0;
      final forecast = F.d(l['forecast_reached']);
      final behind = b['running'] == true && forecast != null && forecast < 95;
      return Padding(
        padding: const EdgeInsets.only(bottom: 18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: Text(label, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)),
                ),
                Text.rich(
                  TextSpan(
                    text: fmt(l['actual']),
                    style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15),
                    children: [
                      TextSpan(
                        text: ' of ${fmt(l['target'])}',
                        style: const TextStyle(fontWeight: FontWeight.w400, color: Hq.dim),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            Meter(value: reached / 100, color: behind ? Hq.warn : Hq.red),
            const SizedBox(height: 8),
            Text.rich(
              TextSpan(
                text: '${F.percent(reached, digits: 0)} reached',
                style: TextStyle(fontWeight: FontWeight.w600, color: behind ? Hq.warnInk : Hq.ink),
                children: [
                  if (b['running'] == true)
                    TextSpan(
                      text: ' · heading for ${F.percent(forecast, digits: 0)}',
                      style: TextStyle(fontWeight: behind ? FontWeight.w600 : FontWeight.w400, color: behind ? Hq.warnInk : Hq.dim),
                    ),
                ],
              ),
              style: const TextStyle(fontSize: 13),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (b['revenue'] != null) line('Revenue', b['revenue'].map, F.usd),
        if (b['profit'] != null) line('Profit', b['profit'].map, F.usd),
        if (b['jobs'] != null) line('Jobs', b['jobs'].map, F.num),
      ],
    );
  }
}

class _CountryMoney extends StatelessWidget {
  const _CountryMoney({required this.c, required this.index, required this.onTap});
  final Json c;
  final int index;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final target = c['target'].map;
    final reached = F.d(target['revenue_reached']);
    final change = F.change(c['changes'].map['revenue']);
    return Box(
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(14, 14, 10, 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Flag(c['code']?.toString(), size: 40),
              const SizedBox(width: 12),
              Expanded(
                child: Text(c['name'].str(), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600)),
              ),
              if (change.isNotEmpty) Badge2(change, tone: change.startsWith('+') ? Tone.good : (change.startsWith('-') ? Tone.bad : Tone.plain)),
              const Icon(Icons.chevron_right_rounded, color: Hq.faint),
            ],
          ),
          const SizedBox(height: 12),
          Padding(
            padding: const EdgeInsets.only(right: 4),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(child: _Fig('Revenue', F.amt(c['revenue']), F.amtUsd(c['revenue']))),
                Expanded(child: _Fig('Profit', F.amt(c['profit']), 'margin ${F.percent(c['margin'])}')),
                Expanded(child: _Fig('Unpaid', F.amt(c['unpaid'].map['amount']), countLabelJobs(asInt(c['unpaid'].map['jobs'])))),
              ],
            ),
          ),
          if (reached != null) ...[
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.only(right: 4),
              child: Meter(value: reached / 100, height: 8),
            ),
            const SizedBox(height: 6),
            Text('${F.percent(reached, digits: 0)} of the month\'s target', style: const TextStyle(fontSize: 12.5, color: Hq.dim)),
          ],
        ],
      ),
    );
  }
}

String countLabelJobs(int n) => n == 1 ? '1 job' : '${F.num(n)} jobs';

class _Fig extends StatelessWidget {
  const _Fig(this.label, this.value, this.sub);
  final String label, value, sub;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(right: 8),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: const TextStyle(fontSize: 12.5, color: Hq.dim, height: 1.35)),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(value, maxLines: 1, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, height: 1.45)),
        ),
        Text(
          sub,
          style: const TextStyle(fontSize: 12, color: Hq.dim, height: 1.35),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
        ),
      ],
    ),
  );
}

/// One country's month, line by line, in its own currency.
class CountryMoneyScreen extends StatelessWidget {
  const CountryMoneyScreen({super.key, required this.c});
  final Json c;

  @override
  Widget build(BuildContext context) {
    final cash = c['cash'].map;
    final unpaid = c['unpaid'].map;
    final fee = c['head_office_fee'].map;
    final tax = c['tax'].map;
    final per = c['per_job'].map;
    final perTech = c['per_technician'].map;
    final settle = c['settlements'].map;
    final audit = c['audit'].map;
    final yearAgo = c['year_ago'].map;
    final methods = c['payment_methods'].list.map((m) => m.map).toList();
    return HqPage(
      kicker: _monthWords(c['month'].str()),
      title: c['name'].str(),
      titleLead: Flag(c['code']?.toString(), size: 30, border: 2),
      children: [
        HeroTile(
          label: 'Revenue',
          text: F.amt(c['revenue']),
          side: F.change(c['changes'].map['revenue']),
          sub:
              '${F.amtUsd(c['revenue'])} · ${countLabelJobs(asInt(c['jobs']))} completed'
              '${c['usd_rate'] != null ? ' · ${c['currency']} ${c['usd_rate']} to the dollar' : ''}',
        ),
        if (c['truncated'] == true) const Note('Too many jobs to read them all: these figures are partial.', tone: Tone.warn),
        Box(
          child: Column(
            children: [
              KV('Revenue', F.amt(c['revenue'])),
              KV('Job costs', F.amt(c['cost'])),
              KV('Gross profit', F.amt(c['gross_profit'])),
              KV('Running costs', F.amt(c['running_costs'])),
              KV('Profit', F.amt(c['profit']), valueColor: (F.d(c['profit'].map['amount']) ?? 0) < 0 ? Hq.bad : Hq.goodInk),
              KV('Margin', F.percent(c['margin'])),
              KV('Refunded', F.amt(c['refunded'])),
              KV('Waived', F.amt(c['waived']), last: fee.isEmpty && tax.isEmpty),
              if (fee.isNotEmpty) KV('Head office fee (${F.percent(fee['percent'], digits: 0)})', F.amt(fee['due']), last: tax.isEmpty),
              if (tax.isNotEmpty)
                KV('${tax['name']} within revenue (${F.percent(tax['percent'], digits: 0)})', F.amt(tax['within_revenue']), last: true),
            ],
          ),
        ),
        const SectionLabel('Per job and per technician'),
        TileGrid(
          children: [
            Stat(label: 'Revenue per job', value: F.amt(per['revenue']), sub: 'profit ${F.amt(per['gross_profit'])}'),
            Stat(
              label: 'Per technician',
              value: F.amt(perTech['revenue']),
              sub: '${F.num(perTech['technicians'])} technicians · ${F.d(perTech['jobs'])?.toStringAsFixed(1) ?? '–'} jobs each',
            ),
            Stat(
              label: 'A year ago',
              value: F.amt(yearAgo['revenue']),
              sub: yearAgo.isEmpty ? 'no figures' : '${F.change(yearAgo['revenue_change'])} on ${_monthWords(yearAgo['month'].str())}',
            ),
            Stat(label: 'Audited', value: F.percent(audit['share']), sub: '${F.num(audit['not_audited'])} jobs not audited'),
          ],
        ),
        if (methods.isNotEmpty) ...[
          const SectionLabel('How customers paid'),
          Box(
            child: Column(
              children: [
                for (var i = 0; i < methods.length; i++)
                  Padding(
                    padding: EdgeInsets.only(bottom: i == methods.length - 1 ? 0 : 12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(_method(methods[i]['method'].str()), style: const TextStyle(fontWeight: FontWeight.w700)),
                            ),
                            Text(
                              '${F.amt(methods[i]['revenue'])} · ${F.percent(methods[i]['share'], digits: 0)}',
                              style: const TextStyle(fontSize: 13, color: Hq.body),
                            ),
                          ],
                        ),
                        const SizedBox(height: 5),
                        Meter(value: (F.d(methods[i]['share']) ?? 0) / 100, height: 6),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        const SectionLabel('Cash, as it stands now'),
        Box(
          child: Column(
            children: [
              KV('With technicians', F.amt(cash['with_technicians'])),
              KV('Technicians holding cash', F.num(cash['technicians_holding'])),
              KV(
                'Not settled for 14 days',
                '${F.num(cash['overdue_technicians'])} · ${F.amt(cash['overdue'])}',
                valueColor: asInt(cash['overdue_technicians']) > 0 ? Hq.warnInk : null,
              ),
              KV('In the cash box', F.amt(cash['in_cash_box'])),
              KV('Settlements closed this month', '${F.num(settle['closed'])} · short ${F.amt(settle['short'])}', last: true),
            ],
          ),
        ),
        if (asInt(unpaid['jobs']) > 0) ...[
          const SectionLabel('Unpaid jobs'),
          Box(
            child: Column(
              children: [
                for (final (i, b) in unpaid['buckets'].list.map((b) => b.map).indexed)
                  KV(
                    b['label'].str(),
                    '${countLabelJobs(asInt(b['jobs']))} · ${F.amt(b['amount'])}',
                    last: i == unpaid['buckets'].list.length - 1,
                    valueColor: b['key'] == 'older' && asInt(b['jobs']) > 0 ? Hq.bad : null,
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }

  static String _method(String m) => switch (m) {
    'card' => 'Card',
    'wallet' => 'Wallet',
    'cash' => 'Cash',
    'fawran' => 'Fawran',
    'membership' => 'Membership',
    'waived' => 'Waived',
    'pay_later' => 'Pay later',
    _ => 'Not recorded',
  };
}

/// Who holds cash, how long since they settled, and jobs never paid.
class CashChaseScreen extends StatefulWidget {
  const CashChaseScreen({super.key, this.unpaid = false});
  final bool unpaid;
  @override
  State<CashChaseScreen> createState() => _CashChaseScreenState();
}

class _CashChaseScreenState extends State<CashChaseScreen> {
  late bool unpaid = widget.unpaid;
  String country = 'all';

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Cash to chase',
      every: const Duration(minutes: 2),
      keepAs: 'cash',
      load: (api) => api.get('/super/insights/cash-chase', query: {'limit': 100}),
      builder: (context, data, state) {
        final all = data.map['countries'].list.map((c) => c.map).toList();
        final shown = all.where((c) => country == 'all' || c['code'] == country).toList();
        final children = <Widget>[
          Pills(
            options: const [(false, 'Cash with technicians'), (true, 'Unpaid jobs')],
            selected: unpaid,
            onSelect: (v) => setState(() => unpaid = v),
          ),
          if (all.length > 1)
            Pills(
              options: [('all', 'Every country'), for (final c in all) (c['code'].str(), c['name'].str())],
              selected: country,
              onSelect: (v) => setState(() => country = v),
            ),
          Freshness(state),
        ];
        for (final c in shown) {
          if (!unpaid) {
            final techs = c['technicians'].list.map((t) => t.map).toList();
            children.add(SectionLabel('${c['name']} · ${F.amt(c['with_technicians'])} with ${countLabelTech(asInt(c['technicians_holding']))}'));
            if (techs.isEmpty) {
              children.add(const Empty('Nobody holds cash.'));
            } else {
              children.add(
                ListBox(
                  children: [
                    for (var i = 0; i < techs.length; i++)
                      RowTile(
                        lead: Avatar(techs[i]['name'].str(), tone: techs[i]['overdue'] == true ? Tone.warn : Tone.info, size: 38),
                        title: techs[i]['name'].str(),
                        sub: techs[i]['days_since'] == null
                            ? 'Never settled'
                            : 'Settled ${techs[i]['days_since']} days ago${techs[i]['active'] == false ? ' · account off' : ''}',
                        trail: Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(F.amt(techs[i]['cash']), style: const TextStyle(fontWeight: FontWeight.w800)),
                            if (techs[i]['overdue'] == true) const Badge2('Overdue', tone: Tone.warn),
                          ],
                        ),
                        last: i == techs.length - 1,
                      ),
                  ],
                ),
              );
            }
          } else {
            final jobs = c['unpaid_jobs'].list.map((j) => j.map).toList();
            children.add(SectionLabel('${c['name']} · ${countLabelJobs(jobs.length)} unpaid'));
            if (jobs.isEmpty) {
              children.add(const Empty('Every finished job is paid.'));
            } else {
              children.add(
                ListBox(
                  children: [
                    for (var i = 0; i < jobs.length; i++)
                      RowTile(
                        lead: Avatar(jobs[i]['customer'].str('?'), tone: asInt(jobs[i]['days']) > 30 ? Tone.bad : Tone.warn, size: 38, square: true),
                        title: '${jobs[i]['reference']} · ${jobs[i]['service']}',
                        sub:
                            '${jobs[i]['customer']}${jobs[i]['technician'] != null ? ' · ${jobs[i]['technician']}' : ''} · ${jobs[i]['days']} days ago',
                        trail: Text(F.amt(jobs[i]['amount']), style: const TextStyle(fontWeight: FontWeight.w800)),
                        last: i == jobs.length - 1,
                      ),
                  ],
                ),
              );
            }
          }
        }
        children.add(const Note('Settling cash and taking payment are done by each country\'s finance team in their portal.'));
        return HqPage(
          title: 'Cash to chase',
          kicker: 'As it stands now · ${F.clock(data.map['at'])}',
          onRefresh: refreshOf(state),
          children: children,
        );
      },
    );
  }
}

String countLabelTech(int n) => n == 1 ? '1 technician' : '${F.num(n)} technicians';

/// Downloads the month's board pack (Excel) and opens the share sheet.
Future<void> _boardPack(BuildContext context, String month) async {
  toast(context, 'Making the board pack for ${_monthWords(month)}…');
  try {
    final bytes = await context.api.bytes('/super/insights/board-pack.xlsx', query: {'month': month});
    final dir = await getTemporaryDirectory();
    final file = File('${dir.path}/QTree-board-pack-$month.xlsx');
    await file.writeAsBytes(bytes, flush: true);
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')],
        subject: 'Board pack ${_monthWords(month)}',
      ),
    );
  } on ApiError catch (e) {
    if (context.mounted) toast(context, e.message);
  } catch (e) {
    if (context.mounted) toast(context, 'Could not make the board pack.');
  }
}
