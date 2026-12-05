import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../core/format.dart';
import '../core/live.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';

const _weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const _weekdaysLong = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

String hourWords(int h) => '${h.toString().padLeft(2, '0')}:00';

/// Picks one country of an answer's `countries` list.
class CountryPick extends StatelessWidget {
  const CountryPick({super.key, required this.countries, required this.selected, required this.onSelect});
  final List<Json> countries;
  final String selected;
  final ValueChanged<String> onSelect;
  @override
  Widget build(BuildContext context) {
    if (countries.length < 2) return const SizedBox.shrink();
    return Pills(options: [for (final c in countries) (c['code'].str(), c['name'].str())], selected: selected, onSelect: onSelect);
  }
}

/// The first open country, or the first one.
String firstCode(List<Json> countries) => (countries.where((c) => c['active'] == true).firstOrNull ?? countries.firstOrNull)?['code'].str() ?? '';

/// How jobs flow, when they come, what is asked for, why they are
/// cancelled and how technicians do. Same as the website's Operations page.
class OperationsScreen extends StatefulWidget {
  const OperationsScreen({super.key});
  @override
  State<OperationsScreen> createState() => _OperationsScreenState();
}

class _OperationsScreenState extends State<OperationsScreen> {
  String period = '30';
  String? country;

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Operations',
      args: period,
      keepAs: 'operations',
      load: (api) => api.get('/super/insights/operations', query: periodQuery(period)),
      builder: (context, data, state) {
        final all = data.map['countries'].list.map((c) => c.map).toList();
        final code = country ?? firstCode(all);
        final c = all.firstWhere((x) => x['code'] == code, orElse: () => all.firstOrNull ?? const {});
        final t = c['totals'].map;
        final funnel = c['funnel'].map;
        final busy = c['busy_hours'].map;
        final services = c['services'].list.map((s) => s.map).toList();
        final cancel = c['cancellations'].map;
        final q = c['quality'].map;
        final tech = c['technicians'].map;
        final app = funnel['app_requests'].map;
        return HqPage(
          title: 'Operations',
          kicker: c['name'].str(),
          onRefresh: refreshOf(state),
          children: [
            Pills(options: periods, selected: period, onSelect: (p) => setState(() => period = p)),
            CountryPick(countries: all, selected: code, onSelect: (v) => setState(() => country = v)),
            Freshness(state),
            TileGrid(
              children: [
                Stat(label: 'Jobs made', value: F.num(t['jobs']), sub: '${F.percent(t['completion_rate'])} completed'),
                Stat(label: 'Cancelled', value: F.percent(t['cancel_rate']), sub: '${F.num(t['cancelled'])} jobs'),
                Stat(label: 'Time to assign', value: F.minutes(t['minutes_to_assign']), sub: 'made to assigned'),
                Stat(label: 'Time to arrive', value: F.minutes(t['minutes_to_arrive']), sub: 'on site ${F.minutes(t['minutes_on_site'])}'),
              ],
            ),
            const SectionLabel('From made to paid'),
            Box(
              child: Column(
                children: [
                  for (final s in funnel['stages'].list.map((s) => s.map))
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(s['label'].str(), style: const TextStyle(fontWeight: FontWeight.w600)),
                              ),
                              Text('${F.num(s['value'])} · ${F.percent(s['share'], digits: 0)}', style: const TextStyle(fontWeight: FontWeight.w800)),
                            ],
                          ),
                          const SizedBox(height: 5),
                          Meter(value: (F.d(s['share']) ?? 0) / 100),
                        ],
                      ),
                    ),
                  if (app.isNotEmpty)
                    Text(
                      'From the app: ${F.num(app['sos'].map['count'])} SOS (${F.percent(app['sos'].map['share'], digits: 0)} became jobs), '
                      '${F.num(app['bookings'].map['count'])} bookings (${F.percent(app['bookings'].map['share'], digits: 0)}).',
                      style: const TextStyle(fontSize: 12.5, color: Hq.dim),
                    ),
                ],
              ),
            ),
            if (busy['matrix'] != null) ...[
              const SectionLabel('When jobs come in'),
              Box(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    HourGrid(grid: busy['matrix'].list),
                    if (busy['busiest'] != null) ...[
                      const SizedBox(height: 8),
                      Text(
                        'Busiest: ${_weekdaysLong[asInt(busy['busiest'].map['weekday']) % 7]}s at ${hourWords(asInt(busy['busiest'].map['hour']))}, '
                        '${F.num(busy['busiest'].map['jobs'])} jobs',
                        style: const TextStyle(fontSize: 12.5, color: Hq.dim),
                      ),
                    ],
                  ],
                ),
              ),
            ],
            if (services.isNotEmpty) ...[
              const SectionLabel('What customers ask for'),
              ListBox(
                children: [
                  for (var i = 0; i < services.length && i < 8; i++)
                    RowTile(
                      title: services[i]['service'].str(),
                      sub: '${F.num(services[i]['jobs'])} jobs · ${F.percent(services[i]['share'], digits: 0)} · ${F.amt(services[i]['revenue'])}',
                      trail: SizedBox(width: 70, child: Meter(value: (F.d(services[i]['share']) ?? 0) / 100, height: 6)),
                      last: i == math.min(services.length, 8) - 1,
                    ),
                ],
              ),
            ],
            if (asInt(cancel['total']) > 0) ...[
              SectionLabel('Cancelled · ${F.num(cancel['total'])}'),
              Box(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final b in cancel['by'].list.map((b) => b.map))
                          if (asInt(b['jobs']) > 0) Badge2('${_by(b['key'].str())} ${F.percent(b['share'], digits: 0)}'),
                      ],
                    ),
                    const SizedBox(height: 10),
                    for (final (i, r) in cancel['reasons'].list.map((r) => r.map).indexed)
                      KV(
                        r['reason'].str(),
                        '${F.num(r['jobs'])} · ${F.percent(r['share'], digits: 0)}',
                        last: i == cancel['reasons'].list.length - 1,
                      ),
                  ],
                ),
              ),
            ],
            const SectionLabel('Quality'),
            TileGrid(
              children: [
                Stat(
                  label: 'Rating (of 5)',
                  value: q['rating'] == null ? '–' : F.d(q['rating'])!.toStringAsFixed(2),
                  sub: '${F.num(q['rated'])} rated',
                ),
                Stat(
                  label: 'Low ratings',
                  value: F.num(q['low_ratings']),
                  sub: '1 or 2 stars',
                  tone: asInt(q['low_ratings']) > 0 ? Tone.warn : Tone.plain,
                ),
                Stat(label: 'Complaints', value: F.num(q['complaints']), sub: '${q['complaints_per_100_jobs'] ?? '–'} per 100 jobs'),
                Stat(label: 'Refunds', value: F.num(q['refunds']), sub: '${F.amt(q['refunded'])} · ${F.percent(q['refund_rate'])}'),
              ],
            ),
            const SectionLabel('Technicians'),
            TileGrid(
              children: [
                Stat(label: 'Working', value: '${F.num(tech['active'])} of ${F.num(tech['roster'])}', sub: 'had a job'),
                Stat(
                  label: 'Busy time',
                  value: F.percent(tech['utilisation']),
                  sub: '${F.num(tech['hours_on_jobs'])} h of ${F.num(tech['hours_online'])} h online',
                ),
              ],
            ),
            _People('Most jobs completed', tech['top'].list),
            if (tech['bottom'].list.isNotEmpty) _People('Fewest jobs completed', tech['bottom'].list),
            ListBox(
              children: [
                RowTile(
                  lead: const Icon(Icons.emoji_events_outlined, color: Hq.red),
                  title: 'Technician league',
                  sub: 'Every country in one table',
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => LeagueScreen(period: period))),
                ),
                RowTile(
                  lead: const Icon(Icons.headset_mic_outlined, color: Hq.red),
                  title: 'Dispatchers',
                  sub: 'Who took SOS calls, and how fast',
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => DispatchersScreen(period: period))),
                ),
                RowTile(
                  lead: const Icon(Icons.grid_on_rounded, color: Hq.red),
                  title: 'Shift cover',
                  sub: 'The hours where jobs wait longest',
                  last: true,
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ShiftCoverScreen(period: period))),
                ),
              ],
            ),
          ],
        );
      },
    );
  }

  static String _by(String k) => switch (k) {
    'customer' => 'By customers',
    'technician' => 'By technicians',
    'admin' => 'By staff',
    _ => 'Not recorded',
  };
}

