import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'lock.dart';

/// The account, this phone's lock, what pushes arrive, the group budget and
/// the morning email.
class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final session = AppScope.of(context).session;
    final user = session.user;
    final push = context.push;
    return HqPage(
      title: 'Settings',
      kicker: Config.appName,
      children: [
        Box(
          child: Row(
            children: [
              Avatar(user?.name ?? 'HQ', size: 52),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(user?.name ?? '', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                    Text(user?.email ?? '', style: const TextStyle(color: Hq.dim)),
                    const SizedBox(height: 4),
                    const Badge2('Super Admin', tone: Tone.info),
                  ],
                ),
              ),
            ],
          ),
        ),
        RowTileBox(
          children: [
            RowTile(
              lead: const Icon(Icons.password_rounded, color: Hq.red),
              title: 'Password and two-step sign-in',
              sub: 'Set on the head office website, People page',
              onTap: () => openOutside(context, '${Config.headOfficeWebsite}/people'),
            ),
          ],
        ),
        const SectionLabel('This phone'),
        RowTileBox(
          children: [
            RowTile(
              lead: const Icon(Icons.pin_outlined, color: Hq.red),
              title: 'Change the PIN',
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SetPinScreen(change: true))),
            ),
            _Switch(
              icon: Icons.fingerprint_rounded,
              title: 'Open with fingerprint or face',
              value: session.biometrics,
              onChanged: session.setBiometrics,
            ),
            _Switch(
              icon: Icons.screenshot_monitor_outlined,
              title: 'Block screenshots',
              sub: 'Also hides the figures in the app switcher',
              value: session.blockScreenshots,
              onChanged: session.setBlockScreenshots,
            ),
            RowTile(
              lead: const Icon(Icons.lock_outline_rounded, color: Hq.red),
              title: 'Lock now',
              last: true,
              onTap: session.lockNow,
            ),
          ],
        ),
        const SectionLabel('Notifications'),
        if (!push.available)
          const Note(
            'This build of the app has no push settings, so no alerts arrive on this phone. The app itself works as usual.',
            icon: Icons.notifications_off_outlined,
          )
        else if (push.deviceId == null || push.deviceId!.isEmpty)
          Box(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text('Alerts are off on this phone.', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 10),
                FilledButton(
                  onPressed: () async {
                    final ok = await push.enable();
                    if (context.mounted) toast(context, ok ? 'Alerts are on.' : 'Alerts could not be switched on. Check the phone\'s settings.');
                    await session.setWelcomed(); // rebuilds this screen
                  },
                  child: const Text('Allow notifications'),
                ),
              ],
            ),
          )
        else
          _PushPrefs(deviceId: push.deviceId!),
        const SectionLabel('Group budget and morning email'),
        const _Office(),
        const SectionLabel('About'),
        Box(
          child: Column(
            children: [
              const KV('App', '${Config.appName} ${Config.appVersion}'),
              KV('Server', Uri.parse(Config.apiBase).host),
              const KV('Maps', Config.mapsEnabled ? 'Google Maps' : 'Plain map (no Maps key in this build)', last: true),
            ],
          ),
        ),
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: Hq.bad,
            side: const BorderSide(color: Hq.badLine),
          ),
          onPressed: () async {
            final ok = await showDialog<bool>(
              context: context,
              builder: (ctx) => AlertDialog(
                title: const Text('Sign out of this phone?'),
                content: const Text('Alerts stop, and the figures saved on the phone are wiped.'),
                actions: [
                  TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
                  TextButton(
                    onPressed: () => Navigator.pop(ctx, true),
                    child: const Text('Sign out', style: TextStyle(color: Hq.bad)),
                  ),
                ],
              ),
            );
            if (ok == true && context.mounted) await session.signOut(beforeWipe: push.forget);
          },
          icon: const Icon(Icons.logout_rounded, size: 18),
          label: const Text('Sign out'),
        ),
      ],
    );
  }
}

/// A [ListBox] that marks its last row.
class RowTileBox extends StatelessWidget {
  const RowTileBox({super.key, required this.children});
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => ListBox(children: children);
}

class _Switch extends StatelessWidget {
  const _Switch({required this.icon, required this.title, this.sub, required this.value, required this.onChanged, this.last = false});
  final IconData icon;
  final String title;
  final String? sub;
  final bool value;
  final ValueChanged<bool> onChanged;
  final bool last;
  @override
  Widget build(BuildContext context) => RowTile(
    lead: Icon(icon, color: Hq.red),
    title: title,
    sub: sub,
    last: last,
    trail: Switch(value: value, onChanged: onChanged, activeTrackColor: Hq.red),
  );
}

