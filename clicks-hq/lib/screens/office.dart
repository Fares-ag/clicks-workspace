import 'dart:async';

import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/geo.dart';
import '../widgets/ui.dart';

// ---------------------------------------------------------------- announcements

/// Messages from head office to the staff of some or all countries.
class AnnouncementsScreen extends StatelessWidget {
  const AnnouncementsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Announcements',
      load: (api) => api.get('/super/announcements'),
      builder: (context, data, state) {
        final list = data.map['announcements'].list.map((a) => a.map).toList();
        final live = list.where((a) => a['active'] == true).toList();
        final ended = list.where((a) => a['active'] != true).toList();
        return HqPage(
          title: 'Announcements',
          kicker: '${live.length} showing to staff now',
          onRefresh: refreshOf(state),
          actions: [
            IconBox(
              icon: Icons.add_rounded,
              label: 'New announcement',
              onTap: () async {
                final sent = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => const NewAnnouncementScreen()));
                if (sent == true) state.reload(quiet: true);
              },
            ),
          ],
          children: [
            if (list.isEmpty) const Empty('Nothing sent yet.', icon: Icons.campaign_outlined),
            for (final a in live) _Announcement(a: a, onEnded: () => state.reload(quiet: true)),
            if (ended.isNotEmpty) const SectionLabel('Ended'),
            for (final a in ended) _Announcement(a: a),
          ],
        );
      },
    );
  }
}

class _Announcement extends StatelessWidget {
  const _Announcement({required this.a, this.onEnded});
  final Json a;
  final VoidCallback? onEnded;

  @override
  Widget build(BuildContext context) {
    final important = a['tone'] == 'important';
    final live = a['active'] == true;
    final countries = a['countries'].list;
    return Opacity(
      opacity: live ? 1 : 0.6,
      child: Box(
        color: live && important ? Hq.warnTint : null,
        border: live && important ? Hq.warnLine : null,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                if (important) ...[const Badge2('Important', tone: Tone.warn, solid: true), const SizedBox(width: 6)],
                Flexible(child: Badge2(countries.isEmpty ? 'Every country' : countries.join(', '))),
                const Spacer(),
                if (live && onEnded != null)
                  TextButton(
                    onPressed: () async {
                      final ok = await showDialog<bool>(
                        context: context,
                        builder: (ctx) => AlertDialog(
                          title: const Text('Take it down?'),
                          content: Text('"${a['title']}" stops showing to staff.'),
                          actions: [
                            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Keep')),
                            TextButton(
                              onPressed: () => Navigator.pop(ctx, true),
                              child: const Text('Take down', style: TextStyle(color: Hq.bad)),
                            ),
                          ],
                        ),
                      );
                      if (ok != true || !context.mounted) return;
                      try {
                        await context.api.delete('/super/announcements/${a['id']}');
                        onEnded!();
                      } on ApiError catch (e) {
                        if (context.mounted) toast(context, e.message);
                      }
                    },
                    child: const Text('Take down'),
                  ),
              ],
            ),
            const SizedBox(height: 6),
            Text(a['title'].str(), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
            if (a['body'].str().isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Text(a['body'].str(), style: const TextStyle(color: Hq.body, height: 1.45)),
              ),
            const SizedBox(height: 8),
            Text(
              'By ${a['by']} · ${F.dayTime(a['at'])}${a['ends_at'] != null ? ' · ${live ? 'until' : 'ended'} ${F.day(a['ends_at'])}' : ''}',
              style: const TextStyle(fontSize: 12, color: Hq.dim),
            ),
          ],
        ),
      ),
    );
  }
}

class NewAnnouncementScreen extends StatefulWidget {
  const NewAnnouncementScreen({super.key});
  @override
  State<NewAnnouncementScreen> createState() => _NewAnnouncementScreenState();
}

