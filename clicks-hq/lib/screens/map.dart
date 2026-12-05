import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/config.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/theme.dart';
import '../widgets/geo.dart';
import '../widgets/ui.dart';

({double lat, double lng})? _center(Object? c) {
  final m = c.map;
  final lat = F.d(m['lat']), lng = F.d(m['lng']);
  return lat == null || lng == null ? null : (lat: lat, lng: lng);
}

/// Live map: technicians as the admin's vans, SOS waiting, open jobs, the
/// published zones. Refreshed every 15 seconds, as on the website.
class MapScreen extends StatefulWidget {
  const MapScreen({super.key, this.country});
  final String? country;
  @override
  State<MapScreen> createState() => _MapScreenState();
}

class _MapScreenState extends State<MapScreen> {
  String? country;
  bool vans = true, sos = true, jobs = true, zones = true;

  /// The technician tapped on the map, shown in the sheet.
  Object? _picked;

  @override
  void initState() {
    super.initState();
    country = widget.country;
  }

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Live map',
      every: const Duration(seconds: 15),
      load: (api) => api.get('/super/insights/map/live'),
      builder: (context, data, state) {
        final all = data.map['countries'].list.map((c) => c.map).toList();
        if (all.isEmpty) return const Scaffold(body: Center(child: Text('No countries yet.')));
        final open = all.where((c) => c['active'] == true).toList();
        final code = country ?? (open.isNotEmpty ? open.first : all.first)['code'].str();
        final c = all.firstWhere((x) => x['code'] == code, orElse: () => all.first);
        final counts = c['counts'].map;
        final spots = <Spot>[
          if (vans)
            for (final t in c['technicians'].list.map((t) => t.map))
              Spot(
                lat: F.d(t['lat'])!,
                lng: F.d(t['lng'])!,
                kind: t['status'] == 'On Job' ? 'van_busy' : 'van',
                faded: t['stale'] == true,
                label: '${t['name']} · ${t['status'] == 'On Job' ? 'on a job' : 'free'}${t['stale'] == true ? ' · not heard from' : ''}',
                onTap: () => _tech(context, t, c),
              ),
          if (jobs)
            for (final j in c['jobs'].list.map((j) => j.map))
              Spot(lat: F.d(j['lat'])!, lng: F.d(j['lng'])!, kind: 'job', label: '${j['service']} · ${_status(j['status'].str())}'),
          if (sos)
            for (final s in c['sos'].list.map((s) => s.map))
              Spot(lat: F.d(s['lat'])!, lng: F.d(s['lng'])!, kind: 'sos', label: 'SOS waiting ${s['waiting_minutes']} min'),
        ];
        final zoneRings = zones ? [for (final z in c['zones'].list) firstRing(z.map['shape'])] : <List<List<double>>>[];
        final stale = c['technicians'].list.where((t) => t.map['stale'] == true).length;
        final online = asInt(counts['online']);
        final onJob = asInt(counts['on_job']);
        final pad = MediaQuery.paddingOf(context);
        final canPop = Navigator.of(context).canPop();
        final noGps = asInt(counts['without_position']);
        final picked = _picked == null ? null : c['technicians'].list.map((t) => t.map).where((t) => t['id'] == _picked).firstOrNull;
        return AnnotatedRegion<SystemUiOverlayStyle>(
          value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
          child: Scaffold(
            body: Stack(
              children: [
                Positioned.fill(
                  child: GeoView(spots: spots, zones: zoneRings, center: countryCentre(code, _center(c['center'])), place: code),
                ),
                Positioned(
                  left: 0,
                  right: 0,
                  top: 0,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _RedBar(
                        top: pad.top,
                        back: canPop,
                        title: 'Live map',
                        sub: '${c['name']} · updated ${F.clock(data.map['at'])}, every 15 s',
                        trailing: _CountrySwitch(
                          all: all,
                          code: code,
                          onPick: (v) => setState(() {
                            country = v;
                            _picked = null;
                          }),
                        ),
                      ),
                      const SizedBox(height: 12),
                      SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        clipBehavior: Clip.none,
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        child: Row(
                          children: [
                            _Layer(Icons.airport_shuttle_rounded, 'Vans', '${online + onJob}', vans, Hq.good, () => setState(() => vans = !vans)),
                            _Layer(Icons.sos_rounded, 'SOS', '${asInt(counts['sos_waiting'])}', sos, Hq.bad, () => setState(() => sos = !sos)),
                            _Layer(
                              Icons.build_circle_rounded,
                              'Jobs',
                              '${asInt(counts['jobs_under_way'])}',
                              jobs,
                              Hq.warn,
                              () => setState(() => jobs = !jobs),
                            ),
                            _Layer(Icons.pentagon_rounded, 'Zones', null, zones, Hq.red, () => setState(() => zones = !zones)),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 0,
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      if (state.error != null)
                        const Padding(
                          padding: EdgeInsets.fromLTRB(12, 0, 12, 10),
                          child: Note('Could not refresh the map. Trying again.', tone: Tone.warn, icon: Icons.cloud_off_rounded),
                        ),
                      Padding(
                        padding: const EdgeInsets.only(right: 10, bottom: 14),
                        child: _Layer(
                          Icons.local_fire_department_rounded,
                          'Heat map',
                          null,
                          true,
                          Hq.warn,
                          () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => HeatMapScreen(country: code))),
                          big: true,
                        ),
                      ),
                      Container(
                        width: double.infinity,
                        padding: EdgeInsets.fromLTRB(20, 10, 20, pad.bottom + 16),
                        decoration: const BoxDecoration(
                          color: Colors.white,
                          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
                          boxShadow: [BoxShadow(color: Color(0x29101828), blurRadius: 26, offset: Offset(0, -8))],
                        ),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Container(
                              width: 40,
                              height: 4,
                              decoration: BoxDecoration(color: const Color(0xFFDADDE2), borderRadius: BorderRadius.circular(2)),
                            ),
                            const SizedBox(height: 14),
                            Row(
                              children: [
                                Expanded(child: _Count('$online', 'free', Hq.good)),
                                const _Rule(),
                                Expanded(child: _Count('$onJob', 'on a job', Hq.info)),
                                const _Rule(),
                                Expanded(child: _Count('$stale', 'silent 5 min+', Hq.ink)),
                                if (noGps > 0) ...[const _Rule(), Expanded(child: _Count('$noGps', 'no GPS', Hq.ink))],
                              ],
                            ),
                            AnimatedSize(
                              duration: const Duration(milliseconds: 220),
                              curve: Curves.easeOutCubic,
                              alignment: Alignment.topCenter,
                              child: picked == null
                                  ? const SizedBox(width: double.infinity)
                                  : TechSheet(tech: picked, country: c, onClose: () => setState(() => _picked = null)),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  static String _status(String s) => switch (s) {
    'en_route' => 'on the way',
    'in_progress' => 'working',
    'on_hold' => 'on hold',
    _ => s.replaceAll('_', ' '),
  };

  void _tech(BuildContext context, Json t, Json country) => setState(() => _picked = t['id']);
}

/// The red bar over a map: back, title, one line under it, and [trailing].
class _RedBar extends StatelessWidget {
  const _RedBar({required this.top, required this.back, required this.title, required this.sub, this.trailing});
  final double top;
  final bool back;
  final String title, sub;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => OnRed(
    child: Container(
      padding: EdgeInsets.fromLTRB(back ? 14 : 20, top + 8, 16, 16),
      decoration: const BoxDecoration(
        gradient: Hq.headerGradient,
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(26)),
        boxShadow: [BoxShadow(color: Color(0x40460A0A), blurRadius: 22, offset: Offset(0, 8))],
      ),
      child: Row(
        children: [
          if (back) ...[IconBox(icon: Icons.arrow_back_rounded, label: 'Back', onTap: () => Navigator.of(context).pop()), const SizedBox(width: 12)],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w600, color: Colors.white, height: 1.3),
                ),
                Text(
                  sub,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 13, color: Colors.white.withValues(alpha: 0.82), height: 1.4),
                ),
              ],
            ),
          ),
          if (trailing != null) ...[const SizedBox(width: 10), trailing!],
        ],
      ),
    ),
  );
}

/// The white country switch: the flag and the code, a menu of countries.
class _CountrySwitch extends StatelessWidget {
  const _CountrySwitch({required this.all, required this.code, required this.onPick});
  final List<Json> all;
  final String code;
  final ValueChanged<String> onPick;

