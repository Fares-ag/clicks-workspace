import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';

/// Who can sign in where: head office and every country's admins and
/// finance users. Same list as the website's Access page.
class PeopleScreen extends StatefulWidget {
  const PeopleScreen({super.key});
  @override
  State<PeopleScreen> createState() => _PeopleScreenState();
}

class _PeopleScreenState extends State<PeopleScreen> {
  String where = 'hq';
  final _live = GlobalKey<LiveState>();

  Future<void> _askSeeds(int n) async {
    final ok = await confirmTyped(
      context,
      title: 'Ask $n set-up accounts for a new password?',
      body: 'Accounts made by set-up scripts must choose their own password at their next sign-in.',
      typed: '$n',
      action: 'Ask all $n',
    );
    if (!ok || !mounted) return;
    try {
      final res = await context.api.post('/super/people/new-password/set-up-accounts');
      if (mounted) toast(context, '${F.num(res.map['asked'])} accounts asked.');
      _live.currentState?.reload(quiet: true);
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Live(
      key: _live,
      title: 'People and access',
      keepAs: 'access',
      load: (api) => api.get('/super/access'),
      builder: (context, data, state) {
        final hq = data.map['head_office'].list.map((p) => p.map).toList();
        final countries = data.map['countries'].list.map((c) => c.map).toList();
        final counts = data.map['counts'].map;
        final shown = where == 'hq'
            ? hq
            : (countries.firstWhere((c) => c['code'] == where, orElse: () => const {})['people'].list.map((p) => p.map).toList());
        final seeds = asInt(counts['seed_accounts']);
        return HqPage(
          title: 'People and access',
          kicker: '${F.num(counts['active'])} of ${F.num(counts['people'])} switched on',
          onRefresh: refreshOf(state),
          children: [
            Pills(
              options: [('hq', 'Head office'), for (final c in countries) (c['code'].str(), c['name'].str())],
              selected: where,
              onSelect: (v) => setState(() => where = v),
            ),
            Freshness(state),
            if (seeds > 0)
              Box(
                color: Hq.warnTint,
                border: Hq.warnLine,
                onTap: () => _askSeeds(seeds),
                child: Row(
                  children: [
                    const Icon(Icons.key_rounded, color: Hq.warnInk),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        '$seeds set-up accounts still on. Tap to ask them all for a new password.',
                        style: const TextStyle(color: Hq.warnInk, fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
            if (shown.isEmpty) const Empty('Nobody here yet.'),
            if (shown.isNotEmpty)
              ListBox(
                children: [
                  for (var i = 0; i < shown.length; i++)
                    RowTile(
                      lead: Avatar(shown[i]['name'].str('?'), tone: shown[i]['active'] == true ? Tone.info : Tone.plain, size: 40),
                      title: shown[i]['name'].str(),
                      sub:
                          '${shown[i]['role']}${shown[i]['active'] == true ? '' : ' · switched off'}'
                          ' · ${shown[i]['last_sign_in'] == null ? 'no sign-in recorded' : 'signed in ${F.ago(shown[i]['last_sign_in'])}'}',
                      trail: shown[i]['seed_account'] == true
                          ? const Badge2('Set-up', tone: Tone.warn)
                          : (shown[i]['new_password_asked'] == true ? const Badge2('New password asked', tone: Tone.info) : null),
                      last: i == shown.length - 1,
                      onTap: () async {
                        await Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => PersonScreen(person: shown[i], headOffice: where == 'hq'),
                          ),
                        );
                        state.reload(quiet: true);
                      },
                    ),
                ],
              ),
            if (where != 'hq') _Staff(code: where),
            Text('Sign-ins are recorded since ${F.day(data.map['recorded_since'])}.', style: const TextStyle(fontSize: 12, color: Hq.dim)),
          ],
        );
      },
    );
  }
}

/// Who runs the country, from /super/staff.
class _Staff extends StatelessWidget {
  const _Staff({required this.code});
  final String code;
  @override
  Widget build(BuildContext context) {
    return Live(
      keepAs: 'staff',
      skeleton: const SizedBox.shrink(),
      load: (api) => api.get('/super/staff'),
      builder: (context, data, _) {
        final c = data.map['countries'].list.map((c) => c.map).where((c) => c['code'] == code).firstOrNull;
        if (c == null) return const SizedBox.shrink();
        String names(Object? l) => l.list.map((p) => p.map['name'].str()).where((n) => n.isNotEmpty).join(', ');
        return Box(
          child: Column(
            children: [
              KV(
                'Country GM',
                names(c['country_gms']).isEmpty ? 'nobody yet' : names(c['country_gms']),
                valueColor: names(c['country_gms']).isEmpty ? Hq.warnInk : null,
              ),
              KV('Admins', names(c['admins']).isEmpty ? '–' : names(c['admins'])),
              KV('Finance', names(c['finance_users']).isEmpty ? '–' : names(c['finance_users'])),
              KV('Dispatchers and staff', F.num(c['dispatchers'])),
              KV('Technicians switched on', F.num(c['technicians']), last: true),
            ],
          ),
        );
      },
    );
  }
}

/// One person: what they are, and what head office can do about them.
class PersonScreen extends StatefulWidget {
  const PersonScreen({super.key, required this.person, required this.headOffice});
  final Json person;
  final bool headOffice;
  @override
  State<PersonScreen> createState() => _PersonScreenState();
}

class _PersonScreenState extends State<PersonScreen> {
  late Json p = Json.of(widget.person);
  bool busy = false;

  bool get _me => p['id'].str() == context.session.user?.id;

  Future<void> _run(Future<Object?> Function() call, String done, void Function(Json res) apply) async {
    setState(() => busy = true);
    try {
      final res = await call();
      if (!mounted) return;
      setState(() => apply(res.map));
      toast(context, done);
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<bool> _sure(String title, String body, String action, {bool danger = false}) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(
              action,
              style: TextStyle(color: danger ? Hq.bad : Hq.red, fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ),
    );
    return ok == true;
  }

  @override
  Widget build(BuildContext context) {
    final id = p['id'].str();
    final name = p['name'].str();
    final admin = p['kind'] == 'admin';
    final on = p['active'] == true;
    return HqPage(
      kicker: widget.headOffice ? 'Head office' : p['role'].str(),
      title: name,
      children: [
        Row(
          children: [
            Avatar(name, size: 56, tone: on ? Tone.info : Tone.plain),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(p['email'].str(), style: const TextStyle(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 4),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      Badge2(on ? 'Switched on' : 'Switched off', tone: on ? Tone.good : Tone.plain),
                      if (p['two_step'] == true) const Badge2('Two-step on', tone: Tone.info),
                      if (p['seed_account'] == true) const Badge2('Set-up account', tone: Tone.warn),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
        Box(
          child: Column(
            children: [
              KV('Role', p['role'].str()),
              KV('Added', p['added'] == null ? '–' : F.day(p['added'])),
              KV('Last sign-in', p['last_sign_in'] == null ? 'none recorded' : F.dayTime(p['last_sign_in'])),
              KV('New password asked', p['new_password_asked'] == true ? 'Yes' : 'No', last: true),
            ],
          ),
        ),
        if (!admin) const Note('Finance users are switched on and off in the finance portal.'),
        if (admin && !_me) ...[
          const SectionLabel('Actions'),
          FilledButton.icon(
            style: FilledButton.styleFrom(backgroundColor: on ? Hq.bad : Hq.good),
            onPressed: busy
                ? null
                : () async {
                    final yes = await _sure(
                      on ? 'Switch $name off?' : 'Switch $name on?',
                      on ? 'They are signed out everywhere at once and cannot sign in until switched on again.' : 'They can sign in again.',
                      on ? 'Switch off' : 'Switch on',
                      danger: on,
                    );
                    if (!yes) return;
                    // Only a literal true switches on; anything else switches off.
                    await _run(
                      () => context.api.post('/super/people/$id/active', {'on': !on}),
                      on ? '$name is switched off.' : '$name is switched on.',
                      (r) => p['active'] = r['active'] == true,
                    );
                  },
            icon: Icon(on ? Icons.block_rounded : Icons.check_circle_outline_rounded, size: 20),
            label: Text(on ? 'Switch off' : 'Switch on'),
          ),
          OutlinedButton.icon(
            onPressed: busy
                ? null
                : () async {
                    final asked = p['new_password_asked'] == true;
                    final yes = await _sure(
                      asked ? 'Take back the request?' : 'Ask for a new password?',
                      asked ? '$name will not be asked to choose a new password.' : '$name must choose a new password at their next sign-in.',
                      asked ? 'Take back' : 'Ask',
                    );
                    if (!yes) return;
                    await _run(
                      () => context.api.post('/super/people/$id/new-password', {'on': !asked}),
                      asked ? 'Request taken back.' : '$name will be asked.',
                      (r) => p['new_password_asked'] = r['asked'] == true,
                    );
                  },
            icon: const Icon(Icons.password_rounded, size: 20),
            label: Text(p['new_password_asked'] == true ? 'Take back the new-password request' : 'Ask for a new password'),
          ),
          if (widget.headOffice && p['two_step'] == true)
            OutlinedButton.icon(
              onPressed: busy
                  ? null
                  : () async {
                      final yes = await _sure(
                        'Turn off $name\'s two-step sign-in?',
                        'For a lost phone. They sign in with their password alone until they set it up again.',
                        'Turn off',
                        danger: true,
                      );
                      if (!yes) return;
                      await _run(
                        () => context.api.post('/super/people/$id/two-step/reset'),
                        'Two-step turned off for $name.',
                        (_) => p['two_step'] = false,
                      );
                    },
              icon: const Icon(Icons.phonelink_erase_rounded, size: 20),
              label: const Text('Reset two-step (lost phone)'),
            ),
        ],
        if (_me) const Note('This is you. Your own account is in Settings.'),
        if (widget.headOffice) _Devices(personId: id, name: name, me: _me),
      ],
    );
  }
}

/// The phones a Super Admin gets QTree HQ pushes on.
class _Devices extends StatelessWidget {
  const _Devices({required this.personId, required this.name, required this.me});
  final String personId, name;
  final bool me;

  @override
  Widget build(BuildContext context) {
    return Live(
      skeleton: const SizedBox.shrink(),
      load: (api) => api.get('/super/people/$personId/devices'),
      builder: (context, data, state) {
        final devices = data.map['devices'].list.map((d) => d.map).toList();
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const SectionLabel('Phones with QTree HQ'),
            const SizedBox(height: 8),
            if (devices.isEmpty) const Note('No phone gets pushes for this person.'),
            if (devices.isNotEmpty)
              ListBox(
                children: [
                  for (var i = 0; i < devices.length; i++)
                    RowTile(
                      lead: Icon(devices[i]['platform'] == 'ios' ? Icons.phone_iphone_rounded : Icons.phone_android_rounded, color: Hq.dim),
                      title: devices[i]['model'].str(devices[i]['platform'].str()),
                      sub: 'App ${devices[i]['app_version']} · seen ${F.ago(devices[i]['last_seen_at'])} · …${devices[i]['token_end']}',
                      last: i == devices.length - 1,
                      trail: me
                          ? null
                          : IconButton(
                              tooltip: 'Stop pushes to this phone',
                              icon: const Icon(Icons.delete_outline_rounded, color: Hq.bad),
                              onPressed: () async {
                                final ok = await showDialog<bool>(
                                  context: context,
                                  builder: (ctx) => AlertDialog(
                                    title: const Text('Stop pushes to this phone?'),
                                    content: Text('$name\'s phone stops getting alerts until the app registers it again.'),
                                    actions: [
                                      TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
                                      TextButton(
                                        onPressed: () => Navigator.pop(ctx, true),
                                        child: const Text('Stop', style: TextStyle(color: Hq.bad)),
                                      ),
                                    ],
                                  ),
                                );
                                if (ok != true || !context.mounted) return;
                                try {
                                  await context.api.delete('/super/people/$personId/devices/${devices[i]['id']}');
                                  state.reload(quiet: true);
                                } on ApiError catch (e) {
                                  if (context.mounted) toast(context, e.message);
                                }
                              },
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