class _NewAnnouncementScreenState extends State<NewAnnouncementScreen> {
  final _title = TextEditingController();
  final _body = TextEditingController();
  bool important = false;
  int? days = 7;
  final picked = <String>{};
  bool busy = false;
  String? error;

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  Future<void> _send(List<Json> countries) async {
    final title = _title.text.trim();
    if (title.length < 3) {
      setState(() => error = 'Write a short title (3 letters at least).');
      return;
    }
    final where = picked.isEmpty ? 'every country' : picked.join(', ');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Send to staff?'),
        content: Text('"$title" shows at once to the staff of $where${days == null ? ', until you take it down' : ' for $days days'}.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Send', style: TextStyle(fontWeight: FontWeight.w800)),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await context.api.post('/super/announcements', {
        'title': title,
        'body': _body.text.trim(),
        'tone': important ? 'important' : 'info',
        'countries': picked.toList(),
        if (days != null) 'days': days,
      });
      if (!mounted) return;
      toast(context, 'Sent.');
      Navigator.of(context).pop(true);
    } on ApiError catch (e) {
      setState(() {
        busy = false;
        error = e.message;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'New announcement',
      keepAs: 'countries-list',
      load: (api) => api.get('/super/insights/launch'),
      builder: (context, data, _) {
        final countries = data.map['countries'].list.map((c) => c.map).toList();
        return HqPage(
          title: 'New announcement',
          kicker: 'To country staff',
          children: [
            TextField(
              controller: _title,
              maxLength: 120,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(labelText: 'Title'),
            ),
            TextField(
              controller: _body,
              maxLength: 1000,
              minLines: 3,
              maxLines: 6,
              textCapitalization: TextCapitalization.sentences,
              decoration: const InputDecoration(labelText: 'Message (optional)'),
            ),
            SwitchListTile(
              contentPadding: EdgeInsets.zero,
              value: important,
              onChanged: (v) => setState(() => important = v),
              title: const Text('Important', style: TextStyle(fontWeight: FontWeight.w700)),
              subtitle: const Text('Shown in amber, at the top'),
            ),
            const SectionLabel('Who sees it'),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilterChip(label: const Text('Every country'), selected: picked.isEmpty, onSelected: (_) => setState(picked.clear)),
                for (final c in countries)
                  FilterChip(
                    label: Text(c['name'].str()),
                    selected: picked.contains(c['code']),
                    onSelected: (on) => setState(() => on ? picked.add(c['code'].str()) : picked.remove(c['code'])),
                  ),
              ],
            ),
            const SectionLabel('For how long'),
            Pills<int?>(
              options: const [(1, '1 day'), (7, '7 days'), (30, '30 days'), (null, 'Until taken down')],
              selected: days,
              onSelect: (v) => setState(() => days = v),
            ),
            if (error != null) Note(error!, tone: Tone.bad, icon: Icons.error_outline_rounded),
            FilledButton.icon(
              onPressed: busy ? null : () => _send(countries),
              icon: const Icon(Icons.send_rounded, size: 18),
              label: Text(busy ? 'Sending…' : 'Send'),
            ),
          ],
        );
      },
    );
  }
}

// ---------------------------------------------------------------- activity

