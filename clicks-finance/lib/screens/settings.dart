import 'package:flutter/material.dart';

import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'lock.dart';

/// Which alerts this phone gets.
class AlertsScreen extends StatefulWidget {
  const AlertsScreen({super.key});
  @override
  State<AlertsScreen> createState() => _AlertsScreenState();
}

class _AlertsScreenState extends State<AlertsScreen> {
  bool _busy = false;

  Future<void> _allow() async {
    if (_busy) return;
    setState(() => _busy = true);
    final session = context.session;
    await context.push.enable(session.language);
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _set(String key, bool on) async {
    final w = context.w;
    try {
      await context.push.setPrefs({key: on});
    } catch (e) {
      if (mounted) toast(context, w.error(e));
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final push = context.push;
    final admin = AppScope.of(context).session.user?.isAdmin ?? false;
    return Scaffold(
      body: ListenableBuilder(
        listenable: push,
        builder: (context, _) {
          final ready = push.available && push.allowed == true && push.deviceId != null;
          Widget row(IconData icon, String title, String sub, String key, {bool last = false}) => RowTile(
            icon: icon,
            title: title,
            sub: sub,
            last: last,
            chevron: false,
            trailing: Switch(value: ready && push.prefs[key] == true, onChanged: ready ? (on) => _set(key, on) : null),
          );
          return JPage(
            children: [
              BackLink(w.more),
              PageTitle(w.alerts),
              Text(w.alertsLede, style: const TextStyle(fontSize: 14, color: Jy.g2, height: 1.5)),
              if (!push.available)
                NoteBox(w.alertsNotInBuild, tone: Tone.amber, icon: Icons.info_outline_rounded)
              else if (push.allowed == false)
                NoteBox(
                  w.alertsBlocked,
                  tone: Tone.amber,
                  icon: Icons.notifications_off_outlined,
                  action: TextButton(onPressed: _busy ? null : _allow, child: Text(w.allowAlerts)),
                )
              else if (!ready)
                PrimaryButton(w.allowAlerts, busy: _busy, onPressed: _allow),
              JCard(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
                child: Column(
                  children: [
                    row(Icons.payments_outlined, w.moneyRequests, w.alertMoneySub, 'money_requests'),
                    row(Icons.inventory_2_outlined, w.packageSales, w.alertSalesSub, 'package_sales', last: !admin),
                    // The server sends refund alerts to finance admins only.
                    if (admin) row(Icons.undo_rounded, w.refunds, w.alertRefundsSub, 'refunds', last: true),
                  ],
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}

/// The PIN, the fingerprint, and hiding the app in the app switcher.
class SecurityScreen extends StatefulWidget {
  const SecurityScreen({super.key});
  @override
  State<SecurityScreen> createState() => _SecurityScreenState();
}

class _SecurityScreenState extends State<SecurityScreen> {
  bool? _bio;

  @override
  void initState() {
    super.initState();
    bioAvailable().then((ok) {
      if (mounted) setState(() => _bio = ok);
    });
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final session = AppScope.of(context).session;
    return Scaffold(
      body: JPage(
        children: [
          BackLink(w.more),
          PageTitle(w.pinAndFingerprint),
          JCard(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: Column(
              children: [
                RowTile(
                  icon: Icons.pin_outlined,
                  title: w.changePin,
                  onTap: () => Navigator.of(context).push(MaterialPageRoute<bool>(builder: (_) => const SetPinScreen(change: true))),
                ),
                if (_bio == true)
                  RowTile(
                    icon: Icons.fingerprint_rounded,
                    title: w.useFingerprint,
                    chevron: false,
                    trailing: Switch(value: session.biometrics, onChanged: session.setBiometrics),
                  ),
                RowTile(
                  icon: Icons.visibility_off_outlined,
                  title: w.blockShots,
                  sub: w.blockShotsSub,
                  chevron: false,
                  last: true,
                  trailing: Switch(value: session.blockScreenshots, onChanged: session.setBlockScreenshots),
                ),
              ],
            ),
          ),
          OutlinedButton.icon(
            onPressed: () {
              Navigator.of(context).popUntil((r) => r.isFirst);
              session.lockNow();
            },
            icon: const Icon(Icons.lock_outline_rounded, size: 20),
            label: Text(w.lockNow),
          ),
        ],
      ),
    );
  }
}
