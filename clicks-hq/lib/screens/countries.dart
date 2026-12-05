import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/geo.dart';
import '../widgets/ui.dart';
import 'country.dart';

/// Every country: open or not, today side by side, and what each one still
/// needs before (or since) it opened.
class CountriesScreen extends StatelessWidget {
  const CountriesScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Countries',
      every: const Duration(minutes: 1),
      keepAs: 'countries',
      load: (api) async {
        final r = await Future.wait([api.get('/super/insights/launch'), api.get('/super/comparison')]);
        return {'launch': r[0], 'today': r[1]};
      },
      builder: (context, data, state) {
        final launch = data.map['launch'].map['countries'].list.map((c) => c.map).toList();
        final today = {for (final c in data.map['today'].map['countries'].list.map((c) => c.map)) c['code']: c};
        return HqPage(
          title: 'Countries',
          kicker: '${launch.where((c) => c['active'] == true).length} open of ${launch.length}',
          onRefresh: refreshOf(state),
          children: [
            Freshness(state),
            for (var i = 0; i < launch.length; i++) _CountryRow(c: launch[i], today: today[launch[i]['code']] ?? const <String, Object?>{}, index: i),
            const Note('Opening, pausing and new countries are set on the head office website.'),
            OutlinedButton.icon(
              onPressed: () => openOutside(context, '${Config.headOfficeWebsite}/countries'),
              icon: const Icon(Icons.open_in_new_rounded, size: 18),
              label: const Text('Countries on the website'),
            ),
          ],
        );
      },
    );
  }
}

class _CountryRow extends StatelessWidget {
  const _CountryRow({required this.c, required this.today, required this.index});
  final Json c;
  final Json today;
  final int index;

  @override
  Widget build(BuildContext context) {
    final code = c['code'].str();
    final status = today['status'].str(c['active'] == true ? 'live' : 'launching');
    final done = asInt(c['done']), total = asInt(c['total']);
    final (word, tone) = switch (status) {
      'live' => ('Open', Tone.good),
      'paused' => ('Paused', Tone.warn),
      _ => ('Getting ready', Tone.info),
    };
    return Box(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => LaunchScreen(code: code, name: c['name'].str()),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              CountryDot(code, index: index, size: 11),
              const SizedBox(width: 10),
              Expanded(
                child: Text(c['name'].str(), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              ),
              Badge2(word, tone: tone),
              const Icon(Icons.chevron_right_rounded, color: Hq.faint),
            ],
          ),
          if (status == 'live' && today.isNotEmpty) ...[
            const SizedBox(height: 10),
            Row(
              children: [
                Expanded(child: _Mini('Jobs today', F.num(today['jobs'].map['value']))),
                Expanded(child: _Mini('Online', '${F.num(today['techs_online'].map['value'])} of ${F.num(today['techs_roster'].map['value'])}')),
                Expanded(child: _Mini('Assign (median)', F.minutes(today['median_minutes_to_assign_sos'].map['value']))),
                Expanded(
                  child: _Mini(
                    'SOS waiting',
                    F.num(today['sos_waiting'].map['value']),
                    color: asInt(today['sos_waiting'].map['value']) > 0 ? Hq.bad : null,
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 10),
          Meter(value: total == 0 ? 0 : done / total, color: done == total ? Hq.good : Hq.red, height: 6),
          const SizedBox(height: 4),
          Text(
            done == total ? 'Every step done' : '$done of $total steps · next: ${c['next'] ?? '–'}',
            style: const TextStyle(fontSize: 12, color: Hq.dim),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
        ],
      ),
    );
  }
}

class _Mini extends StatelessWidget {
  const _Mini(this.label, this.value, {this.color});
  final String label, value;
  final Color? color;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        label,
        style: const TextStyle(fontSize: 11, color: Hq.dim),
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
      Text(
        value,
        style: TextStyle(fontSize: 14.5, fontWeight: FontWeight.w800, color: color ?? Hq.ink),
      ),
    ],
  );
}

/// One country's checklist, with the two head-office jobs the phone can do:
/// zones, and closing jobs left open for weeks.
class LaunchScreen extends StatelessWidget {
  const LaunchScreen({super.key, required this.code, required this.name});
  final String code, name;