/// This phone's push choices, kept on the server (PATCH /super/devices/:id/prefs).
class _PushPrefs extends StatefulWidget {
  const _PushPrefs({required this.deviceId});
  final String deviceId;
  @override
  State<_PushPrefs> createState() => _PushPrefsState();
}

class _PushPrefsState extends State<_PushPrefs> {
  Json? prefs;
  String? error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final res = await context.api.get('/super/devices');
      final mine = res.map['devices'].list.map((d) => d.map).where((d) => d['id'] == widget.deviceId).firstOrNull;
      if (!mounted) return;
      setState(() {
        prefs = mine?['prefs'].map;
        error = mine == null
            ? 'This phone is not registered for alerts any more. Turn notifications off and on in the phone\'s settings, then open the app again.'
            : null;
      });
    } on ApiError catch (e) {
      if (mounted) setState(() => error = e.message);
    }
  }

  Future<void> _set(String key, Object value) async {
    final before = prefs;
    setState(() => prefs = {...?prefs, key: value});
    try {
      final res = await context.api.patch('/super/devices/${widget.deviceId}/prefs', {key: value});
      if (mounted) setState(() => prefs = res.map['prefs'].map);
    } on ApiError catch (e) {
      if (!mounted) return;
      setState(() => prefs = before);
      toast(context, e.message);
    }
  }

  Future<void> _time(String key) async {
    final now = prefs?[key].str('23:00') ?? '23:00';
    final parts = now.split(':');
    final t = await showTimePicker(
      context: context,
      initialTime: TimeOfDay(hour: int.tryParse(parts.first) ?? 23, minute: int.tryParse(parts.last) ?? 0),
      helpText: key == 'quiet_from' ? 'QUIET FROM (QATAR TIME)' : 'QUIET UNTIL (QATAR TIME)',
    );
    if (t == null) return;
    await _set(key, '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}');
  }

  @override
  Widget build(BuildContext context) {
    final p = prefs;
    if (error != null) return Note(error!, tone: Tone.warn);
    if (p == null) {
      return const Box(
        child: Center(
          child: Padding(padding: EdgeInsets.all(8), child: CircularProgressIndicator(strokeWidth: 2)),
        ),
      );
    }
    final noQuiet = p['quiet_from'] == p['quiet_to'];
    return ListBox(
      children: [
        _Switch(
          icon: Icons.priority_high_rounded,
          title: 'Urgent alerts',
          sub: 'An SOS waiting, nobody online: at once',
          value: p['urgent'] == true,
          onChanged: (v) => _set('urgent', v),
        ),
        _Switch(
          icon: Icons.change_history_rounded,
          title: 'Things to look at',
          sub: 'Gathered, every 30 minutes at most',
          value: p['warnings'] == true,
          onChanged: (v) => _set('warnings', v),
        ),
        _Switch(
          icon: Icons.wb_twilight_rounded,
          title: 'Morning summary',
          sub: 'Yesterday in every country',
          value: p['summary'] == true,
          onChanged: (v) => _set('summary', v),
        ),
        RowTile(
          lead: const Icon(Icons.bedtime_outlined, color: Hq.red),
          title: 'Quiet hours',
          sub: noQuiet ? 'None' : '${p['quiet_from']} to ${p['quiet_to']}, Qatar time',
          trail: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextButton(onPressed: () => _time('quiet_from'), child: Text('${p['quiet_from']}')),
              const Text('–'),
              TextButton(onPressed: () => _time('quiet_to'), child: Text('${p['quiet_to']}')),
            ],
          ),
        ),
        _Switch(
          icon: Icons.notifications_active_outlined,
          title: 'Urgent in quiet hours',
          sub: 'Only urgent alerts come through',
          value: p['urgent_in_quiet'] == true,
          onChanged: (v) => _set('urgent_in_quiet', v),
          last: true,
        ),
      ],
    );
  }
}

/// The group's monthly budget (dollars) and the morning email.
class _Office extends StatelessWidget {
  const _Office();

