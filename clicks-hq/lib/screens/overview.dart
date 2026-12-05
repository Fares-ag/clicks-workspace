import 'package:flutter/material.dart';

import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'countries.dart';
import 'country.dart';
import 'search.dart';
import 'shell.dart';

/// Home: the group in dollars, each country below in its own currency with
/// dollars beside it. Same answer as the website's Overview.
class OverviewScreen extends StatefulWidget {
  const OverviewScreen({super.key});
  @override
  State<OverviewScreen> createState() => _OverviewScreenState();
}

class _OverviewScreenState extends State<OverviewScreen> {
  String period = '30';

  String _hello() {
    final h = DateTime.now().hour;
    final part = h < 12 ? 'Good morning' : (h < 17 ? 'Good afternoon' : 'Good evening');
    final first = context.session.user?.firstName.trim() ?? '';
    return first.isEmpty ? part : '$part, $first';
  }

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Overview',
      args: period,
      every: const Duration(minutes: 2),
      keepAs: 'overview',
      load: (api) => api.get('/super/insights/overview', query: periodQuery(period)),
      builder: (context, data, state) {
        final total = data.map['total'].map;
        final countries = data.map['countries'].list.map((c) => c.map).toList();
        final daily = total['daily'].list.map((d) => F.d(d.map['revenue_usd']) ?? 0).toList();
        final ch = total['changes'].map;
        Stat tile(String label, String value, IconData icon, Color color, Object? change) {
          final c = F.change(change);
          final chip = c.startsWith('+') || c.startsWith('-');
          return Stat(label: label, value: value, icon: icon, iconColor: color, chip: chip ? c : null, chipTone: _tone(change), sub: chip ? null : c);
        }

        final name = periods.firstWhere((p) => p.$1 == period, orElse: () => periods[2]).$2;
        return HqPage(
          kicker: _hello(),
          title: 'Overview',
          onRefresh: refreshOf(state),
          actions: [
            IconBox(
              icon: Icons.search_rounded,
              label: 'Search every country',
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SearchScreen())),
            ),
            ValueListenableBuilder<int>(
              valueListenable: Shell.of(context).pressing,
              builder: (_, n, _) => IconBox(
                icon: Icons.notifications_none_rounded,
                label: n > 0 ? 'Alerts, $n need attention' : 'Alerts',
                dot: n > 0,
                onTap: () => Shell.of(context).go(1),
              ),
            ),
          ],
          children: [
            Pills(options: periods, selected: period, onSelect: (p) => setState(() => period = p)),
            Freshness(state),
            HeroTile(
              label: countries.length > 1 ? 'Revenue, all countries' : 'Revenue',
              value: F.d(total['revenue_usd']),
              format: F.usd,
              side: F.change(ch['revenue_usd']),
              sub: total['revenue_usd_complete'] == false ? 'A country with no dollar rate is left out' : 'Completed jobs in ${periodWords(period)}',
              child: daily.length > 1 ? Bars(values: daily, height: 46) : null,
            ),
            const _Attention(),
            if (countries.isNotEmpty) Bleed(_Countries(countries: countries, period: period)),
            SectionLabel(period == 'today' ? 'Today' : 'Last $name'),
            TileGrid(
              children: [
                tile('Jobs', F.num(total['jobs']), Icons.work_outline_rounded, Hq.info, ch['jobs']),
                tile('Completed', F.num(total['completed']), Icons.task_alt_rounded, Hq.good, ch['completed']),
                Stat(
                  label: 'Cancelled',
                  value: F.percent(total['cancel_rate']),
                  icon: Icons.block_rounded,
                  iconColor: Hq.red,
                  sub: countLabel(asInt(total['cancelled']), 'job'),
                ),
                Stat(
                  label: 'New customers',
                  value: F.num(total['new_customers']),
                  icon: Icons.person_add_alt_rounded,
                  sub: '${F.num(total['customers'])} in all',
                ),
              ],
            ),
          ],
        );
      },
    );
  }

  static Tone _tone(Object? change) {
    final n = F.d(change);
    if (n == null || n.abs() < 0.5) return Tone.plain;
    return n > 0 ? Tone.good : Tone.bad;
  }
}

class _Attention extends StatelessWidget {
  const _Attention();

  @override
  Widget build(BuildContext context) {
    return Live(
      every: const Duration(minutes: 1),
      load: (api) => api.get('/super/insights/alerts'),
      skeleton: const SizedBox.shrink(),
      builder: (context, data, _) {
        final c = data.map['counts'].map;
        final urgent = asInt(c['urgent']);
        final warning = asInt(c['warning']);
        final note = asInt(c['note']);
        final alerts = data.map['alerts'].list.map((a) => a.map).toList();
        final places = alerts.where((a) => a['severity'] != 'note').map((a) => a['country_name']).toSet();
        final calm = urgent + warning == 0;
        return Box(
          onTap: () => Shell.of(context).go(1),
          padding: const EdgeInsets.fromLTRB(12, 12, 10, 12),
          child: Row(
            children: [
              if (calm)
                const IconDot(Icons.check_rounded, color: Hq.good, size: 46)
              else
                Container(
                  width: 46,
                  height: 46,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: urgent > 0 ? Hq.bad : Hq.warn,
                    shape: BoxShape.circle,
                    boxShadow: [BoxShadow(color: (urgent > 0 ? Hq.bad : Hq.warn).withValues(alpha: 0.3), blurRadius: 14, offset: const Offset(0, 6))],
                  ),
                  child: Text(
                    '${urgent + warning}',
                    style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 20),
                  ),
                ),
              const SizedBox(width: 14),
              Expanded(
                child: calm
                    ? Text(
                        note > 0 ? 'Nothing pressing. $note for information.' : 'Nothing needs you right now.',
                        style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600),
                      )
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Needs attention', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600, height: 1.35)),
                          Text(
                            [if (urgent > 0) '$urgent urgent', if (warning > 0) '$warning to look at'].join(' · ') +
                                (places.isEmpty ? '' : (places.length == 1 ? ', in ${places.first}' : ', in ${places.length} countries')),
                            style: const TextStyle(fontSize: 13.5, color: Hq.dim, height: 1.4),
                          ),
                        ],
                      ),
              ),
              const Icon(Icons.chevron_right_rounded, color: Hq.faint),
            ],
          ),
        );
      },
    );
  }
}

