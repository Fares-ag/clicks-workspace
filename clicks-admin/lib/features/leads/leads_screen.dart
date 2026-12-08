import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../jobs/dispatch_list.dart';
import '../jobs/snapshot_panel.dart';
import 'lead_filter_sheet.dart';
import 'lead_list_query.dart';

/// Leads — mirrors clicks-interface pages/LeadManagement/Leads.jsx: the
/// snapshot count cards (tap to list the same leads), the Filter menu,
/// search, and one card per lead. Reloads on live lead changes.
class LeadsScreen extends StatefulWidget {
  const LeadsScreen({super.key});

  @override
  State<LeadsScreen> createState() => _LeadsScreenState();
}

/// Kept for the session, as the website keeps it in sessionStorage.
class _LeadsListMemory {
  static LeadFilters filters = LeadFilters.empty;
  static String? kpi;
  static String search = '';
  static bool collapsed = false;
}

/// The website's lead badge colours: (text, background, border).
const leadBadgeColors = <String, (int, int, int)>{
  'new': (0xFF3538CD, 0xFFEEF4FF, 0xFFC7D7FE),
  'contacted': (0xFFF79009, 0xFFFEF4E6, 0xFFFECF85),
  'qualified': (0xFF0D6EFD, 0xFFE8F7FF, 0xFFB8E6FF),
  'converted': (0xFF12B76A, 0xFFECFDF5, 0xFFA6F4C5),
  'lost': (0xFF475467, 0xFFF2F4F7, 0xFFD0D5DD),
};

Widget leadStatusBadge(String status) => WebBadge.of(
  leadStatusLabels[status] ?? 'New',
  leadBadgeColors[status] ?? leadBadgeColors['new']!,
);

class _LeadsScreenState extends State<LeadsScreen> {
  LeadFilters _filters = _LeadsListMemory.filters;
  String? _kpi = _LeadsListMemory.kpi;
  String _search = _LeadsListMemory.search;

  late final DispatchListController _list = DispatchListController(
    endpoint: EndPoints.leads,
    limit: 20,
    query: _listQuery(),
  );
  LeadStats? _stats;
  DateTime? _statsAt;
  bool _statsRefreshing = false;
  int _statsGen = 0;

  @override
  void initState() {
    super.initState();
    _reloadAll();
  }

  @override
  void dispose() {
    _list.dispose();
    super.dispose();
  }

  Map<String, String> _listQuery() =>
      leadListQuery(search: _search, filters: _filters, kpi: _kpi);

  void _remember() {
    _LeadsListMemory.filters = _filters;
    _LeadsListMemory.kpi = _kpi;
    _LeadsListMemory.search = _search;
  }

  Future<void> _reloadAll() => Future.wait([_list.refresh(), _loadStats()]);

  Future<void> _loadStats() async {
    final gen = ++_statsGen;
    setState(() => _statsRefreshing = true);
    final res = await DioHelper.getWithMemory(
      url: '${EndPoints.leads}/stats',
      query: leadStatsQuery(search: _search, filters: _filters),
      onData: (data) {
        if (gen != _statsGen || !mounted || data is! Map) return;
        setState(() => _stats = LeadStats(Map<String, dynamic>.from(data)));
      },
    );
    if (gen != _statsGen || !mounted) return;
    setState(() {
      _statsRefreshing = false;
      if (DioHelper.isOk(res)) _statsAt = DateTime.now();
    });
  }

  void _onSearch(String value) {
    _search = value.trim();
    _remember();
    _list.setQuery(_listQuery());
    _loadStats();
  }

  void _onCard(String kpi) {
    setState(() {
      _kpi = _kpi == kpi ? null : kpi;
      _filters = _filters.copyWith(status: '');
    });
    _remember();
    _list.setQuery(_listQuery());
  }

  void _setFilters(LeadFilters next) {
    setState(() {
      _filters = next;
      _kpi = null;
    });
    _remember();
    _list.setQuery(_listQuery());
    _loadStats();
  }

