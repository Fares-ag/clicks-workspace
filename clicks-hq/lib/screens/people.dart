import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';

/// The roles a login of each kind can have in a country, as the server
/// names them (head office gives them per country).
const countryRoles = {
  'admin': ['Admin', 'Country GM', 'Job Dispatcher', 'Coordinator', 'Call Center Agent', 'Mobile Support Specialist'],
  'finance': ['admin', 'operator'],
  'hr': ['manager', 'officer'],
};

/// A role as people read it: "Finance admin", "HR officer". Admin-site
/// roles are already words.
String roleLabel(String kind, String role) => switch ((kind, role)) {
  ('finance', 'admin') => 'Finance admin',
  ('finance', 'operator') => 'Finance operator',
  ('hr', 'manager') => 'HR manager',
  ('hr', 'officer') => 'HR officer',
  ('hr', 'head_office') => 'HR head office',
  _ => role,
};

/// A person's countries from /super/people, home first: (code, role).
List<(String, String)> accessOf(Json person) => [
  for (final c in person['countries'].list.map((c) => c.map))
    if (c['code'].str().isNotEmpty) (c['code'].str().toUpperCase(), c['role'].str()),
];

/// "+1 country", "+2 countries".
String moreCountries(int n) => '+$n ${n == 1 ? 'country' : 'countries'}';

/// Who can sign in where: head office and every country's admins, finance
/// and HR users. Same list as the website's Access page; a person who works
/// in several countries is listed in each, with a "+1 country" hint.
class PeopleScreen extends StatefulWidget {
  const PeopleScreen({super.key});
  @override
  State<PeopleScreen> createState() => _PeopleScreenState();
}

class _PeopleScreenState extends State<PeopleScreen> {
  String where = 'hq';
  final _live = GlobalKey<LiveState>();

  /// Each login's countries and its role in each, by "kind:id", from
  /// /super/people. Empty until it loads; without it the list shows as before.
  Map<String, List<(String, String)>> _access = const {};

  /// HR logins (not on /super/access): shown in head office or in each of
  /// their countries.
  List<Json> _hr = const [];

  @override
  void initState() {
    super.initState();
    _loadAccess();
  }

  Future<void> _loadAccess() async {
    if (!mounted) return;
    final api = context.api;
    Future<Json> one(String kind) async {
      try {
        return (await api.get('/super/people', query: {'kind': kind})).map;
      } on ApiError {
        return const {};
      }
    }

    final kinds = countryRoles.keys.toList();
    final answers = await Future.wait([for (final k in kinds) one(k)]);
    final access = <String, List<(String, String)>>{};
    final hr = <Json>[];
    for (var i = 0; i < kinds.length; i++) {
      for (final p in answers[i]['people'].list.map((p) => p.map)) {
        access['${kinds[i]}:${p['id'].str()}'] = accessOf(p);
        if (kinds[i] == 'hr') hr.add({...p, 'kind': 'hr'});
      }
    }
    if (!mounted) return;
    setState(() {
      _access = access;
      _hr = hr;
    });
  }

  /// The rows for head office or a country, with the HR logins who belong there.
  List<Json> _withHr(List<Json> rows, String at) {
    final seen = {for (final r in rows) '${r['kind'].str()}:${r['id'].str()}'};
    return [
      ...rows,
      for (final h in _hr)
        if (!seen.contains('hr:${h['id'].str()}') &&
            (at == 'hq' ? h['global'] == true : h['global'] != true && accessOf(h).any((c) => c.$1 == at)))
          h,
    ];
  }