  @override
  Widget build(BuildContext context) {
    final many = all.length > 1;
    final pill = Container(
      height: 40,
      padding: EdgeInsets.fromLTRB(5, 0, many ? 6 : 12, 0),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        boxShadow: const [BoxShadow(color: Color(0x2E000000), blurRadius: 12, offset: Offset(0, 4))],
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flag(code, size: 30),
          const SizedBox(width: 8),
          Text(
            code,
            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: Hq.ink),
          ),
          if (many) const Icon(Icons.expand_more_rounded, size: 22, color: Hq.dim),
        ],
      ),
    );
    if (!many) return pill;
    return PopupMenuButton<String>(
      tooltip: 'Choose a country',
      onSelected: onPick,
      offset: const Offset(0, 48),
      itemBuilder: (_) => [
        for (final c in all)
          PopupMenuItem(
            value: c['code'].str(),
            child: Row(children: [Flag(c['code']?.toString(), size: 26), const SizedBox(width: 12), Text(c['name'].str())]),
          ),
      ],
      child: pill,
    );
  }
}

/// A white card floating over a map.
class _Float extends StatelessWidget {
  const _Float({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(12),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(24),
      boxShadow: const [BoxShadow(color: Color(0x29101828), blurRadius: 22, offset: Offset(0, 8))],
    ),
    child: child,
  );
}

