import 'package:flutter/material.dart';

import '../core/config.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'country.dart';
import 'lock.dart';
import 'settings.dart';

/// More: who is signed in, package sales and refunds, the country (a login
/// with several), alerts, language, the PIN, the finance website and
/// signing out.
class MoreScreen extends StatelessWidget {
  const MoreScreen({super.key, required this.openSales, required this.openRefunds});
  final VoidCallback openSales;
  final VoidCallback openRefunds;

  Future<void> _signOut(BuildContext context) async {
    final w = context.w;
    final yes = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text(w.signOutQuestion),
        content: Text(w.signOutText),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialog).pop(false), child: Text(w.cancel)),
          TextButton(onPressed: () => Navigator.of(dialog).pop(true), child: Text(w.signOut)),
        ],
      ),
    );
    if (yes == true && context.mounted) await signOutHere(context);
  }

  Future<void> _language(BuildContext context) async {
    final session = context.session;
    final push = context.push;
    final w = context.w;
    final picked = await showModalBottomSheet<String>(
      context: context,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(w.language, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              for (final (code, name) in [('en', w.english), ('ar', w.arabic)])
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(name, style: const TextStyle(fontSize: 16)),
                  trailing: (w.ar ? 'ar' : 'en') == code ? const Icon(Icons.check_rounded, color: Jy.red) : null,
                  onTap: () => Navigator.of(sheet).pop(code),
                ),
            ],
          ),
        ),
      ),
    );
    if (picked == null || picked == (w.ar ? 'ar' : 'en')) return;
    await session.setLanguage(picked);
    await push.setLanguage(picked);
  }

  /// The person's countries, each with their role there; the one picked
  /// opens fresh tabs with its own figures.
  Future<void> _country(BuildContext context) async {
    final session = context.session;
    final w = context.w;
    final picked = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (sheet) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(w.switchCountry, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
              const SizedBox(height: 8),
              for (final m in session.markets)
                ListTile(
                  key: ValueKey('switch-${m.code}'),
                  contentPadding: EdgeInsets.zero,
                  leading: CountryMark(m.code),
                  title: Text(m.name(w.ar), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                  subtitle: Text(w.roleThere(m.role, m.currency), style: const TextStyle(fontSize: 13, color: Jy.g1)),
                  trailing: m.code == session.market.code ? const Icon(Icons.check_rounded, color: Jy.red) : null,
                  onTap: () => Navigator.of(sheet).pop(m.code),
                ),
            ],
          ),
        ),
      ),
    );
    if (picked == null || picked == session.market.code || !context.mounted) return;
    await switchCountry(context, picked);
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final scope = AppScope.of(context);
    final session = scope.session;
    final desk = scope.desk;
    final push = scope.push;
    final user = session.user;
    return ListenableBuilder(
      listenable: Listenable.merge([desk, push]),
      builder: (context, _) {
        final alertsOn = push.available && push.allowed == true && push.deviceId != null && push.prefs.values.any((v) => v == true);
        return JPage(
          children: [
            PageTitle(w.more),
            // Who is signed in, on the brand's red card.
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(gradient: Jy.heroGradient, borderRadius: BorderRadius.circular(Jy.radius)),
              child: Row(
                children: [
                  Container(
                    width: 54,
                    height: 54,
                    alignment: Alignment.center,
                    decoration: const BoxDecoration(color: Color(0xFFF7F1F1), shape: BoxShape.circle),
                    child: Text(
                      user?.initials ?? 'F',
                      style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: Jy.red),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          user?.name ?? '',
                          style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: Colors.white),
                        ),
                        Text(
                          [w.role(user?.role ?? ''), session.market.name(w.ar), w.currency(session.market.currency)].join(' · '),
                          style: TextStyle(fontSize: 13, color: Colors.white.withValues(alpha: 0.86)),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            JCard(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Column(
                children: [
                  RowTile(
                    icon: Icons.inventory_2_outlined,
                    title: w.packageSales,
                    sub: w.packageSalesSub(desk.salesWaiting),
                    badge: desk.salesWaiting > 0 ? w.n(desk.salesWaiting) : null,
                    onTap: openSales,
                  ),
                  RowTile(
                    icon: Icons.undo_rounded,
                    title: w.refunds,
                    sub: w.refundsSub(desk.refundsWaiting),
                    badge: desk.refundsWaiting > 0 ? w.n(desk.refundsWaiting) : null,
                    last: true,
                    onTap: openRefunds,
                  ),
                ],
              ),
            ),
            JCard(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Column(
                children: [
                  if (session.multiCountry)
                    RowTile(
                      icon: Icons.public_rounded,
                      title: w.switchCountry,
                      sub: w.countriesCount(session.markets.length),
                      right: session.market.name(w.ar),
                      onTap: () => _country(context),
                    ),
                  RowTile(
                    icon: Icons.notifications_none_rounded,
                    title: w.alerts,
                    sub: w.alertsSub,
                    right: alertsOn ? w.on : w.off,
                    onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const AlertsScreen())),
                  ),
                  RowTile(
                    icon: Icons.language_rounded,
                    title: w.language,
                    right: w.ar ? w.arabic : w.english,
                    onTap: () => _language(context),
                  ),
                  RowTile(
                    icon: Icons.lock_outline_rounded,
                    title: w.pinAndFingerprint,
                    last: true,
                    onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const SecurityScreen())),
                  ),
                ],
              ),
            ),
            JCard(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Column(
                children: [
                  RowTile(
                    icon: Icons.open_in_new_rounded,
                    title: w.openWebsite,
                    chevron: false,
                    onTap: () => openOutside(context, Config.financeWebsite),
                  ),
                  RowTile(icon: Icons.logout_rounded, title: w.signOut, color: Jy.red, chevron: false, last: true, onTap: () => _signOut(context)),
                ],
              ),
            ),
            Center(
              child: Text(w.version(Config.appVersion), style: const TextStyle(fontSize: 12, color: Jy.g1)),
            ),
          ],
        );
      },
    );
  }
}