class _People extends StatelessWidget {
  const _People(this.label, this.rows);
  final String label;
  final List<Object?> rows;
  @override
  Widget build(BuildContext context) {
    final list = rows.map((r) => r.map).toList();
    if (list.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionLabel(label),
        const SizedBox(height: 8),
        ListBox(
          children: [
            for (var i = 0; i < list.length; i++)
              RowTile(
                lead: Avatar(list[i]['name'].str('?'), size: 36),
                title: list[i]['name'].str(),
                sub:
                    '${F.num(list[i]['completed'])} completed · ${F.num(list[i]['cancelled'])} cancelled'
                    '${list[i]['rating'] != null ? ' · rated ${F.d(list[i]['rating'])!.toStringAsFixed(1)}' : ''}',
                trail: Text(F.amt(list[i]['revenue']), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                last: i == list.length - 1,
              ),
          ],
        ),
      ],
    );
  }
}

/// A week (rows, Sunday first) by 24 hours, shaded by value.
class HourGrid extends StatelessWidget {
  const HourGrid({super.key, required this.grid, this.color = Hq.red, this.highlightHigh = true});
  final List<Object?> grid;
  final Color color;
  final bool highlightHigh;

  @override
  Widget build(BuildContext context) {
    final rows = [
      for (final r in grid) [for (final v in r.list) F.d(v)],
    ];
    final top = rows.expand((r) => r).whereType<double>().fold<double>(0, math.max);
    return Column(
      children: [
        for (var d = 0; d < rows.length; d++)
          Padding(
            padding: const EdgeInsets.only(bottom: 2),
            child: Row(
              children: [
                SizedBox(
                  width: 30,
                  child: Text(_weekdays[d % 7], style: const TextStyle(fontSize: 10.5, color: Hq.dim)),
                ),
                for (var h = 0; h < rows[d].length; h++)
                  Expanded(
                    child: Container(
                      height: 14,
                      margin: const EdgeInsets.only(right: 1),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(2),
                        color: rows[d][h] == null || top == 0 ? Hq.lineSoft : color.withValues(alpha: 0.08 + 0.92 * (rows[d][h]! / top)),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        Row(
          children: [
            const SizedBox(width: 30),
            for (final h in const [0, 6, 12, 18])
              Expanded(
                child: Text(hourWords(h), style: const TextStyle(fontSize: 9.5, color: Hq.dim)),
              ),
          ],
        ),
      ],
    );
  }
}

/// Every country's technicians in one table.
class LeagueScreen extends StatelessWidget {
  const LeagueScreen({super.key, required this.period});
  final String period;
  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Technician league',
      load: (api) => api.get('/super/insights/league', query: {...periodQuery(period), 'limit': 50}),
      builder: (context, data, state) {
        final rows = data.map['rows'].list.map((r) => r.map).toList();
        return HqPage(
          title: 'Technician league',
          kicker: '${F.num(data.map['technicians'])} technicians · ${periodWords(period)}',
          onRefresh: refreshOf(state),
          children: [
            if (rows.isEmpty) const Empty('No jobs in this period.'),
            if (rows.isNotEmpty)
              ListBox(
                children: [
                  for (var i = 0; i < rows.length; i++)
                    RowTile(
                      lead: Container(
                        width: 32,
                        height: 32,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(color: i < 3 ? Hq.redTint : Hq.lineSoft, borderRadius: BorderRadius.circular(10)),
                        child: Text(
                          '${rows[i]['rank']}',
                          style: TextStyle(fontWeight: FontWeight.w900, color: i < 3 ? Hq.red : Hq.dim),
                        ),
                      ),
                      title: rows[i]['name'].str(),
                      sub:
                          '${rows[i]['country_name']} · ${F.num(rows[i]['completed'])} completed'
                          '${rows[i]['rating'] != null ? ' · rated ${F.d(rows[i]['rating'])!.toStringAsFixed(1)}' : ''}'
                          ' · arrives in ${F.minutes(rows[i]['minutes_to_arrive'])}',
                      trail: Text(F.amt(rows[i]['revenue']), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                      last: i == rows.length - 1,
                    ),
                ],
              ),
          ],
        );
      },
    );
  }
}

/// Who took SOS requests, and how fast.
class DispatchersScreen extends StatelessWidget {
  const DispatchersScreen({super.key, required this.period});
  final String period;
  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Dispatchers',
      load: (api) => api.get('/super/insights/dispatchers', query: periodQuery(period)),
      builder: (context, data, state) {
        final all = data.map['countries'].list.map((c) => c.map).toList();
        return HqPage(
          title: 'Dispatchers',
          kicker: periodWords(period),
          onRefresh: refreshOf(state),
          children: [
            for (final c in all) ...[
              SectionLabel('${c['name']} · ${F.num(c['sos_taken'])} SOS · ${F.minutes(c['minutes_to_take'])} to take'),
              if (c['people'].list.isEmpty)
                const Empty('Nobody took an SOS in this period.')
              else
                ListBox(
                  children: [
                    for (final (i, p) in c['people'].list.map((p) => p.map).indexed)
                      RowTile(
                        lead: Avatar(p['name'].str('?'), size: 36),
                        title: p['name'].str(),
                        sub: '${p['role']} · slowest ${F.minutes(p['slowest_minutes'])}',
                        trail: Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text('${F.num(p['taken'])} taken', style: const TextStyle(fontWeight: FontWeight.w800)),
                            Text(F.minutes(p['minutes_to_take']), style: const TextStyle(fontSize: 12, color: Hq.dim)),
                          ],
                        ),
                        last: i == c['people'].list.length - 1,
                      ),
                  ],
                ),
            ],
          ],
        );
      },
    );
  }
}