/// Actions that move money, remove work, change access or settings, in every
/// country. Same as the website's Activity page.
class ActivityScreen extends StatefulWidget {
  const ActivityScreen({super.key});
  @override
  State<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends State<ActivityScreen> {
  int days = 7;
  String group = 'all';

  static const _groups = {
    'money': ('Money', Icons.payments_outlined),
    'jobs': ('Jobs', Icons.work_outline_rounded),
    'access': ('Access', Icons.key_outlined),
    'settings': ('Settings', Icons.tune_rounded),
  };

  static String _action(String a) => switch (a) {
    'refund.request' => 'Asked for a refund',
    'refund.approve' => 'Approved a refund',
    'refund.reject' => 'Refused a refund',
    'refund.approve_failed' => 'Refund failed',
    'job.inspection_fee.waive' => 'Waived the inspection fee',
    'membership.grant' => 'Gave a package',
    'membership.extend' => 'Extended a package',
    'membership.usage_adjust' => 'Changed a package\'s allowance',
    'membership.refund_request' => 'Asked a package refund',
    'country.cost.add' => 'Added a running cost',
    'country.cost.remove' => 'Removed a running cost',
    'job.delete' => 'Deleted a job',
    'job.cancel' => 'Cancelled a job',
    'admin.new_password.ask' => 'Asked for a new password',
    'admin.new_password.cancel' => 'Took back a new-password request',
    'admin.new_password.ask_set_up_accounts' => 'Asked set-up accounts for new passwords',
    'admin.two_step.reset' => 'Reset two-step sign-in',
    'admin_country_enter' => 'Opened a country as head office',
    'ops_settings.update' => 'Changed operations settings',
    'membership_plan.create' => 'Made a package plan',
    'membership_plan.update' => 'Changed a package plan',
    'country.create' => 'Added a country',
    'country.update' => 'Changed a country',
    'country.open' => 'Opened a country',
    'country.pause' => 'Paused a country',
    'zone.publish' => 'Published a zone',
    'zone.unpublish' => 'Took a zone down',
    'zone.restore' => 'Restored a zone',
    'outbox.replay' => 'Sent stuck messages again',
    _ => a.replaceAll('_', ' ').replaceAll('.', ' · '),
  };

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Activity',
      args: days,
      every: const Duration(minutes: 2),
      load: (api) => api.get('/super/insights/sensitive', query: {'days': days}),
      builder: (context, data, state) {
        final counts = data.map['counts'].map;
        final rows = data.map['rows'].list.map((r) => r.map).where((r) => group == 'all' || r['group'] == group).toList();
        return HqPage(
          title: 'Activity',
          kicker: 'Sensitive actions, every country',
          onRefresh: refreshOf(state),
          children: [
            Pills(
              options: const [(1, 'Today'), (7, '7 days'), (30, '30 days'), (90, '90 days')],
              selected: days,
              onSelect: (v) => setState(() => days = v),
            ),
            Pills(
              options: [('all', 'All ${asInt(counts['all'])}'), for (final g in _groups.entries) (g.key, '${g.value.$1} ${asInt(counts[g.key])}')],
              selected: group,
              onSelect: (v) => setState(() => group = v),
            ),
            if (data.map['truncated'] == true) const Note('A country has more than fit here. The website shows the full log.', tone: Tone.warn),
            if (rows.isEmpty) const Empty('Nothing in this period.'),
            if (rows.isNotEmpty)
              ListBox(
                children: [
                  for (var i = 0; i < rows.length; i++)
                    RowTile(
                      lead: Container(
                        width: 36,
                        height: 36,
                        decoration: BoxDecoration(
                          color: rows[i]['group'] == 'money' ? Hq.warnTint : Hq.lineSoft,
                          borderRadius: BorderRadius.circular(11),
                        ),
                        child: Icon(
                          _groups[rows[i]['group']]?.$2 ?? Icons.history_rounded,
                          size: 19,
                          color: rows[i]['group'] == 'money' ? Hq.warnInk : Hq.body,
                        ),
                      ),
                      title: _action(rows[i]['action'].str()),
                      sub: [
                        '${rows[i]['who']} (${rows[i]['role']}) · ${rows[i]['country_name']} · ${F.dayTime(rows[i]['at'])}',
                        for (final n in rows[i]['note'].list.map((n) => n.map))
                          '${n['key'].str().replaceAll('_', ' ')}: ${n.containsKey('from') ? '${n['from']} to ' : ''}${n['to']}',
                      ].join('\n'),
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

// ---------------------------------------------------------------- health

/// Is everything working: mail, pushes, sign-in codes, card payments, the
/// technician app, and when each country last had a job.
class HealthScreen extends StatelessWidget {
  const HealthScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'System health',
      every: const Duration(minutes: 1),
      load: (api) => api.get('/super/insights/health'),
      builder: (context, data, state) {
        final s = data.map['server'].map;
        final countries = data.map['countries'].list.map((c) => c.map).toList();
        final failed = asInt(s['messages_failed']);
        final slow = asInt(s['messages_waiting_long']);
        final allGood = s['mail_ready'] == true && failed == 0 && slow == 0;
        return HqPage(
          title: 'System health',
          kicker: 'Checked every minute · ${F.clock(data.map['at'])}',
          onRefresh: refreshOf(state),
          children: [
            Note(
              allGood ? 'The server is running normally.' : 'Something needs a look: see below.',
              tone: allGood ? Tone.good : Tone.warn,
              icon: allGood ? Icons.check_circle_outline_rounded : Icons.warning_amber_rounded,
            ),
            Box(
              child: Column(
                children: [
                  KV('Email', s['mail_ready'] == true ? 'Ready' : 'No mail account', valueColor: s['mail_ready'] == true ? Hq.goodInk : Hq.bad),
                  KV('Messages that failed', F.num(failed), valueColor: failed > 0 ? Hq.bad : null),
                  KV('Messages waiting over 10 min', F.num(slow), valueColor: slow > 0 ? Hq.warnInk : null),
                  KV('Running since', F.dayTime(s['started_at'])),
                  KV('Release', s['release'].str('–').length > 7 ? s['release'].str().substring(0, 7) : s['release'].str('–'), last: true),
                ],
              ),
            ),
            for (final c in countries) ...[
              SectionLabel(c['name'].str()),
              Box(
                child: Column(
                  children: [
                    KV(
                      'Last job',
                      c['last_job_at'] == null ? 'none yet' : F.ago(c['last_job_at']),
                      valueColor: c['open'] == true && asInt(c['hours_since_last_job']) >= 6 ? Hq.warnInk : null,
                    ),
                    KV(
                      'Sign-in codes (24 h)',
                      '${F.num(c['sign_in_codes'].map['sends'])} sent · ${F.percent(c['sign_in_codes'].map['asked_again_share'])} asked again',
                      valueColor: (F.d(c['sign_in_codes'].map['asked_again_share']) ?? 0) >= 10 ? Hq.warnInk : null,
                    ),
                    KV(
                      'Card payments (7 days)',
                      c['card_payments'].map['adapter'] == 'cash_only'
                          ? 'Cards off'
                          : '${F.percent(c['card_payments'].map['paid_share'], digits: 0)} paid · ${F.num(c['card_payments'].map['failed'])} failed',
                    ),
                    KV(
                      'Technician app',
                      c['technician_app'].list.map((v) => '${v.map['version']} (${v.map['technicians']})').join(', ').ifEmpty('–'),
                      last: true,
                    ),
                  ],
                ),
              ),
            ],
          ],
        );
      },
    );
  }
}

extension on String {
  String ifEmpty(String other) => isEmpty ? other : this;
}

// ---------------------------------------------------------------- wall remote

/// Points the head office wall screen at a place. The wall follows only an
/// aim sent in the last 30 seconds, so while one is held the phone sends it
/// again every 10 seconds.
class WallRemoteScreen extends StatefulWidget {
  const WallRemoteScreen({super.key});
  @override
  State<WallRemoteScreen> createState() => _WallRemoteScreenState();
}

class _WallRemoteScreenState extends State<WallRemoteScreen> {
  String? country;
  double km = 5;
  ({double lat, double lng, String label})? aim;
  Timer? _keep;
  String? error;
  late final Api _api = context.api;

  Future<void> _send() async {
    final a = aim;
    if (a == null) return;
    try {
      await _api.post('/super/wall/aim', {'country': country, 'lat': a.lat, 'lng': a.lng, 'km': km});
      if (mounted && error != null) setState(() => error = null);
    } on ApiError catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  void _point(String code, double lat, double lng, String label) {
    country = code;
    setState(() => aim = (lat: lat, lng: lng, label: label));
    _send();
    _keep?.cancel();
    _keep = Timer.periodic(const Duration(seconds: 10), (_) => _send());
  }

  Future<void> _letGo() async {
    _keep?.cancel();
    _keep = null;
    setState(() => aim = null);
    try {
      await _api.post('/super/wall/aim', {'off': true});
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    }
  }

  @override
  void dispose() {
    _keep?.cancel();
    if (aim != null) {
      // Leaving the screen lets go of the wall.
      _api.post('/super/wall/aim', {'off': true}).catchError((_) => null);
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Live(
      title: 'Wall remote',
      every: const Duration(seconds: 30),
      load: (api) => api.get('/super/insights/map/live'),
      builder: (context, data, state) {
        final all = data.map['countries'].list.map((c) => c.map).toList();
        final code = country ?? all.firstWhere((c) => c['active'] == true, orElse: () => all.firstOrNull ?? const {})['code'].str();
        final c = all.firstWhere((x) => x['code'] == code, orElse: () => all.firstOrNull ?? const {});
        final center = c['center'].map;
        final places = <(double, double, String, IconData)>[
          if (F.d(center['lat']) != null) (F.d(center['lat'])!, F.d(center['lng'])!, 'All of ${c['name']}', Icons.public_rounded),
          for (final z in c['zones'].list.map((z) => z.map))
            if (firstRing(z['shape']).isNotEmpty)
              (
                firstRing(z['shape']).map((p) => p[1]).reduce((a, b) => a + b) / firstRing(z['shape']).length,
                firstRing(z['shape']).map((p) => p[0]).reduce((a, b) => a + b) / firstRing(z['shape']).length,
                'Zone: ${z['name']}',
                Icons.layers_outlined,
              ),
          for (final s in c['sos'].list.map((s) => s.map))
            (F.d(s['lat'])!, F.d(s['lng'])!, 'SOS waiting ${s['waiting_minutes']} min', Icons.sos_rounded),
        ];
        return HqPage(
          title: 'Wall remote',
          kicker: aim == null ? 'The wall shows its own tour' : 'The wall is following this phone',
          children: [
            if (all.length > 1)
              Pills(options: [for (final x in all) (x['code'].str(), x['name'].str())], selected: code, onSelect: (v) => setState(() => country = v)),
            if (aim != null)
              HeroTile(
                label: 'Pointing at',
                text: aim!.label,
                sub: '${km.toStringAsFixed(km < 10 ? 1 : 0)} km across · sent every 10 s',
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    foregroundColor: Colors.white,
                    side: const BorderSide(color: Colors.white54),
                  ),
                  onPressed: _letGo,
                  child: const Text('Let go of the wall'),
                ),
              ),
            if (error != null) Note(error!, tone: Tone.bad, icon: Icons.error_outline_rounded),
            Box(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Width of view: ${km.toStringAsFixed(km < 10 ? 1 : 0)} km', style: const TextStyle(fontWeight: FontWeight.w700)),
                  Slider(
                    value: km,
                    min: 0.5,
                    max: 200,
                    divisions: 399,
                    activeColor: Hq.red,
                    onChanged: (v) => setState(() => km = v),
                    onChangeEnd: (_) => _send(),
                  ),
                ],
              ),
            ),
            const SectionLabel('Point the wall at'),
            ListBox(
              children: [
                for (var i = 0; i < places.length; i++)
                  RowTile(
                    lead: Icon(places[i].$4, color: places[i].$4 == Icons.sos_rounded ? Hq.bad : Hq.red),
                    title: places[i].$3,
                    last: i == places.length - 1,
                    trail: aim?.label == places[i].$3 ? const Badge2('On the wall', tone: Tone.good) : null,
                    onTap: () => _point(code, places[i].$1, places[i].$2, places[i].$3),
                  ),
              ],
            ),
          ],
        );
      },
    );
  }
}
