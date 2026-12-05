import 'package:flutter/material.dart';

import '../core/config.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'alerts.dart';
import 'map.dart';

/// One country today: its own admin dashboard (as its admins see it), today's
/// timings and its alerts.
class CountryScreen extends StatelessWidget {
  const CountryScreen({super.key, required this.code, required this.name});
  final String code;
  final String name;

  @override
  Widget build(BuildContext context) {
    return Live(
      title: name,
      args: code,
      every: const Duration(seconds: 30),
      keepAs: 'country',
      load: (api) async {
        final today = periodQuery('today');
        final r = await Future.wait([
          api.get('/dashboard/summary', country: code),
          api.get('/super/insights/overview', query: {...today, 'countries': code}),
          api.get('/super/insights/alerts', query: {'countries': code}),
        ]);
        return {'dash': r[0], 'today': r[1], 'alerts': r[2]};
      },
      builder: (context, data, state) {
        final dash = data.map['dash'].map;
        final today = data.map['today'].map['countries'].list.map((c) => c.map).where((c) => c['code'] == code).firstOrNull ?? const {};
        final alerts = data.map['alerts'].map['alerts'].list.map((a) => a.map).toList();
        final earn = dash['earnings'].map;
        final jobs = dash['jobs'].map;
        final techs = dash['technicians'].map;
        final sos = dash['sos'].map;
        final currency = (earn['currency'] ?? dash['currency'])?.toString();
        final sosOpen = asInt(sos['open']);
        final online = asInt(techs['online']);
        final onJob = asInt(techs['onJob']);
        final pending = jobs['pendingList'].list.map((j) => j.map).toList();
        final waiting = sos['waitingList'].list.map((j) => j.map).toList();
        final open = today['active'] == true;
        final rating = today['rating'] == null ? '–' : F.d(today['rating'])!.toStringAsFixed(1);
        return HqPage(
          kicker: 'Today · updated ${F.clock(dash['generatedAt'] ?? DateTime.now())}',
          title: name,
          titleLead: Flag(code, size: 30, border: 2),
          titleTrail: open ? const _OpenChip() : null,
          onRefresh: refreshOf(state),
          children: [
            Freshness(state),
            HeroTile(
              label: 'Money taken today',
              value: F.d(earn['today']),
              format: (v) => F.money(v, currency),
              side: F.change(dash['trends'].map['earningsPct']),
              sub: 'Yesterday ${F.money(earn['yesterday'], currency)} · same as the $name admin dashboard',
            ),
            InHeader(
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceAround,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _Quick(
                    Icons.map_rounded,
                    'Live map',
                    () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MapScreen(country: code))),
                  ),
                  _Quick(
                    Icons.local_fire_department_rounded,
                    'Heat map',
                    () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => HeatMapScreen(country: code))),
                  ),
                  _Quick(Icons.open_in_new_rounded, 'Open $name admin', () => openOutside(context, Config.countryAdminWebsite)),
                ],
              ),
            ),
            TileGrid(
              children: [
                Stat(
                  label: 'Jobs made today',
                  value: F.num(today['jobs']),
                  iconBeside: true,
                  icon: Icons.work_outline_rounded,
                  iconColor: Hq.info,
                  sub: '${F.num(jobs['ongoing'])} under way now',
                ),
                Stat(
                  label: 'Completed today',
                  value: F.num(jobs['completedToday']),
                  iconBeside: true,
                  icon: Icons.task_alt_rounded,
                  iconColor: Hq.good,
                  sub: 'yesterday ${F.num(jobs['completedYesterday'])}',
                ),
                Stat(
                  label: 'SOS waiting',
                  value: F.num(sosOpen),
                  iconBeside: true,
                  icon: Icons.sos_rounded,
                  iconColor: Hq.bad,
                  tone: sosOpen > 0 ? Tone.bad : Tone.plain,
                  sub: sosOpen > 0 && waiting.isNotEmpty ? 'oldest since ${F.clock(waiting.first['createdAt'])}' : 'none waiting',
                ),
                Stat(
                  label: 'Technicians online',
                  value: F.num(online + onJob),
                  iconBeside: true,
                  icon: Icons.engineering_rounded,
                  sub: '$online free · $onJob on a job',
                ),
              ],
            ),
            const SectionLabel('Today\'s timings'),
            _Timing('Time to assign', today['minutes_to_assign'], 'job made to technician assigned'),
            _Timing('Time to arrive', today['minutes_to_arrive'], 'assigned to arrived'),
            Row(
              children: [
                _Mini(F.num(today['assigned']), 'assigned'),
                const SizedBox(width: 8),
                _Mini(F.num(today['arrived']), 'arrived'),
                const SizedBox(width: 8),
                _Mini(rating, 'rating'),
              ],
            ),
            if (alerts.isNotEmpty) ...[
              SectionLabel('Alerts in $name'),
              ListBox(
                children: [for (var i = 0; i < alerts.length; i++) AlertTile(alert: alerts[i], last: i == alerts.length - 1, showCountry: false)],
              ),
            ],
            if (pending.isNotEmpty) ...[
              const SectionLabel('Waiting for a technician'),
              ListBox(
                children: [
                  for (var i = 0; i < pending.length; i++)
                    RowTile(
                      title: '${pending[i]['jobType'] ?? pending[i]['issue'] ?? 'Job'}',
                      sub: [
                        if (pending[i]['dateTime'] != null) F.dayTime(pending[i]['dateTime']),
                        if (pending[i]['price'] != null) F.money(pending[i]['price'], currency),
                        if ((pending[i]['businessName'] ?? '').toString().isNotEmpty) pending[i]['businessName'],
                      ].join(' · '),
                      lead: const IconDot(Icons.schedule_rounded, color: Hq.warn, size: 44),
                      last: i == pending.length - 1,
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

class _OpenChip extends StatelessWidget {
  const _OpenChip();
  @override
  Widget build(BuildContext context) => Container(
    height: 26,
    padding: const EdgeInsets.symmetric(horizontal: 10),
    decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(13)),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 7,
          height: 7,
          decoration: const BoxDecoration(color: Color(0xFF5BE3A8), shape: BoxShape.circle),
        ),
        const SizedBox(width: 6),
        const Text(
          'Open',
          style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: Colors.white, height: 1.2),
        ),
      ],
    ),
  );
}