  @override
  Widget build(BuildContext context) {
    return Live(
      title: name,
      args: code,
      load: (api) => api.get('/super/insights/launch', query: {'countries': code}),
      builder: (context, data, state) {
        final c = data.map['countries'].list.map((c) => c.map).where((c) => c['code'] == code).firstOrNull ?? const <String, Object?>{};
        final steps = c['steps'].list.map((s) => s.map).toList();
        final open = c['active'] == true;
        return HqPage(
          title: name,
          titleLead: CountryDot(code, size: 13),
          kicker: open ? 'Open to customers' : 'Not open yet',
          onRefresh: refreshOf(state),
          children: [
            if (open)
              FilledButton.icon(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => CountryScreen(code: code, name: name),
                  ),
                ),
                icon: const Icon(Icons.today_rounded, size: 20),
                label: Text('$name today'),
              ),
            SectionLabel('Checklist · ${c['done']} of ${c['total']}'),
            ListBox(
              children: [
                for (var i = 0; i < steps.length; i++)
                  RowTile(
                    lead: Container(
                      width: 30,
                      height: 30,
                      decoration: BoxDecoration(
                        color: steps[i]['done'] == true ? Hq.goodTint : (steps[i]['optional'] == true ? Hq.lineSoft : Hq.warnTint),
                        shape: BoxShape.circle,
                      ),
                      child: Icon(
                        steps[i]['done'] == true ? Icons.check_rounded : Icons.more_horiz_rounded,
                        size: 18,
                        color: steps[i]['done'] == true ? Hq.goodInk : Hq.warnInk,
                      ),
                    ),
                    title: '${steps[i]['label']}${steps[i]['optional'] == true ? ' (optional)' : ''}',
                    sub: steps[i]['detail'].str(),
                    last: i == steps.length - 1,
                    onTap: () {
                      final where = steps[i]['where'].str();
                      if (steps[i]['key'] == 'zone') {
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => ZonesScreen(code: code, name: name),
                          ),
                        );
                      } else if (where.startsWith('ops:')) {
                        openOutside(context, '${Config.countryAdminWebsite}${where.substring(4)}');
                      } else if (where.startsWith('super:')) {
                        openOutside(context, '${Config.headOfficeWebsite}${where.substring(6)}');
                      }
                    },
                  ),
              ],
            ),
            const SectionLabel('Head office tools'),
            ListBox(
              children: [
                RowTile(
                  lead: const Icon(Icons.layers_outlined, color: Hq.red),
                  title: 'Zones',
                  sub: 'Where customers can ask for help',
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => ZonesScreen(code: code, name: name),
                    ),
                  ),
                ),
                RowTile(
                  lead: const Icon(Icons.cleaning_services_outlined, color: Hq.red),
                  title: 'Close forgotten jobs',
                  sub: 'Jobs marked under way that nobody touched for weeks',
                  last: true,
                  onTap: () => Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => StaleJobsScreen(code: code, name: name),
                    ),
                  ),
                ),
              ],
            ),
          ],
        );
      },
    );
  }
}

/// Count, then close (cancel quietly) jobs untouched for N days. Paid ones
/// are never closed here.
class StaleJobsScreen extends StatefulWidget {
  const StaleJobsScreen({super.key, required this.code, required this.name});
  final String code, name;
  @override
  State<StaleJobsScreen> createState() => _StaleJobsScreenState();
}

class _StaleJobsScreenState extends State<StaleJobsScreen> {
  int days = 30;
  bool busy = false;

  Future<void> _close(LiveState state, int expect) async {
    final ok = await confirmTyped(
      context,
      title: 'Close $expect jobs in ${widget.name}?',
      body: 'They are set cancelled by admin with a reason. Nobody is messaged. This cannot be undone from the app.',
      typed: '$expect',
      action: 'Close $expect jobs',
    );
    if (!ok || !mounted) return;
    setState(() => busy = true);
    try {
      final res = await context.api.post('/super/countries/${widget.code}/stale-jobs/close', {'days': days, 'expect': expect});
      if (!mounted) return;
      toast(context, '${F.num(res.map['closed'])} jobs closed.');
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    } finally {
      if (mounted) setState(() => busy = false);
      state.reload();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Close forgotten jobs',
      args: days,
      load: (api) => api.get('/super/countries/${widget.code}/stale-jobs', query: {'days': days}),
      builder: (context, data, state) {
        final d = data.map;
        final n = asInt(d['to_close']);
        return HqPage(
          title: 'Close forgotten jobs',
          kicker: widget.name,
          onRefresh: refreshOf(state),
          children: [
            Pills(
              options: const [(14, '14 days'), (30, '30 days'), (60, '60 days'), (90, '90 days')],
              selected: days,
              onSelect: (v) => setState(() => days = v),
            ),
            HeroTile(
              label: 'Untouched for ${d['days']} days or more',
              text: n == 1 ? '1 job' : '${F.num(n)} jobs',
              sub: asInt(d['paid_left']) > 0 ? '${F.num(d['paid_left'])} paid ones are left for a person to look at' : 'None of them is paid',
            ),
            const Note(
              'Jobs still marked as assigned, on the way, working or on hold, that nobody has changed. Closing sets them cancelled by admin, quietly.',
            ),
            FilledButton(
              style: FilledButton.styleFrom(backgroundColor: Hq.bad),
              onPressed: n == 0 || busy ? null : () => _close(state, n),
              child: Text(busy ? 'Closing…' : (n == 0 ? 'Nothing to close' : 'Close $n jobs')),
            ),
          ],
        );
      },
    );
  }
}