  Future<void> _openFilter() async {
    final next = await showLeadFilterSheet(context, _filters);
    if (next != null && mounted) _setFilters(next);
  }

  Widget _snapshot() {
    final s = _stats ?? const LeadStats({});
    final scoped = _stats?.scopedByDate ?? _filters.hasDates;
    final byFilters = _stats?.scopedByFilters ?? false;
    SnapshotTone ifAny(int n, SnapshotTone t) => n > 0 ? t : SnapshotTone.plain;
    return SnapshotPanel(
      title: scoped ? 'Filtered snapshot' : 'Today’s snapshot',
      subtitle:
          scoped
              ? 'Today cards follow the selected dates. Live cards are open leads received in that range. Tap a card to list the same leads.'
              : byFilters
              ? 'Counts match your search and filters. Tap a card to list the same leads.'
              : 'Today cards use Qatar time. Live cards are open leads right now. Tap a card to list the same leads.',
      sections: [
        SnapshotSection(scoped ? 'In selected dates' : 'Today (Qatar)', [
          SnapshotCard(
            kpi: 'createdToday',
            label: scoped ? 'Received' : 'Created today',
            hint:
                scoped
                    ? 'Leads received in the selected dates'
                    : 'Opened today by received time (Qatar)',
            value: formatCount(s.count('createdToday')),
          ),
          SnapshotCard(
            kpi: 'convertedToday',
            label: scoped ? 'Converted' : 'Converted today',
            hint:
                scoped
                    ? 'Leads converted to jobs in the selected dates'
                    : 'Converted to a job today (Qatar)',
            value: formatCount(s.count('convertedToday')),
            tone: ifAny(s.count('convertedToday'), SnapshotTone.revenue),
          ),
          SnapshotCard(
            kpi: 'lostToday',
            label: scoped ? 'Lost' : 'Lost today',
            hint:
                scoped
                    ? 'Leads marked lost in the selected dates'
                    : 'Marked lost today (Qatar)',
            value: formatCount(s.count('lostToday')),
            tone: ifAny(s.count('lostToday'), SnapshotTone.warn),
          ),
        ]),
        SnapshotSection('Live pipeline', [
          SnapshotCard(
            kpi: 'open',
            label: 'Open',
            hint: 'New, contacted, and qualified — not converted or lost',
            value: formatCount(s.count('open')),
          ),
          SnapshotCard(
            kpi: 'new',
            label: 'New',
            hint: 'Not contacted yet',
            value: formatCount(s.count('new')),
            tone: ifAny(s.count('new'), SnapshotTone.warn),
          ),
          SnapshotCard(
            kpi: 'contacted',
            label: 'Contacted',
            hint: 'Reached, still in progress',
            value: formatCount(s.count('contacted')),
            tone: SnapshotTone.info,
          ),
          SnapshotCard(
            kpi: 'qualified',
            label: 'Qualified',
            hint: 'Ready to convert to a job',
            value: formatCount(s.count('qualified')),
            tone: SnapshotTone.info,
          ),
        ]),
      ],
      activeKpi: _kpi,
      loading: _stats == null,
      refreshing: _statsRefreshing,
      updatedAt: _statsAt,
      onTap: _onCard,
      onRefresh: _reloadAll,
      onClear:
          _kpi != null || _filters.activeCount > 0
              ? () => _setFilters(LeadFilters.empty)
              : null,
      collapsed: _LeadsListMemory.collapsed,
      onToggleCollapsed:
          () => setState(
            () => _LeadsListMemory.collapsed = !_LeadsListMemory.collapsed,
          ),
    );
  }

