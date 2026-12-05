import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/format.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import 'alerts.dart';
import 'map.dart';
import 'money.dart';
import 'more.dart';
import 'overview.dart';
import 'summary.dart';

/// The five tabs. Each tab keeps its own back stack, so going to Alerts and
/// back leaves Overview where it was.
class Shell extends StatefulWidget {
  const Shell({super.key});

  static ShellState of(BuildContext context) => context.findAncestorStateOfType<ShellState>()!;

  @override
  State<Shell> createState() => ShellState();
}

class ShellState extends State<Shell> {
  int index = 0;
  final _keys = List.generate(5, (_) => GlobalKey<NavigatorState>());
  final pressing = ValueNotifier<int>(0);
  Timer? _timer;
  StreamSubscription? _taps;

  @override
  void initState() {
    super.initState();
    _count();
    _timer = Timer.periodic(const Duration(seconds: 60), (_) => _count());
    _taps = context.push.taps.listen(_opened);
    final push = context.push;
    if (push.available && push.deviceId != null) push.register();
  }

  Future<void> _count() async {
    try {
      final res = await context.api.get('/super/insights/alerts');
      final c = res.map['counts'].map;
      pressing.value = asInt(c['urgent']) + asInt(c['warning']);
    } catch (_) {}
  }

  void _opened(Json data) {
    if (data['type'] == 'summary') {
      go(1);
      _keys[1].currentState?.push(MaterialPageRoute(builder: (_) => const SummaryScreen()));
    } else {
      go(1);
    }
  }

  void go(int tab) {
    if (tab == index) {
      _keys[tab].currentState?.popUntil((r) => r.isFirst);
    } else {
      HapticFeedback.selectionClick();
      setState(() => index = tab);
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _taps?.cancel();
    pressing.dispose();
    super.dispose();
  }

  static const _roots = <Widget>[OverviewScreen(), AlertsScreen(), MapScreen(), MoneyScreen(), MoreScreen()];

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        final nav = _keys[index].currentState;
        if (nav != null && nav.canPop()) {
          nav.pop();
        } else if (index != 0) {
          setState(() => index = 0);
        } else {
          SystemNavigator.pop();
        }
      },
      child: Scaffold(
        // The pages run under the bar, so the round Map button sits over them.
        extendBody: true,
        backgroundColor: Colors.white,
        body: IndexedStack(
          index: index,
          children: [
            for (var i = 0; i < 5; i++)
              Navigator(
                key: _keys[i],
                onGenerateRoute: (_) => MaterialPageRoute(builder: (_) => _roots[i]),
              ),
          ],
        ),
        bottomNavigationBar: ValueListenableBuilder<int>(
          valueListenable: pressing,
          builder: (_, n, _) => _Tabs(index: index, alerts: n, onTap: go),
        ),
      ),
    );
  }
}

class _Tabs extends StatelessWidget {
  const _Tabs({required this.index, required this.alerts, required this.onTap});
  final int index;
  final int alerts;
  final ValueChanged<int> onTap;

  static const _items = [
    (Icons.space_dashboard_outlined, Icons.space_dashboard_rounded, 'Overview'),
    (Icons.warning_amber_rounded, Icons.warning_rounded, 'Alerts'),
    (Icons.map_outlined, Icons.map_rounded, 'Map'),
    (Icons.payments_outlined, Icons.payments_rounded, 'Money'),
    (Icons.grid_view_outlined, Icons.grid_view_rounded, 'More'),
  ];

  /// How far the round Map button rises above the bar.
  static const _rise = 34.0;

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.paddingOf(context).bottom;
    const bar = 66.0;
    return SizedBox(
      height: _rise + bar + bottom,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            height: bar + bottom,
            child: Container(
              decoration: const BoxDecoration(
                color: Colors.white,
                boxShadow: [
                  BoxShadow(color: Color(0xFFE9EBEE), offset: Offset(0, -1)),
                  BoxShadow(color: Color(0x12101828), blurRadius: 28, offset: Offset(0, -12)),
                ],
              ),
              padding: EdgeInsets.only(bottom: bottom, left: 6, right: 6),
              child: Row(
                children: [
                  for (var i = 0; i < _items.length; i++)
                    Expanded(
                      child: Semantics(
                        selected: i == index,
                        button: true,
                        label: i == 1 && alerts > 0 ? 'Alerts, $alerts need attention' : _items[i].$3,
                        excludeSemantics: true,
                        child: InkResponse(
                          onTap: () => onTap(i),
                          radius: 34,
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.end,
                            children: [
                              if (i == 2)
                                const SizedBox(height: 28)
                              else
                                Stack(
                                  clipBehavior: Clip.none,
                                  children: [
                                    Icon(i == index ? _items[i].$2 : _items[i].$1, size: 26, color: i == index ? Hq.red : const Color(0xFF6B7280)),
                                    if (i == 1 && alerts > 0)
                                      Positioned(
                                        left: 15,
                                        top: -5,
                                        child: Container(
                                          constraints: const BoxConstraints(minWidth: 19),
                                          height: 19,
                                          padding: const EdgeInsets.symmetric(horizontal: 5),
                                          alignment: Alignment.center,
                                          decoration: BoxDecoration(
                                            color: Hq.bad,
                                            borderRadius: BorderRadius.circular(10),
                                            border: Border.all(color: Colors.white, width: 2),
                                          ),
                                          child: Text(
                                            alerts > 99 ? '99+' : '$alerts',
                                            style: const TextStyle(color: Colors.white, fontSize: 11, height: 1.1, fontWeight: FontWeight.w600),
                                          ),
                                        ),
                                      ),
                                  ],
                                ),
                              const SizedBox(height: 3),
                              Text(
                                _items[i].$3,
                                maxLines: 1,
                                style: TextStyle(
                                  fontSize: 12,
                                  height: 1.3,
                                  fontWeight: i == index ? FontWeight.w600 : FontWeight.w500,
                                  color: i == index ? Hq.red : const Color(0xFF6B7280),
                                ),
                              ),
                              const SizedBox(height: 10),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
          // The raised round Map button, in the middle.
          Positioned(
            top: 6,
            left: 0,
            right: 0,
            child: Center(
              child: GestureDetector(
                onTap: () => onTap(2),
                child: Container(
                  width: 62,
                  height: 62,
                  decoration: const BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: Hq.fabGradient,
                    boxShadow: [
                      BoxShadow(color: Color(0x61981F1F), blurRadius: 22, offset: Offset(0, 10), spreadRadius: 4),
                      BoxShadow(color: Colors.white, spreadRadius: 6),
                    ],
                  ),
                  child: Icon(index == 2 ? Icons.map_rounded : Icons.map_outlined, color: Colors.white, size: 28),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Used by screens that want the group's alert count without asking again.
int pressingNow(BuildContext context) => Shell.of(context).pressing.value;

String countLabel(int n, String one, [String? many]) => '${F.num(n)} ${n == 1 ? one : (many ?? '${one}s')}';
