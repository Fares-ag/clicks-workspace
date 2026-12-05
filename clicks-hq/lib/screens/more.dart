import 'package:flutter/material.dart';

import '../core/config.dart';
import '../core/format.dart';
import '../core/live.dart';
import '../core/scope.dart';
import '../core/theme.dart';
import '../widgets/mark.dart';
import '../widgets/ui.dart';
import 'countries.dart';
import 'customers.dart';
import 'office.dart';
import 'ops.dart';
import 'people.dart';
import 'search.dart';
import 'settings.dart';
import 'summary.dart';
import 'tasks.dart';

/// Everything that is not one of the four main tabs, in groups.
class MoreScreen extends StatelessWidget {
  const MoreScreen({super.key});

  void _open(BuildContext context, Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  @override
  Widget build(BuildContext context) {
    final user = AppScope.of(context).session.user;
    return HqPage(
      title: 'More',
      actions: [IconBox(icon: Icons.search_rounded, label: 'Search every country', onTap: () => _open(context, const SearchScreen()))],
      children: [
        if (user != null) InHeader(_Who(name: user.name)),
        const _TaskStrip(),
        const SectionLabel('The business'),
        _List(
          items: [
            _Item(Icons.insights_rounded, 'Operations', 'Flow, hours, quality', () => _open(context, const OperationsScreen())),
            _Item(Icons.groups_2_outlined, 'Customers', 'Sign-ups, packages, leads', () => _open(context, const CustomersScreen())),
            _Item(Icons.public_rounded, 'Countries', 'Open, today, checklists', () => _open(context, const CountriesScreen())),
            _Item(Icons.wb_twilight_rounded, 'Morning summary', 'Yesterday everywhere', () => _open(context, const SummaryScreen())),
          ],
        ),
        const SectionLabel('Head office'),
        _List(
          items: [
            _Item(Icons.checklist_rounded, 'Tasks', 'Shared with the website', () => _open(context, const TasksScreen())),
            _Item(Icons.campaign_outlined, 'Announcements', 'To country staff', () => _open(context, const AnnouncementsScreen())),
            _Item(Icons.badge_outlined, 'People', 'Access, on and off', () => _open(context, const PeopleScreen())),
            _Item(Icons.manage_history_rounded, 'Activity', 'Sensitive actions', () => _open(context, const ActivityScreen())),
          ],
        ),
        const SectionLabel('Systems'),
        _List(
          items: [
            _Item(Icons.monitor_heart_outlined, 'Health', 'Mail, pushes, payments', () => _open(context, const HealthScreen())),
            _Item(Icons.connected_tv_rounded, 'Wall remote', 'Point the wall screen', () => _open(context, const WallRemoteScreen())),
            _Item(Icons.settings_outlined, 'Settings', 'Phone, alerts, budget', () => _open(context, const SettingsScreen())),
            _Item(Icons.open_in_browser_rounded, 'Website', 'super.clicks.qa', () => openOutside(context, Config.headOfficeWebsite)),
          ],
        ),
        const SizedBox(height: 10),
        const Center(child: HqMark(size: 34)),
        Center(
          child: Text('${Config.appName} ${Config.appVersion}', style: const TextStyle(fontSize: 12.5, color: Hq.faint)),
        ),
      ],
    );
  }
}

/// The signed-in person, in the red header.
class _Who extends StatelessWidget {
  const _Who({required this.name});
  final String name;
  @override
  Widget build(BuildContext context) {
    final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
    final letters = parts.isEmpty ? '?' : (parts.first[0] + (parts.length > 1 ? parts.last[0] : '')).toUpperCase();
    return Row(
      children: [
        Container(
          width: 52,
          height: 52,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            boxShadow: [BoxShadow(color: Colors.white.withValues(alpha: 0.25), spreadRadius: 3)],
          ),
          child: Text(
            letters,
            style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: Hq.red),
          ),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Text(
            name,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: Colors.white),
          ),
        ),
      ],
    );
  }
}

class _Item {
  const _Item(this.icon, this.title, this.sub, this.onTap);
  final IconData icon;
  final String title, sub;
  final VoidCallback onTap;
}

class _List extends StatelessWidget {
  const _List({required this.items});
  final List<_Item> items;
  @override
  Widget build(BuildContext context) => ListBox(
    plain: true,
    children: [
      for (var i = 0; i < items.length; i++)
        RowTile(
          lead: IconDot(items[i].icon, color: Hq.red, background: const Color(0xFFF2F3F5), size: 44),
          title: items[i].title,
          sub: items[i].sub,
          onTap: items[i].onTap,
          last: i == items.length - 1,
        ),
    ],
  );
}

/// Open and late tasks, at the top of More.
class _TaskStrip extends StatelessWidget {
  const _TaskStrip();
  @override
  Widget build(BuildContext context) {
    return Live(
      every: const Duration(minutes: 2),
      skeleton: const SizedBox.shrink(),
      load: (api) => api.get('/super/tasks', query: {'open': 1}),
      builder: (context, data, _) {
        final c = data.map['counts'].map;
        final open = asInt(c['open']), late = asInt(c['late']);
        final first = data.map['tasks'].list.map((t) => t.map).firstOrNull;
        return Box(
          color: late > 0 ? Hq.warnTint : null,
          padding: const EdgeInsets.fromLTRB(12, 12, 10, 12),
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const TasksScreen())),
          child: Row(
            children: [
              Container(
                width: 46,
                height: 46,
                alignment: Alignment.center,
                decoration: BoxDecoration(color: late > 0 ? Hq.warn : Hq.red, shape: BoxShape.circle),
                child: Text(
                  '$open',
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, fontSize: 20),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            open == 0 ? 'No open tasks' : 'Open tasks',
                            style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 16, height: 1.35),
                          ),
                        ),
                        if (late > 0) ...[
                          const SizedBox(width: 8),
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 1),
                            decoration: BoxDecoration(color: Hq.warn, borderRadius: BorderRadius.circular(10)),
                            child: Text(
                              '$late late',
                              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Colors.white, height: 1.5),
                            ),
                          ),
                        ],
                      ],
                    ),
                    if (first != null)
                      Text(
                        first['title'].str(),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13.5, height: 1.4, color: late > 0 ? Hq.warnInk : Hq.dim),
                      ),
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: late > 0 ? const Color(0xFFC2894E) : Hq.faint),
            ],
          ),
        );
      },
    );
  }
}