/// The country's zones: drawn on the map, publish or take down. Drawing a
/// new shape stays on the website.
class ZonesScreen extends StatefulWidget {
  const ZonesScreen({super.key, required this.code, required this.name});
  final String code, name;
  @override
  State<ZonesScreen> createState() => _ZonesScreenState();
}

class _ZonesScreenState extends State<ZonesScreen> {
  String? busy;

  Future<void> _act(LiveState state, Json z, bool publish) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(publish ? 'Publish ${z['name']}?' : 'Take ${z['name']} down?'),
        content: Text(
          publish
              ? 'The drawn shape becomes the one in use. Customers inside it can ask for help at once.'
              : 'Customers inside only this zone can no longer ask for help. The drawing and its history stay.',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(
              publish ? 'Publish' : 'Take down',
              style: TextStyle(color: publish ? Hq.red : Hq.bad, fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => busy = z['id'].str());
    try {
      await context.api.post('/super/countries/${widget.code}/zones/${z['id']}/${publish ? 'publish' : 'unpublish'}');
      if (mounted) toast(context, publish ? '${z['name']} is published.' : '${z['name']} is taken down.');
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    } finally {
      if (mounted) setState(() => busy = null);
      state.reload(quiet: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Zones',
      load: (api) => api.get('/super/countries/${widget.code}/zones'),
      builder: (context, data, state) {
        final zones = data.map['zones'].list.map((z) => z.map).toList();
        final rings = [
          for (final z in zones)
            if (z['published'] != null) firstRing(z['published']),
        ];
        final drafts = [
          for (final z in zones)
            if (z['hasUnpublishedChanges'] == true && z['draft'] != null) firstRing(z['draft']),
        ];
        return HqPage(
          title: 'Zones',
          kicker: widget.name,
          onRefresh: refreshOf(state),
          children: [
            if (rings.isNotEmpty || drafts.isNotEmpty)
              ClipRRect(
                borderRadius: BorderRadius.circular(Hq.radius),
                child: SizedBox(
                  height: 260,
                  child: GeoView(spots: const [], zones: [...rings, ...drafts], center: countryCentre(widget.code, null), place: widget.code),
                ),
              ),
            if (zones.isEmpty) const Empty('No zones yet. Draw the first one on the website.', icon: Icons.layers_clear_outlined),
            for (final z in zones)
              Box(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(z['name'].str(), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                        ),
                        if (z['published'] != null) const Badge2('In use', tone: Tone.good) else const Badge2('Not published'),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      [
                        if (z['publishedAt'] != null) 'Published ${F.day(z['publishedAt'])}',
                        if (z['hasUnpublishedChanges'] == true) 'changes not published yet',
                        '${z['versions'].list.length} earlier versions',
                      ].join(' · '),
                      style: const TextStyle(fontSize: 12.5, color: Hq.dim),
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        if (z['draft'] != null && (z['published'] == null || z['hasUnpublishedChanges'] == true))
                          Expanded(
                            child: FilledButton(
                              onPressed: busy != null ? null : () => _act(state, z, true),
                              child: Text(busy == z['id'] ? 'Publishing…' : 'Publish the drawing'),
                            ),
                          ),
                        if (z['published'] != null) ...[
                          if (z['hasUnpublishedChanges'] == true) const SizedBox(width: 10),
                          Expanded(
                            child: OutlinedButton(onPressed: busy != null ? null : () => _act(state, z, false), child: const Text('Take down')),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
            const Note('To draw or change a shape, use the head office website\'s Zones page.'),
          ],
        );
      },
    );
  }
}