/// The countries as cards side by side, swiped one at a time; the next card
/// peeks in at the edge.
class _Countries extends StatefulWidget {
  const _Countries({required this.countries, required this.period});
  final List<Json> countries;
  final String period;
  @override
  State<_Countries> createState() => _CountriesState();
}

class _CountriesState extends State<_Countries> {
  final _scroll = ScrollController();
  double _extent = 1;
  int _page = 0;

  @override
  void initState() {
    super.initState();
    _scroll.addListener(() {
      final p = (_scroll.offset / _extent).round().clamp(0, widget.countries.length - 1);
      if (p != _page) setState(() => _page = p);
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final n = widget.countries.length;
    final width = MediaQuery.sizeOf(context).width;
    final card = n == 1 ? width - 40 : (width * 0.82).clamp(270.0, 380.0);
    _extent = card + 12;
    final height = 104 + MediaQuery.textScalerOf(context).scale(66);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: SectionLabel(
            'Countries',
            trailing: n > 1 ? _Dots(count: n, at: _page) : null,
          ),
        ),
        SizedBox(
          height: height + 34,
          child: ListView.separated(
            controller: _scroll,
            scrollDirection: Axis.horizontal,
            physics: SnapPhysics(extent: _extent),
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 22),
            itemCount: n,
            separatorBuilder: (_, _) => const SizedBox(width: 12),
            itemBuilder: (_, i) => SizedBox(
              width: card,
              child: _CountryCard(c: widget.countries[i], index: i, period: widget.period),
            ),
          ),
        ),
      ],
    );
  }
}

class _Dots extends StatelessWidget {
  const _Dots({required this.count, required this.at});
  final int count, at;
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      for (var i = 0; i < count; i++)
        AnimatedContainer(
          duration: const Duration(milliseconds: 220),
          margin: const EdgeInsets.only(left: 5),
          width: i == at ? 18 : 6,
          height: 6,
          decoration: BoxDecoration(color: i == at ? Hq.red : const Color(0xFFD5D8DD), borderRadius: BorderRadius.circular(3)),
        ),
    ],
  );
}

class _CountryCard extends StatelessWidget {
  const _CountryCard({required this.c, required this.index, required this.period});
  final Json c;
  final int index;
  final String period;

  @override
  Widget build(BuildContext context) {
    final code = c['code']?.toString();
    final open = c['active'] == true;
    final name = c['name']?.toString() ?? code ?? '';
    final rev = c['revenue'].map;
    return Container(
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(24), boxShadow: Hq.softShadow),
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          borderRadius: BorderRadius.circular(24),
          onTap: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => open ? CountryScreen(code: code ?? '', name: name) : const CountriesScreen(),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flag(code, size: 36, ring: open ? Hq.good : const Color(0xFFD5D8DD)),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600),
                      ),
                    ),
                    open ? const Badge2('Open', tone: Tone.good) : const Badge2('Not open yet'),
                  ],
                ),
                const Spacer(),
                const Divider(height: 1, color: Hq.lineSoft),
                const SizedBox(height: 10),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(flex: 28, child: open ? _Fig('Revenue', F.amt(rev), F.amtUsd(rev)) : const _Fig('Revenue', '—', '')),
                    Expanded(
                      flex: 18,
                      child: open ? _Fig('Jobs', F.num(c['jobs']), F.change(c['changes'].map['jobs'])) : const _Fig('Jobs', '—', ''),
                    ),
                    Expanded(
                      flex: 24,
                      child: open
                          ? _Fig('To arrive', F.minutes(c['minutes_to_arrive']), 'assign ${F.minutes(c['minutes_to_assign'])}')
                          : const _Fig('To arrive', '—', ''),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Fig extends StatelessWidget {
  const _Fig(this.label, this.value, this.sub);
  final String label, value, sub;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(right: 8),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, maxLines: 1, style: const TextStyle(fontSize: 12.5, color: Hq.dim, height: 1.35)),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(
            value,
            maxLines: 1,
            style: TextStyle(fontSize: 16.5, fontWeight: FontWeight.w600, height: 1.45, color: value == '—' ? const Color(0xFFB3B8C1) : Hq.ink),
          ),
        ),
        Text(
          sub,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 12.5,
            height: 1.35,
            color: sub.startsWith('+') ? Hq.good : Hq.dim,
            fontWeight: sub.startsWith('+') ? FontWeight.w600 : FontWeight.w400,
          ),
        ),
      ],
    ),
  );
}