  @override
  Widget build(BuildContext context) {
    // "Add New Lead" is the red "+" in the page header (AdminShell): as a
    // floating button it covered the top card's buttons.
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DispatchToolbar(
          search: AdminSearchField(
            hint: 'Name, phone, inquiry, lead #…',
            initialValue: _search,
            onChanged: _onSearch,
          ),
          filterCount: _filters.activeCount,
          onFilter: _openFilter,
        ),
        Expanded(
          child: DispatchListView(
            controller: _list,
            topics: const {AdminTopic.leads},
            onReload: _reloadAll,
            emptyMessage:
                _kpi != null || _filters.activeCount > 0
                    ? 'No leads match. Clear the filters to see more.'
                    : 'No leads',
            header: _snapshot(),
            cardBuilder:
                (context, lead) =>
                    LeadCard(lead: lead, kpi: _kpi, onChanged: _reloadAll),
          ),
        ),
      ],
    );
  }
}

/// One lead, with the website's columns: Lead ID, customer, the time the
/// tapped card counted it by, inquiry, source, status, and Open/View + Edit.
class LeadCard extends StatelessWidget {
  const LeadCard({super.key, required this.lead, this.kpi, this.onChanged});
  final Map<String, dynamic> lead;
  final String? kpi;
  final VoidCallback? onChanged;

  @override
  Widget build(BuildContext context) {
    String s(String k) => (lead[k] ?? '').toString().trim();
    final id = s('lead_id').isNotEmpty ? s('lead_id') : s('_id');
    final status = s('status');
    final open = isOpenLeadStatus(status);
    final canEdit = open || status == 'lost';
    final when = leadWhen(lead, kpi);
    final source = lead['source'];
    final sourceName =
        source is Map
            ? (source['mainSourceName'] ?? '').toString()
            : (source ?? '').toString();
    final vehicle = [
      s('vehicleMake'),
      s('vehicleModel'),
      s('vehicleYear'),
    ].where((v) => v.isNotEmpty && v != 'null').join(' ');

    void openLead() async {
      await Navigator.of(context).pushNamed(Routes.leadDetailPath(id));
      onChanged?.call();
    }

    return DispatchCard(
      onTap: id.isEmpty ? null : openLead,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Lead ${shortRef(id)}',
                  style: AdminTypography.caption.copyWith(
                    fontWeight: FontWeight.w600,
                    color: AppColors.textMuted,
                  ),
                ),
              ),
              leadStatusBadge(status),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            s('clientName').isEmpty ? '—' : s('clientName'),
            style: AdminTypography.body.copyWith(fontWeight: FontWeight.w700),
            overflow: TextOverflow.ellipsis,
          ),
          Text(
            s('clientMobileNumber').isEmpty ? '—' : s('clientMobileNumber'),
            style: AdminTypography.caption.copyWith(color: AppColors.muted),
          ),
          if (s('inquiry').isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                s('inquiry'),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: AdminTypography.body,
              ),
            ),
          InfoLine(
            Icons.schedule,
            '${when.label ?? 'Received'} ${QatarDate.formatDateTime(when.at)}',
          ),
          InfoLine(
            Icons.call_split,
            'Source: ${sourceName.isEmpty ? '—' : sourceName}',
          ),
          InfoLine(Icons.directions_car_outlined, vehicle),
          if (s('service_request_id').isNotEmpty)
            const InfoLine(
              Icons.smartphone,
              'Booked in the app',
              color: AppColors.primary,
            ),
          if (s('businessName').isNotEmpty)
            InfoLine(Icons.business_outlined, s('businessName')),
          CardActions(
            children: [
              SmallAction(
                label: open ? 'Open' : 'View',
                icon: Icons.visibility_outlined,
                primary: open,
                onPressed: id.isEmpty ? null : openLead,
              ),
              if (canEdit && id.isNotEmpty)
                SmallAction(
                  label: 'Edit',
                  icon: Icons.edit_outlined,
                  onPressed: () async {
                    final saved = await Navigator.of(
                      context,
                    ).pushNamed(Routes.leadEditPath(id));
                    if (saved == true) onChanged?.call();
                  },
                ),
              if (s('clientMobileNumber').isNotEmpty)
                SmallAction(
                  label: 'Call',
                  icon: Icons.call,
                  onPressed: () => callNumber(context, s('clientMobileNumber')),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