/// A layer switch over the map: a coloured icon, the name and its count.
class _Layer extends StatelessWidget {
  const _Layer(this.icon, this.label, this.count, this.on, this.color, this.onTap, {this.big = false});
  final IconData icon;
  final String label;
  final String? count;
  final bool on;
  final Color color;
  final VoidCallback onTap;
  final bool big;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(right: 6),
    child: Semantics(
      button: true,
      selected: on,
      label: count == null ? label : '$label $count',
      excludeSemantics: true,
      child: GestureDetector(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 180),
          height: big ? 44 : 40,
          padding: EdgeInsets.fromLTRB(big ? 12 : 9, 0, big ? 16 : 12, 0),
          decoration: BoxDecoration(
            color: on ? Colors.white : const Color(0xFFF3F4F6),
            borderRadius: BorderRadius.circular(22),
            boxShadow: const [
              BoxShadow(color: Color(0x1A101828), blurRadius: 2, offset: Offset(0, 1)),
              BoxShadow(color: Color(0x24101828), blurRadius: 14, offset: Offset(0, 4)),
            ],
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 20, color: on ? color : Hq.faint),
              const SizedBox(width: 6),
              Text(
                label,
                style: TextStyle(fontSize: 13.5, fontWeight: big ? FontWeight.w600 : FontWeight.w500, color: on ? Hq.ink : Hq.dim),
              ),
              if (count != null) ...[
                const SizedBox(width: 4),
                Text(
                  count!,
                  style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w600, color: on ? Hq.ink : Hq.dim),
                ),
              ],
            ],
          ),
        ),
      ),
    ),
  );
}

class _Rule extends StatelessWidget {
  const _Rule();
  @override
  Widget build(BuildContext context) => Container(width: 1, height: 38, color: Hq.lineSoft);
}

class _Count extends StatelessWidget {
  const _Count(this.n, this.label, this.color);
  final String n, label;
  final Color color;
  @override
  Widget build(BuildContext context) => Column(
    mainAxisSize: MainAxisSize.min,
    children: [
      Text(
        n,
        style: TextStyle(fontSize: 24, fontWeight: FontWeight.w600, height: 1.25, color: color),
      ),
      Text(
        label,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: const TextStyle(fontSize: 12.5, color: Hq.dim, height: 1.35),
      ),
    ],
  );
}

