import 'package:flutter/material.dart';

import '../core/config.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'summary.dart';
import 'tasks.dart';

const _levels = {
  'urgent': ('Urgent', Hq.bad, Icons.emergency_rounded),
  'warning': ('Look at this', Hq.warn, Icons.warning_rounded),
  'note': ('For information', Hq.info, Icons.info_rounded),
};

/// Every country's alerts, the same list as the website's Alerts page.
class AlertsScreen extends StatefulWidget {
  const AlertsScreen({super.key});
  @override
  State<AlertsScreen> createState() => _AlertsScreenState();
}

class _AlertsScreenState extends State<AlertsScreen> {
  String level = 'all';
  String country = 'all';

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Alerts',
      every: const Duration(minutes: 1),
      keepAs: 'alerts',
      load: (api) => api.get('/super/insights/alerts'),
      builder: (context, data, state) {
        final all = data.map['alerts'].list.map((a) => a.map).toList();
        final c = data.map['counts'].map;
        final countries = <String, String>{for (final a in all) a['country'].str(): a['country_name'].str()};
        final shown = all.where((a) => (level == 'all' || a['severity'] == level) && (country == 'all' || a['country'] == country)).toList();
        final children = <Widget>[
          Pills(
            options: [
              ('all', 'All ${asInt(c['total'])}'),
              ('urgent', 'Urgent ${asInt(c['urgent'])}'),
              ('warning', 'Look ${asInt(c['warning'])}'),
              ('note', 'Info ${asInt(c['note'])}'),
            ],
            selected: level,
            onSelect: (v) => setState(() => level = v),
          ),
          if (countries.length > 1)
            Pills(
              options: [('all', 'Every country'), for (final e in countries.entries) (e.key, e.value)],
              selected: country,
              onSelect: (v) => setState(() => country = v),
              lead: (v) => v == 'all' ? null : Flag(v, size: 22),
            ),
          Freshness(state),
        ];
        if (shown.isEmpty) {
          children.add(const Empty('Nothing here. Every country is running within its targets.'));
        }
        for (final sev in ['urgent', 'warning', 'note']) {
          final group = shown.where((a) => a['severity'] == sev).toList();
          if (group.isEmpty) continue;
          children.add(SectionLabel(_levels[sev]!.$1, color: _levels[sev]!.$2));
          for (final a in group) {
            children.add(AlertCard(alert: a));
          }
        }
        children.add(
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Box(
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SummaryScreen())),
              padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
              child: const Row(
                children: [
                  IconDot(Icons.wb_twilight_rounded, color: Hq.warn, size: 46),
                  SizedBox(width: 14),
                  Expanded(
                    child: Text("Yesterday's summary", style: TextStyle(fontWeight: FontWeight.w600, fontSize: 15.5)),
                  ),
                  Icon(Icons.chevron_right_rounded, color: Hq.faint),
                ],
              ),
            ),
          ),
        );
        return HqPage(kicker: 'Checked every minute · ${F.clock(data.map['at'])}', title: 'Alerts', onRefresh: refreshOf(state), children: children);
      },
    );
  }
}

class AlertMark extends StatelessWidget {
  const AlertMark(this.severity, {super.key, this.size = 44});
  final String severity;
  final double size;
  @override
  Widget build(BuildContext context) {
    final l = _levels[severity] ?? _levels['note']!;
    return IconDot(l.$3, color: l.$2, size: size, solid: true);
  }
}

/// One alert on the Alerts tab: its mark with the country's flag, the
/// country, what happened and the detail. Urgent ones stand out in white.
class AlertCard extends StatelessWidget {
  const AlertCard({super.key, required this.alert});
  final Json alert;

