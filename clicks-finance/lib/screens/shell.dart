import 'dart:async';

import 'package:flutter/material.dart';

import '../core/json.dart';
import '../core/models.dart';
import '../core/motion.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/ui.dart';
import 'home.dart';
import 'country.dart';
import 'more.dart';
import 'package_sales.dart';
import 'refunds.dart';
import 'request.dart';
import 'requests.dart';

/// The three tabs of Stage 1: Home, Requests and More. (Audit and Cash join
/// in Stage 2.) Keeps the figures fresh and opens tapped alerts.
class Shell extends StatefulWidget {
  const Shell({super.key});
  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> with WidgetsBindingObserver {
  int _index = 0;
  final _requestsTab = ValueNotifier<int>(0);
  StreamSubscription<Json>? _taps;
  StreamSubscription<Json>? _arrived;
  Timer? _timer;
  bool _awake = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _start());
  }

  void _start() {
    if (!mounted) return;
    final push = context.push;
    final desk = context.desk;
    final session = context.session;
    desk.refresh();
    session.refreshMe();
    _taps = push.taps.listen((_) => _openPending());
    _arrived = push.arrived.listen((_) => desk.refresh());
    _openPending();
    // The figures stay fresh while the app is open; alerts make them fresher.
    _timer = Timer.periodic(const Duration(seconds: 60), (_) {
      if (_awake) desk.refresh();
    });
    _alerts();
  }

  /// Asks once for alerts after the first sign-in; afterwards tells the
  /// server this phone is still here (and its language).
  Future<void> _alerts() async {
    final push = context.push;
    final language = context.session.language;
    if (!push.available) return;
    if (push.allowed == null) {
      await push.enable(language);
    } else if (push.allowed == true) {
      await push.register(language);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _awake = state == AppLifecycleState.resumed;
    if (_awake && mounted) context.desk.refresh();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _taps?.cancel();
    _arrived?.cancel();
    _timer?.cancel();
    _requestsTab.dispose();
    super.dispose();
  }

  void _openRequests(int pill) {
    _requestsTab.value = pill;
    setState(() => _index = 1);
  }

  void _openSales() => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const PackageSalesScreen()));
  void _openRefunds() => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => const RefundsScreen()));

  /// A tapped alert opens what it is about: the request, the package sales,
  /// or the refunds. A login with several countries gets alerts from each:
  /// when the alert names another of them, the app moves there first and
  /// that country's tabs open it.
  Future<void> _openPending() async {
    if (!mounted) return;
    final session = context.session;
    final pending = context.push.pending;
    final there = (pending?['country'] ?? pending?['countryCode']).str().toUpperCase();
    if (session.multiCountry && there.isNotEmpty && there != session.market.code && session.markets.any((m) => m.code == there)) {
      await switchCountry(context, there);
      return;
    }
    final data = context.push.takePending();
    if (data == null) return;
    final nav = Navigator.of(context);
    nav.popUntil((r) => r.isFirst);
    switch (data['type'].str()) {
      case 'package_sale':
        _openSales();
      case 'refund':
        _openRefunds();
      case 'money_request':
        _openRequests(0);
        final id = data['id'].str();
        if (id.isEmpty) return;
        try {
          final res = (await context.api.get('/finance/money-requests', query: {'status': 'waiting', 'limit': 100})).map;
          final row = res['requests'].list.map((r) => r.map).where((r) => r['id'].str() == id).firstOrNull;
          if (row != null && mounted) {
            await nav.push(MaterialPageRoute<void>(builder: (_) => RequestScreen(request: MoneyRequest(row))));
          }
        } catch (_) {
          /* the Requests tab is open; the list shows it */
        }
    }
  }

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    final desk = context.desk;
    return Scaffold(
      body: TabCrossfadeStack(
        index: _index,
        children: [
          HomeScreen(openRequests: _openRequests, openSales: _openSales, openRefunds: _openRefunds),
          RequestsScreen(tab: _requestsTab),
          MoreScreen(openSales: _openSales, openRefunds: _openRefunds),
        ],
      ),
      bottomNavigationBar: ListenableBuilder(
        listenable: desk,
        builder: (context, _) => _TabBar(
          index: _index,
          onTap: (i) => setState(() => _index = i),
          items: [
            (Icons.home_outlined, Icons.home_rounded, w.home, 0),
            (Icons.payments_outlined, Icons.payments_rounded, w.requests, desk.asked),
            (Icons.more_horiz_rounded, Icons.more_horiz_rounded, w.more, desk.salesWaiting + desk.refundsWaiting),
          ],
        ),
      ),
    );
  }
}

/// The brand's bottom bar, as on the technician and business apps: dark red,
/// the open tab on a Sanad red block, the others white. A tab with something
/// waiting carries its count on a white badge.
class _TabBar extends StatelessWidget {
  const _TabBar({required this.index, required this.onTap, required this.items});
  final int index;
  final ValueChanged<int> onTap;
  final List<(IconData, IconData, String, int)> items;

  @override
  Widget build(BuildContext context) {
    final w = context.w;
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: Jy.redDeep,
        border: Border(top: BorderSide(color: Color(0x28EFEFEF))),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(10, 8, 10, 8),
          child: Row(
            children: [
              for (var i = 0; i < items.length; i++) ...[
                if (i > 0) const SizedBox(width: 6),
                Expanded(child: _item(w.n, i)),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _item(String Function(Object?) n, int i) {
    final (icon, selectedIcon, label, count) = items[i];
    final selected = i == index;
    final color = selected ? Colors.white : Colors.white.withValues(alpha: 0.82);
    final radius = BorderRadius.circular(10);
    return Semantics(
      selected: selected,
      button: true,
      label: count > 0 ? '$label, ${n(count)}' : label,
      excludeSemantics: true,
      child: PressScale(
        child: AnimatedContainer(
          duration: Motion.of(Motion.tab),
          curve: Motion.easeOut,
          decoration: BoxDecoration(color: selected ? Jy.red : Colors.transparent, borderRadius: radius),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              borderRadius: radius,
              onTap: () => onTap(i),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 9),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Stack(
                      clipBehavior: Clip.none,
                      children: [
                        Icon(selected ? selectedIcon : icon, size: 22, color: color),
                        if (count > 0)
                          PositionedDirectional(
                            top: -6,
                            start: 14,
                            child: CountBadge(n(count), small: true, onRed: true),
                          ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 13, color: color, fontWeight: selected ? FontWeight.w700 : FontWeight.w500),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