  @override
  Widget build(BuildContext context) {
    return Live(
      load: (api) => api.get('/super/settings'),
      skeleton: const SizedBox(height: 60),
      builder: (context, data, state) {
        final b = data.map['budget'].map;
        final d = data.map['digest'].map;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Box(
              onTap: () async {
                final saved = await showModalBottomSheet<bool>(
                  context: context,
                  isScrollControlled: true,
                  builder: (_) => _BudgetSheet(budget: b),
                );
                if (saved == true) state.reload(quiet: true);
              },
              child: Column(
                children: [
                  KV('Monthly revenue', b['monthlyRevenueUsd'] == null ? 'not set' : F.usd(b['monthlyRevenueUsd'])),
                  KV('Monthly profit', b['monthlyProfitUsd'] == null ? 'not set' : F.usd(b['monthlyProfitUsd'])),
                  KV('Monthly jobs', b['monthlyJobs'] == null ? 'not set' : F.num(b['monthlyJobs'])),
                  const Padding(
                    padding: EdgeInsets.only(top: 8),
                    child: Row(
                      children: [
                        Text(
                          'Change the budget',
                          style: TextStyle(color: Hq.red, fontWeight: FontWeight.w700),
                        ),
                        Icon(Icons.chevron_right_rounded, color: Hq.red),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            Box(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  KV('Morning email', d['enabled'] == true ? 'On, ${d['hour']}:00 Qatar time' : 'Off'),
                  KV('Sent to', d['to'].list.isEmpty ? 'nobody' : d['to'].list.join(', ')),
                  KV('Last sent', d['last_sent_at'] == null ? '–' : F.dayTime(d['last_sent_at']), last: d['last_error'].str().isEmpty),
                  if (d['last_error'].str().isNotEmpty) KV('Last problem', d['last_error'].str(), valueColor: Hq.bad, last: true),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: d['mail_ready'] != true || d['to'].list.isEmpty
                        ? null
                        : () async {
                            try {
                              final res = await context.api.post('/super/settings/digest/send-now');
                              if (context.mounted) toast(context, 'Sent to ${F.num(res.map['sent'])} addresses.');
                              state.reload(quiet: true);
                            } on ApiError catch (e) {
                              if (context.mounted) toast(context, e.message);
                            }
                          },
                    child: const Text('Send today\'s email now'),
                  ),
                  const SizedBox(height: 4),
                  const Text('Addresses and the hour are set on the website.', style: TextStyle(fontSize: 12, color: Hq.dim)),
                ],
              ),
            ),
          ],
        );
      },
    );
  }
}

class _BudgetSheet extends StatefulWidget {
  const _BudgetSheet({required this.budget});
  final Json budget;
  @override
  State<_BudgetSheet> createState() => _BudgetSheetState();
}

class _BudgetSheetState extends State<_BudgetSheet> {
  late final _rev = TextEditingController(text: _plain(widget.budget['monthlyRevenueUsd']));
  late final _profit = TextEditingController(text: _plain(widget.budget['monthlyProfitUsd']));
  late final _jobs = TextEditingController(text: _plain(widget.budget['monthlyJobs']));
  bool busy = false;
  String? error;

  static String _plain(Object? v) => v == null ? '' : '${F.d(v)?.round() ?? ''}';

  @override
  void dispose() {
    _rev.dispose();
    _profit.dispose();
    _jobs.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    num? n(TextEditingController c) => c.text.trim().isEmpty ? null : num.tryParse(c.text.trim().replaceAll(',', ''));
    setState(() {
      busy = true;
      error = null;
    });
    try {
      // All three are replaced, so all three are sent; empty clears a line.
      await context.api.put('/super/settings/budget', {'monthlyRevenueUsd': n(_rev), 'monthlyProfitUsd': n(_profit), 'monthlyJobs': n(_jobs)});
      if (!mounted) return;
      toast(context, 'Budget saved.');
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
    return Padding(
      padding: EdgeInsets.fromLTRB(20, 0, 20, 20 + MediaQuery.of(context).viewInsets.bottom),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Monthly budget, US dollars', style: Theme.of(context).textTheme.titleLarge),
          const SizedBox(height: 6),
          const Text('For the whole group. Leave a line empty to have no target for it.', style: TextStyle(color: Hq.dim)),
          const SizedBox(height: 16),
          TextField(
            controller: _rev,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Revenue', prefixText: r'$ '),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _profit,
            keyboardType: const TextInputType.numberWithOptions(signed: true),
            decoration: const InputDecoration(labelText: 'Profit', prefixText: r'$ '),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _jobs,
            keyboardType: TextInputType.number,
            decoration: const InputDecoration(labelText: 'Completed jobs'),
          ),
          if (error != null) ...[const SizedBox(height: 12), Note(error!, tone: Tone.bad)],
          const SizedBox(height: 16),
          FilledButton(onPressed: busy ? null : _save, child: Text(busy ? 'Saving…' : 'Save the budget')),
        ],
      ),
    );
  }
}