/// A round action under the big figure in the red header.
class _Quick extends StatelessWidget {
  const _Quick(this.icon, this.label, this.onTap);
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Semantics(
    button: true,
    label: label,
    excludeSemantics: true,
    child: InkResponse(
      onTap: onTap,
      radius: 44,
      child: SizedBox(
        width: 100,
        child: Column(
          children: [
            Container(
              width: 52,
              height: 52,
              decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.16), shape: BoxShape.circle),
              child: Icon(icon, color: Colors.white, size: 25),
            ),
            const SizedBox(height: 7),
            Text(
              label,
              textAlign: TextAlign.center,
              maxLines: 2,
              style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w500, height: 1.3, color: Colors.white.withValues(alpha: 0.92)),
            ),
          ],
        ),
      ),
    ),
  );
}

class _Mini extends StatelessWidget {
  const _Mini(this.value, this.label);
  final String value, label;
  @override
  Widget build(BuildContext context) => Expanded(
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(color: Hq.surf, borderRadius: BorderRadius.circular(16)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(value, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600, height: 1.35)),
          Text(label, style: const TextStyle(fontSize: 12.5, color: Hq.dim, height: 1.35)),
        ],
      ),
    ),
  );
}

class _Timing extends StatelessWidget {
  const _Timing(this.label, this.minutes, this.what);
  final String label;
  final Object? minutes;
  final String what;

  @override
  Widget build(BuildContext context) {
    final m = F.d(minutes);
    // The bar fills over an hour. It does not judge: the country's targets
    // are applied by the server, and a slow day shows up under Alerts.
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Expanded(
              child: Text(label, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w600)),
            ),
            Text(
              F.minutes(minutes),
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.w600, letterSpacing: -0.3, color: m == null ? Hq.dim : Hq.ink),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Meter(value: m == null ? 0 : (m / 60)),
        const SizedBox(height: 6),
        Text(what, style: const TextStyle(fontSize: 13, color: Hq.dim)),
      ],
    );
  }
}