  @override
  Widget build(BuildContext context) {
    final sev = alert['severity'].str('note');
    return Box(
      raised: sev == 'urgent',
      padding: const EdgeInsets.fromLTRB(14, 14, 8, 14),
      onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => AlertDetailScreen(alert: alert))),
      child: Row(
        children: [
          SizedBox(
            width: 50,
            height: 50,
            child: Stack(
              clipBehavior: Clip.none,
              children: [
                AlertMark(sev, size: 46),
                Positioned(right: -2, bottom: -2, child: Flag(alert['country']?.toString(), size: 22, border: 2)),
              ],
            ),
          ),
          const SizedBox(width: 13),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  alert['country_name'].str(),
                  style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Hq.dim, height: 1.35),
                ),
                Text(alert['title'].str(), style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600, height: 1.4)),
                if (alert['detail'].str().isNotEmpty)
                  Text(alert['detail'].str(), style: const TextStyle(fontSize: 13.5, color: Hq.dim, height: 1.45)),
              ],
            ),
          ),
          const Icon(Icons.chevron_right_rounded, color: Hq.faint),
        ],
      ),
    );
  }
}

class AlertTile extends StatelessWidget {
  const AlertTile({super.key, required this.alert, this.last = false, this.showCountry = true});
  final Json alert;
  final bool last;
  final bool showCountry;

  @override
  Widget build(BuildContext context) {
    final title = showCountry ? '${alert['country_name']}: ${alert['title']}' : '${alert['title']}';
    return RowTile(
      lead: AlertMark(alert['severity'].str('note')),
      title: title,
      sub: alert['detail'].str(),
      last: last,
      onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => AlertDetailScreen(alert: alert))),
    );
  }
}

class AlertDetailScreen extends StatelessWidget {
  const AlertDetailScreen({super.key, required this.alert});
  final Json alert;

  static const _help = {
    'sos_waiting': 'The country\'s dispatchers see it on their screen too. If it is still waiting a few minutes from now, call the shift lead.',
    'no_technicians': 'Nobody can be sent. Call the country\'s GM to get technicians online, or pause the country.',
    'slow_assign': 'Jobs wait too long for a technician. Check who is on shift and how many are online.',
    'slow_arrive': 'Technicians take too long to reach customers. The heat map shows where the jobs are against where vans wait.',
    'cancellations': 'Many jobs cancelled today. The country admin shows the reasons on each job.',
    'unpaid': 'Finished jobs have not been paid. Money shows who owes what.',
    'cash_not_settled': 'Technicians hold cash with no settlement for two weeks. Money shows who.',
    'no_usd_rate': 'Set the dollar rate on the website (Countries) so this country counts in the group total.',
    'outside_zone': 'Customers asked for help outside every published zone. The zone may need to grow.',
  };

  @override
  Widget build(BuildContext context) {
    final sev = alert['severity'].str('note');
    final l = _levels[sev] ?? _levels['note']!;
    final kind = alert['kind'].str();
    final open = alert['open']?.toString();
    return HqPage(
      title: alert['title'].str(),
      kicker: alert['country_name'].str(),
      children: [
        Row(
          children: [
            Badge2(l.$1, tone: sev == 'urgent' ? Tone.bad : (sev == 'warning' ? Tone.warn : Tone.info), solid: sev == 'urgent'),
            const SizedBox(width: 8),
            CountryDot(alert['country']?.toString()),
            const SizedBox(width: 6),
            Text(
              alert['country_name'].str(),
              style: const TextStyle(color: Hq.dim, fontWeight: FontWeight.w600),
            ),
          ],
        ),
        Box(
          raised: sev == 'urgent',
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AlertMark(sev, size: 46),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(alert['title'].str(), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, height: 1.35)),
                    const SizedBox(height: 6),
                    Text(alert['detail'].str(), style: const TextStyle(fontSize: 14, color: Hq.body, height: 1.45)),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (_help[kind] != null) Note('What usually helps: ${_help[kind]}', tone: Tone.warn, icon: Icons.lightbulb_outline_rounded),
        FilledButton.icon(
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => NewTaskScreen(title: '${alert['country_name']}: ${alert['title']}', country: alert['country']?.toString(), kind: kind),
            ),
          ),
          icon: const Icon(Icons.add_task_rounded, size: 20),
          label: const Text('Make a task of it'),
        ),
        if (open != null && open.isNotEmpty)
          OutlinedButton.icon(
            onPressed: () => openOutside(context, '${Config.countryAdminWebsite}$open'),
            icon: const Icon(Icons.open_in_new_rounded, size: 18),
            label: Text('Open in ${alert['country_name']} admin'),
          ),
      ],
    );
  }
}