  /// The existing badge (set-up account, new password asked) and the hint
  /// that the person also works elsewhere.
  Widget? _trail(Json row, int others) {
    final badge = row['seed_account'] == true
        ? const Badge2('Set-up', tone: Tone.warn)
        : (row['new_password_asked'] == true ? const Badge2('New password asked', tone: Tone.info) : null);
    final hint = others > 0 ? Badge2(moreCountries(others)) : null;
    if (badge == null) return hint;
    if (hint == null) return badge;
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.end, children: [badge, const SizedBox(height: 4), hint]);
  }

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
        final shown = _withHr(
          where == 'hq'
              ? hq
              : (countries.firstWhere((c) => c['code'] == where, orElse: () => const {})['people'].list.map((p) => p.map).toList()),
          where,
        );
        final seeds = asInt(counts['seed_accounts']);
        return HqPage(
          title: 'People and access',
          kicker: '${F.num(counts['active'])} of ${F.num(counts['people'])} switched on',
          onRefresh: () async {
            await Future.wait([state.reload(), _loadAccess()]);
          },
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
                    Builder(
                      builder: (context) {
                        final row = shown[i];
                        final kind = row['kind'].str();
                        final mine = _access['$kind:${row['id'].str()}'] ?? const <(String, String)>[];
                        // The role in the country on screen, when the login has one there.
                        final there = mine.where((c) => c.$1 == where).firstOrNull;
                        final others = where == 'hq' ? 0 : mine.where((c) => c.$1 != where).length;
                        return RowTile(
                          lead: Avatar(row['name'].str('?'), tone: row['active'] == true ? Tone.info : Tone.plain, size: 40),
                          title: row['name'].str(),
                          sub:
                              '${roleLabel(kind, there?.$2 ?? row['role'].str())}${row['active'] == true ? '' : ' · switched off'}'
                              ' · ${row['last_sign_in'] == null ? 'no sign-in recorded' : 'signed in ${F.ago(row['last_sign_in'])}'}',
                          trail: _trail(row, others),
                          last: i == shown.length - 1,
                          onTap: () async {
                            await Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) => PersonScreen(person: row, headOffice: where == 'hq'),
                              ),
                            );
                            state.reload(quiet: true);
                            _loadAccess();
                          },
                        );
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
    final kind = p['kind'].str();
    final admin = kind == 'admin';
    final on = p['active'] == true;
    return HqPage(
      kicker: widget.headOffice ? 'Head office' : roleLabel(kind, p['role'].str()),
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
              KV('Role', roleLabel(kind, p['role'].str())),
              KV('Added', p['added'] == null ? '–' : F.day(p['added'])),
              KV('Last sign-in', p['last_sign_in'] == null ? 'none recorded' : F.dayTime(p['last_sign_in'])),
              KV('New password asked', p['new_password_asked'] == true ? 'Yes' : 'No', last: true),
            ],
          ),
        ),
        if (countryRoles.containsKey(kind))
          _Countries(
            kind: kind,
            id: id,
            name: name,
            // The home country's role is the login's own role.
            onSaved: (person) {
              if (person['role'].str().isNotEmpty) setState(() => p['role'] = person['role']);
            },
          ),
        if (kind == 'finance') const Note('Finance users are switched on and off in the finance portal.'),
        if (kind == 'hr') const Note('HR logins are switched on and off in the HR portal.'),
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
        if (widget.headOffice && admin) _Devices(personId: id, name: name, me: _me),
      ],
    );
  }
}

/// Where a person works and as what: their countries, each with their role
/// there (the first is their home). Head office adds and takes off countries
/// and changes the role in each; nothing is sent until Save.
class _Countries extends StatefulWidget {
  const _Countries({required this.kind, required this.id, required this.name, required this.onSaved});
  final String kind, id, name;
  final ValueChanged<Json> onSaved;

  @override
  State<_Countries> createState() => _CountriesState();
}

class _CountriesState extends State<_Countries> {
  bool _loading = true;
  ApiError? _error;
  bool _found = false;
  bool _global = false;
  bool _busy = false;

  /// Every country head office runs: (code, name, open).
  List<(String, String, bool)> _all = const [];

  /// The person's countries as saved, and as being edited: (code, role).
  List<(String, String)> _saved = const [];
  List<(String, String)> _list = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  static String _nameOf(Json c) => c['name'] is Map ? c['name'].map['en'].str(c['code'].str()) : c['name'].str(c['code'].str());

