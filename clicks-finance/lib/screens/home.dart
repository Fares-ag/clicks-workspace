import 'package:flutter/material.dart';

import '../core/json.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'settings.dart';

/// Home: the brand's red welcome header, then the money the way a finance
/// desk reads it: what waits for approval (the red money card, with what is
/// approved to send and what is out with technicians), where the month's
/// requests are by step, what else waits for finance, and today's audit.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.openRequests, required this.openSales, required this.openRefunds});

  /// Opens the Requests tab on a pill (0 Asked, 1 Approved, 2 Sent).
  final ValueChanged<int> openRequests;
  final VoidCallback openSales;
  final VoidCallback openRefunds;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final desk = context.desk;
    final session = context.session;
    final user = session.user;
    final firstName = (user?.name ?? '').trim().split(RegExp(r'\s+')).first;
    // A login with several countries sees whose figures these are.
    final day = w.dayLong(DateTime.now());
    final headerSub = session.multiCountry ? '$day · ${session.market.name(w.ar)}' : day;
    return ListenableBuilder(
      listenable: desk,
      builder: (context, _) {
        final j = desk.journey;
        final currency = desk.currency;
        final asked = j['asked'].map;
        final steps = [asked, j['approved'].map, j['sent'].map, j['settled'].map];
        final jobs = desk.jobsToday;
        final count = jobs['count'].whole;
        final audited = jobs['audited'].whole;
        final attention = jobs['attention'].whole;
        final share = count == 0 ? 0.0 : audited / count;
        final first = desk.firstRefund;
        final firstRef = first?['job'].map['job_reference'].str() ?? '';
        final firstMoney = first == null ? '' : w.money(first['amount'], first['currency'].str(currency));
        return JPage(
          onRefresh: desk.refresh,
          header: RedHeader(
            title: w.welcome(firstName),
            sub: headerSub,
            action: RoundIconButton(
              icon: Icons.notifications_none_rounded,
              tooltip: w.alerts,
              glass: true,
              onTap: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const AlertsScreen())),
            ),
          ),
          children: [
            if (desk.at == null && desk.error != null) ErrorBlock(w.error(desk.error!), onRetry: desk.refresh),
            if (desk.at == null && desk.error == null) const Loading(),
            if (desk.at != null) ...[
              HeroCard(
                label: w.waitingLabel,
                figure: w.money(asked['amount'], currency),
                caption: asked['count'].whole > 0 ? w.askedCaption(asked['count'].whole, w.waited(asked['oldest_at'])) : w.nothingWaiting,
                icon: Icons.account_balance_wallet_outlined,
                parts: [(w.toSend, w.money(steps[1]['amount'], currency)), (w.withTechs, w.money(steps[2]['amount'], currency))],
                onTap: () => openRequests(0),
              ),
              PageTitle(w.todayTitle, size: 20),
              JCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    CardTitle(w.moneyRequests, icon: Icons.payments_outlined),
                    const SizedBox(height: 14),
                    JourneySteps(
                      counts: [for (final s in steps) w.n(s['count'].whole)],
                      labels: [w.stepAsked, w.stepApproved, w.stepSent, w.stepSettled],
                      amounts: [for (final s in steps) w.money(s['amount'], currency)],
                      shares: [for (final s in steps) (s['amount'].number ?? 0).toDouble()],
                      onTap: (i) => openRequests(i > 2 ? 2 : i),
                    ),
                  ],
                ),
              ),
              JCard(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    CardTitle(w.needsYou, icon: Icons.flag_outlined),
                    const SizedBox(height: 6),
                    if (desk.salesWaiting > 0)
                      RowTile(
                        icon: Icons.inventory_2_outlined,
                        title: w.salesToConfirm(desk.salesWaiting),
                        sub: w.salesToConfirmSub,
                        last: desk.refundsWaiting == 0,
                        onTap: openSales,
                      ),
                    if (desk.refundsWaiting > 0)
                      RowTile(
                        icon: Icons.undo_rounded,
                        title: w.refundsToApprove(desk.refundsWaiting),
                        sub: [if (firstRef.isNotEmpty) w.id(firstRef), if (firstMoney.isNotEmpty) firstMoney].join(' · '),
                        last: true,
                        onTap: openRefunds,
                      ),
                    if (desk.salesWaiting == 0 && desk.refundsWaiting == 0)
                      Padding(
                        padding: const EdgeInsets.only(top: 2, bottom: 12),
                        child: Text(w.nothingElse, style: const TextStyle(fontSize: 13, color: Jy.g1)),
                      ),
                  ],
                ),
              ),
              JCard(
                child: Row(
                  children: [
                    ExcludeSemantics(child: Ring(share, label: w.percent((share * 100).round()))),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          CardTitle(w.jobsAuditedToday, trailing: count > 0 ? w.auditedOf(audited, count) : null),
                          const SizedBox(height: 4),
                          Text(
                            count == 0
                                ? w.noJobsToday
                                : attention > 0
                                ? w.needAttention(attention)
                                : w.noneNeedAttention,
                            style: TextStyle(fontSize: 13, color: count > 0 && attention > 0 ? Jy.amber : Jy.g1, fontWeight: count > 0 && attention > 0 ? FontWeight.w600 : FontWeight.w400),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              if (desk.error != null) ErrorBlock(w.error(desk.error!), onRetry: desk.refresh),
              Center(
                child: Text(w.updated(desk.at), style: const TextStyle(fontSize: 12, color: Jy.faint)),
              ),
            ],
          ],
        );
      },
    );
  }
}