/// The hours of the week where jobs wait for a technician, against how many
/// technicians covered them.
class ShiftCoverScreen extends StatefulWidget {
  const ShiftCoverScreen({super.key, required this.period});
  final String period;
  @override
  State<ShiftCoverScreen> createState() => _ShiftCoverScreenState();
}

class _ShiftCoverScreenState extends State<ShiftCoverScreen> {
  String? country;
  String grid = 'minutes';

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Shift cover',
      load: (api) => api.get('/super/insights/shift-cover', query: periodQuery(widget.period)),
      builder: (context, data, state) {
        final all = data.map['countries'].list.map((c) => c.map).toList();
        final code = country ?? firstCode(all);
        final c = all.firstWhere((x) => x['code'] == code, orElse: () => all.firstOrNull ?? const {});
        final slowest = c['slowest'].list.map((s) => s.map).toList();
        return HqPage(
          title: 'Shift cover',
          kicker: '${c['name'] ?? ''} · ${periodWords(widget.period)}',
          onRefresh: refreshOf(state),
          children: [
            CountryPick(countries: all, selected: code, onSelect: (v) => setState(() => country = v)),
            TileGrid(
              children: [
                Stat(label: 'Time to assign', value: F.minutes(c['overall_minutes']), sub: '${F.num(c['timed_jobs'])} jobs timed'),
                Stat(label: 'Time to arrive', value: F.minutes(c['overall_arrive_minutes']), sub: '${F.num(c['arrived_jobs'])} arrivals'),
              ],
            ),
            Pills(
              options: const [('minutes', 'Wait to assign'), ('arrive_minutes', 'Wait to arrive'), ('jobs', 'Jobs'), ('technicians', 'Technicians')],
              selected: grid,
              onSelect: (v) => setState(() => grid = v),
            ),
            Box(
              child: HourGrid(grid: c[grid].list, color: grid == 'technicians' ? Hq.info : Hq.red),
            ),
            if (slowest.isNotEmpty) ...[
              const SectionLabel('Slowest hours to assign'),
              ListBox(
                children: [
                  for (var i = 0; i < slowest.length; i++)
                    RowTile(
                      lead: const Icon(Icons.schedule_rounded, color: Hq.warn),
                      title: '${_weekdaysLong[asInt(slowest[i]['weekday']) % 7]} ${hourWords(asInt(slowest[i]['hour']))}',
                      sub: '${F.num(slowest[i]['jobs'])} jobs · ${F.num(slowest[i]['technicians'])} technicians took them',
                      trail: Text(
                        F.minutes(slowest[i]['minutes']),
                        style: const TextStyle(fontWeight: FontWeight.w800, color: Hq.warnInk),
                      ),
                      last: i == slowest.length - 1,
                    ),
                ],
              ),
            ],
          ],
        );
      },
    );
  }
}