/// A technician tapped on the map, in the map's sheet: status, the cash they
/// hold, and their country's admin.
class TechSheet extends StatelessWidget {
  const TechSheet({super.key, required this.tech, required this.country, this.onClose});
  final Json tech;
  final Json country;
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) {
    final busy = tech['status'] == 'On Job';
    final stale = tech['stale'] == true;
    final code = country['code'].str();
    final phone = tech['phone']?.toString() ?? '';
    final tone = stale ? Hq.dim : (busy ? Hq.info : Hq.good);
    return Padding(
      padding: const EdgeInsets.only(top: 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          const Divider(height: 1, color: Hq.lineSoft),
          const SizedBox(height: 16),
          Row(
            children: [
              Avatar(tech['name'].str(), tone: busy ? Tone.info : Tone.good, size: 48),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(tech['name'].str(), style: const TextStyle(fontSize: 16.5, fontWeight: FontWeight.w600, height: 1.35)),
                    Row(
                      children: [
                        Container(
                          width: 8,
                          height: 8,
                          decoration: BoxDecoration(
                            color: tone,
                            shape: BoxShape.circle,
                            boxShadow: [BoxShadow(color: tone.withValues(alpha: 0.18), spreadRadius: 3)],
                          ),
                        ),
                        const SizedBox(width: 8),
                        Flexible(
                          child: Text(
                            '${busy ? 'on a job' : 'free'} · ${stale ? 'not heard from for over 5 min' : 'live now'}',
                            style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w500, color: tone, height: 1.4),
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              if (onClose != null) IconBox(icon: Icons.close_rounded, label: 'Close', size: 38, onTap: onClose),
            ],
          ),
          const SizedBox(height: 12),
          Live(
            args: tech['id'],
            load: (api) => api.get('/super/insights/cash-chase', query: {'countries': code, 'limit': 200}),
            skeleton: const SizedBox(height: 60),
            builder: (context, data, _) {
              final row = data.map['countries'].list.map((c) => c.map).where((c) => c['code'] == code).firstOrNull;
              final mine = row?['technicians'].list.map((t) => t.map).where((t) => t['id'] == tech['id']).firstOrNull;
              if (mine == null) return const Note('Holds no cash right now.', tone: Tone.good, icon: Icons.check_circle_outline_rounded);
              final days = mine['days_since'];
              return Note(
                'Holds ${F.amt(mine['cash'])} in cash · ${days == null ? 'never settled' : 'settled $days d ago'}',
                tone: mine['overdue'] == true ? Tone.warn : Tone.plain,
                icon: Icons.payments_outlined,
              );
            },
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              if (phone.isNotEmpty) ...[
                FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: Hq.goodTint,
                    foregroundColor: Hq.good,
                    minimumSize: const Size(0, 50),
                    padding: const EdgeInsets.symmetric(horizontal: 22),
                  ),
                  onPressed: () => openOutside(context, 'tel:$phone'),
                  icon: const Icon(Icons.call_rounded, size: 20),
                  label: const Text('Call'),
                ),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: FilledButton.icon(
                  style: FilledButton.styleFrom(minimumSize: const Size(0, 50)),
                  onPressed: () => openOutside(context, '${Config.countryAdminWebsite}/live-map'),
                  icon: const Icon(Icons.open_in_new_rounded, size: 19),
                  label: Text('Open in ${country['name']} admin'),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Where jobs came from, with the website's layers, and "Play the days".
class HeatMapScreen extends StatefulWidget {
  const HeatMapScreen({super.key, required this.country});
  final String country;
  @override
  State<HeatMapScreen> createState() => _HeatMapScreenState();
}

class _HeatMapScreenState extends State<HeatMapScreen> {
  String period = '30';
  String layer = 'demand';
  String? day; // while playing: one day
  Timer? _play;

  List<String> _days() {
    final q = periodQuery(period);
    final from = DateTime.parse(q['from']!), to = DateTime.parse(q['to']!);
    return [for (var d = from; !d.isAfter(to); d = d.add(const Duration(days: 1))) d.toIso8601String().substring(0, 10)];
  }

  void _toggle() {
    if (_play != null) {
      _play!.cancel();
      setState(() {
        _play = null;
        day = null;
      });
      return;
    }
    final days = _days();
    var i = 0;
    setState(() => day = days.first);
    _play = Timer.periodic(const Duration(milliseconds: 1400), (t) {
      i++;
      if (i >= days.length) {
        t.cancel();
        setState(() {
          _play = null;
          day = null;
        });
      } else {
        setState(() => day = days[i]);
      }
    });
  }

  @override
  void dispose() {
    _play?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = day == null ? periodQuery(period) : {'from': day!, 'to': day!};
    return Live(
      title: 'Heat map',
      args: '$period|$layer|$day',
      load: (api) => api.get('/super/insights/map/heat', query: {...q, 'countries': widget.country, 'layer': layer}),
      builder: (context, data, state) {
        final c = data.map['countries'].list.map((c) => c.map).where((c) => c['code'] == widget.country).firstOrNull ?? const <String, Object?>{};
        final speed = layer == 'response' || layer == 'arrival';
        final spots = [
          for (final p in c['points'].list.map((p) => p.map))
            Spot(lat: F.d(p['lat'])!, lng: F.d(p['lng'])!, kind: 'heat', weight: F.d(p['weight']) ?? 1),
        ];
        final zoneRings = [for (final z in c['zones'].list) firstRing(z.map['shape'])];
        final busiest = (speed ? c['slowest'] : c['busiest']).list.map((p) => p.map).toList();
        return AnnotatedRegion<SystemUiOverlayStyle>(
          value: SystemUiOverlayStyle.light.copyWith(statusBarColor: Colors.transparent),
          child: Scaffold(
            body: Stack(
              children: [
                Positioned.fill(
                  child: GeoView(
                    spots: spots,
                    zones: zoneRings,
                    center: countryCentre(widget.country, _center(c['center'])),
                    heat: true,
                    place: widget.country,
                  ),
                ),
                Positioned(
                  left: 0,
                  right: 0,
                  top: 0,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _RedBar(
                        top: MediaQuery.paddingOf(context).top,
                        back: Navigator.of(context).canPop(),
                        title: 'Heat map',
                        sub: '${c['name'] ?? widget.country} · ${F.num(c['jobs'])} jobs on the map',
                        trailing: Flag(widget.country, size: 34, border: 2),
                      ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(12, 12, 12, 0),
                        child: _Float(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Pills(
                                options: periods.where((p) => p.$1 != 'today').toList(),
                                selected: period,
                                onSelect: (p) => setState(() => period = p),
                              ),
                              const SizedBox(height: 10),
                              Pills(
                                options: const [
                                  ('demand', 'Where jobs are'),
                                  ('response', 'Slow to assign'),
                                  ('arrival', 'Slow to arrive'),
                                  ('lost', 'Cancelled'),
                                ],
                                selected: layer,
                                onSelect: (v) => setState(() => layer = v),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Positioned(
                  left: 12,
                  right: 12,
                  bottom: MediaQuery.paddingOf(context).bottom + 12,
                  child: _Float(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Material(
                              color: Hq.red,
                              shape: const CircleBorder(),
                              child: IconButton(
                                tooltip: _play == null ? 'Play the days' : 'Stop',
                                onPressed: _toggle,
                                icon: Icon(_play == null ? Icons.play_arrow_rounded : Icons.stop_rounded, color: Colors.white),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _play == null ? 'Play the days' : F.day(day),
                                    style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 15.5),
                                  ),
                                  Text(
                                    _play == null
                                        ? (busiest.isEmpty
                                              ? 'One day at a time'
                                              : '${speed ? 'Slowest' : 'Busiest'} spot: ${busiest.first['jobs']} jobs${speed ? ', ${F.minutes(busiest.first['minutes'])}' : ''}')
                                        : '${F.num(c['jobs'])} jobs that day',
                                    style: const TextStyle(fontSize: 13, color: Hq.dim),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            Text(speed ? 'Quick' : 'Few', style: const TextStyle(fontSize: 12, color: Hq.dim)),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Container(
                                height: 8,
                                decoration: BoxDecoration(
                                  borderRadius: BorderRadius.circular(4),
                                  gradient: const LinearGradient(colors: [Color(0x55EDA100), Color(0xFFEDA100), Color(0xFFDC6803), Hq.red]),
                                ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Text(speed ? 'Slow' : 'Many', style: const TextStyle(fontSize: 12, color: Hq.dim)),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

/// For the More menu.
void openMap(BuildContext context, {String? country}) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => MapScreen(country: country)));