  Future<void> _load() async {
    if (_error != null) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    try {
      final res = (await context.api.get('/super/people', query: {'kind': widget.kind})).map;
      if (!mounted) return;
      final me = res['people'].list.map((p) => p.map).where((p) => p['id'].str() == widget.id).firstOrNull;
      setState(() {
        _all = [
          for (final c in res['countries'].list.map((c) => c.map))
            if (c['code'].str().isNotEmpty) (c['code'].str().toUpperCase(), _nameOf(c), c['active'] != false),
        ];
        _found = me != null;
        if (me != null) _take(me);
        _loading = false;
      });
    } on ApiError catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e;
        _loading = false;
      });
    }
  }

  void _take(Json person) {
    _global = person['global'] == true;
    _saved = accessOf(person);
    _list = List.of(_saved);
  }

  String _country(String code) => _all.where((c) => c.$1 == code).firstOrNull?.$2 ?? code;

  String? _savedRole(String code) => _saved.where((s) => s.$1 == code).firstOrNull?.$2;

  List<(String, String)> get _removed => _saved.where((s) => !_list.any((e) => e.$1 == s.$1)).toList();

  bool get _changed {
    if (_list.length != _saved.length) return true;
    for (var i = 0; i < _list.length; i++) {
      if (_list[i] != _saved[i]) return true;
    }
    return false;
  }

  List<String> get _roles => countryRoles[widget.kind] ?? const <String>[];

  /// One country: its role, make it the home, or take it off.
  Future<void> _edit(int i) async {
    final (code, role) = _list[i];
    final country = _country(code);
    final pick = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => _Sheet(
        title: '${widget.name} in $country',
        lead: Flag(code, size: 30),
        children: [
          for (final r in _roles)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(roleLabel(widget.kind, r), style: const TextStyle(fontWeight: FontWeight.w600)),
              trailing: r == role ? const Icon(Icons.check_rounded, color: Hq.red) : null,
              onTap: () => Navigator.pop(ctx, 'role:$r'),
            ),
          const Divider(height: 20),
          if (i > 0)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.home_outlined, color: Hq.ink),
              title: Text('Make $country their home'),
              subtitle: const Text('Their main country, listed first.'),
              onTap: () => Navigator.pop(ctx, 'home'),
            ),
          if (_list.length > 1)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: const Icon(Icons.remove_circle_outline_rounded, color: Hq.bad),
              title: Text(
                'Take $country off',
                style: const TextStyle(color: Hq.bad, fontWeight: FontWeight.w600),
              ),
              subtitle: Text('${widget.name} keeps their other countries.'),
              onTap: () => Navigator.pop(ctx, 'remove'),
            )
          else
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text('A login needs at least one country.', style: TextStyle(color: Hq.dim)),
            ),
        ],
      ),
    );
    if (pick == null || !mounted) return;
    setState(() {
      if (pick.startsWith('role:')) {
        _list[i] = (code, pick.substring(5));
      } else if (pick == 'home') {
        _list.insert(0, _list.removeAt(i));
      } else if (pick == 'remove') {
        _list.removeAt(i);
      }
    });
  }

  /// A country the person does not work in yet, then their role there.
  Future<void> _add(List<(String, String, bool)> free) async {
    final code = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => _Sheet(
        title: 'Add a country for ${widget.name}',
        children: [
          for (final c in free)
            ListTile(
              contentPadding: EdgeInsets.zero,
              leading: Flag(c.$1, size: 32),
              title: Text(c.$2, style: const TextStyle(fontWeight: FontWeight.w600)),
              subtitle: c.$3 ? null : const Text('Getting ready'),
              onTap: () => Navigator.pop(ctx, c.$1),
            ),
        ],
      ),
    );
    if (code == null || !mounted) return;
    final role = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => _Sheet(
        title: '${widget.name} in ${_country(code)}',
        text: 'Choose their role there.',
        lead: Flag(code, size: 30),
        children: [
          for (final r in _roles)
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(roleLabel(widget.kind, r), style: const TextStyle(fontWeight: FontWeight.w600)),
              onTap: () => Navigator.pop(ctx, r),
            ),
        ],
      ),
    );
    if (role == null || !mounted) return;
    setState(() => _list.add((code, role)));
  }

  Future<void> _save() async {
    final removed = _removed.map((r) => _country(r.$1)).toList();
    if (removed.isNotEmpty) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text('Take ${widget.name} off ${removed.join(', ')}?'),
          content: const Text('They can no longer work there from their next request. Their other countries stay.'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            TextButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text(
                'Take off',
                style: TextStyle(color: Hq.bad, fontWeight: FontWeight.w800),
              ),
            ),
          ],
        ),
      );
      if (ok != true || !mounted) return;
    }
    setState(() => _busy = true);
    try {
      final res = await context.api.put('/super/people/${widget.kind}/${widget.id}/access', {
        'countries': [for (final (code, role) in _list) {'code': code, 'role': role}],
      });
      if (!mounted) return;
      final person = res.map['person'].map;
      setState(() {
        if (person['countries'] is List) {
          _take(person);
        } else {
          _saved = List.of(_list);
        }
      });
      widget.onSaved(person);
      toast(context, 'Countries saved for ${widget.name}.');
    } on ApiError catch (e) {
      if (mounted) toast(context, e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final children = <Widget>[const SectionLabel('Countries and roles'), const SizedBox(height: 8)];
    if (_loading) {
      children.add(
        const Padding(
          padding: EdgeInsets.symmetric(vertical: 18),
          child: Center(
            child: SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 3)),
          ),
        ),
      );
    } else if (_error != null) {
      children.add(
        Box(
          color: Hq.warnTint,
          onTap: _load,
          child: Row(
            children: [
              const Icon(Icons.cloud_off_rounded, color: Hq.warn),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  'Could not load their countries. ${_error!.message} Tap to try again.',
                  style: const TextStyle(color: Hq.warnInk, height: 1.4),
                ),
              ),
            ],
          ),
        ),
      );
    } else if (!_found) {
      children.add(const Note('This login is not on head office\'s list of people yet.'));
    } else if (_global) {
      children.add(
        Note(
          widget.kind == 'hr' ? 'HR head office works in every country.' : 'A Super Admin works from head office in every country.',
          icon: Icons.public_rounded,
        ),
      );
    } else {
      final removed = _removed;
      final free = _all.where((c) => !_list.any((e) => e.$1 == c.$1)).toList();
      children.addAll([
        ListBox(
          children: [
            for (var i = 0; i < _list.length; i++)
              RowTile(
                lead: Flag(_list[i].$1, size: 36),
                title: _country(_list[i].$1),
                sub: '${roleLabel(widget.kind, _list[i].$2)}${i == 0 ? ' · home' : ''}',
                trail: _savedRole(_list[i].$1) == null
                    ? const Badge2('New', tone: Tone.info)
                    : (_savedRole(_list[i].$1) != _list[i].$2 ? const Badge2('Changed', tone: Tone.warn) : null),
                last: i == _list.length - 1,
                onTap: _busy ? null : () => _edit(i),
              ),
          ],
        ),
        if (removed.isNotEmpty) ...[
          const SizedBox(height: 10),
          Note(
            'Taken off when you save: ${removed.map((r) => _country(r.$1)).join(', ')}.',
            tone: Tone.warn,
            icon: Icons.remove_circle_outline_rounded,
          ),
        ],
        if (free.isNotEmpty) ...[
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _busy ? null : () => _add(free),
            icon: const Icon(Icons.add_rounded, size: 20),
            label: const Text('Add a country'),
          ),
        ],
        if (_changed) ...[
          const SizedBox(height: 10),
          FilledButton.icon(
            onPressed: _busy ? null : _save,
            icon: _busy
                ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2.4, color: Colors.white))
                : const Icon(Icons.check_rounded, size: 20),
            label: const Text('Save countries'),
          ),
          TextButton(
            onPressed: _busy ? null : () => setState(() => _list = List.of(_saved)),
            child: const Text('Undo changes'),
          ),
        ],
      ]);
    }
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children);
  }
}

/// A bottom sheet of choices under a title (a flag before it).
class _Sheet extends StatelessWidget {
  const _Sheet({required this.title, required this.children, this.text, this.lead});
  final String title;
  final String? text;
  final Widget? lead;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => SafeArea(
    child: SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              if (lead != null) ...[lead!, const SizedBox(width: 12)],
              Expanded(child: Text(title, style: Theme.of(context).textTheme.titleLarge)),
            ],
          ),
          if (text != null) ...[const SizedBox(height: 6), Text(text!, style: Theme.of(context).textTheme.bodyMedium)],
          const SizedBox(height: 8),
          ...children,
        ],
      ),
    ),
  );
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
