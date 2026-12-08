import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/journey.dart';
import '../../core/components/status_pill.dart';
import '../../core/constants/job_status_labels.dart';
import '../../core/constants/job_types.dart';
import '../../core/helper/job_location_display.dart';
import '../../core/helper/job_origin.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../main/main_frame.dart';
import 'dispatch_list.dart';
import 'job_filter_sheet.dart';
import 'job_list_query.dart';
import 'snapshot_panel.dart';

/// Job Management — mirrors clicks-interface pages/JobManagement/Jobs.jsx:
/// "Today's snapshot" counts (tap one to list the same jobs, tap again to
/// stop), the Filter menu, search, and one card per job with what the
/// website's table shows. Reloads on live job changes.
///
/// Design version 7 ("Journey"): the counts are one sideways row of chips
/// under the search ([JobCountChips]), and each job card shows where the job
/// is on its way ([JobCard]).
class JobsScreen extends StatefulWidget {
  const JobsScreen({super.key, this.initialSearch = ''});

  /// From `/jobs?search=...` (e.g. a business's "View jobs"): the search,
  /// with no other filter (a link's address wins over the last visit).
  final String initialSearch;

  /// Opens Jobs listing what a Home count counted: one job status (any day,
  /// as "Jobs right now" counts them) or one snapshot card ([kpi], e.g.
  /// `unpaid`). Every other filter and the search are cleared.
  static void openFiltered({String status = '', String? kpi}) {
    _JobsListMemory.filters =
        status.isEmpty ? JobFilters.empty : JobFilters(status: status);
    _JobsListMemory.kpi = status.isEmpty ? kpi : null;
    _JobsListMemory.search = '';
    openMenuPage(Routes.jobs);
  }

  @override
  State<JobsScreen> createState() => _JobsScreenState();
}

/// The list's filters for this session, so coming back to Jobs finds them
/// as left (the website keeps them in sessionStorage).
class _JobsListMemory {
  static JobFilters filters = JobFilters.empty;
  static String? kpi;
  static String search = '';
}

class _JobsScreenState extends State<JobsScreen> {
  late JobFilters _filters;
  String? _kpi;
  late String _search;

  late final DispatchListController _list;
  JobStats? _stats;
  int _statsGen = 0;

  @override
  void initState() {
    super.initState();
    if (widget.initialSearch.trim().isNotEmpty) {
      _filters = JobFilters.empty;
      _kpi = null;
      _search = widget.initialSearch.trim();
    } else {
      _filters = _JobsListMemory.filters;
      _kpi = _JobsListMemory.kpi;
      _search = _JobsListMemory.search;
    }
    _list = DispatchListController(
      endpoint: EndPoints.jobs,
      limit: 20,
      query: _listQuery(),
    );
    _reloadAll();
  }

  @override
  void dispose() {
    _list.dispose();
    super.dispose();
  }

  Map<String, String> _listQuery() =>
      jobListQuery(search: _search, filters: _filters, kpi: _kpi);

  void _remember() {
    _JobsListMemory.filters = _filters;
    _JobsListMemory.kpi = _kpi;
    _JobsListMemory.search = _search;
  }

  Future<void> _reloadAll() => Future.wait([_list.refresh(), _loadStats()]);

  Future<void> _loadStats() async {
    final gen = ++_statsGen;
    await DioHelper.getWithMemory(
      url: '${EndPoints.jobs}/stats',
      query: jobStatsQuery(search: _search, filters: _filters),
      onData: (data) {
        if (gen != _statsGen || !mounted || data is! Map) return;
        setState(() => _stats = JobStats(Map<String, dynamic>.from(data)));
      },
    );
  }

  void _onSearch(String value) {
    _search = value.trim();
    _remember();
    _list.setQuery(_listQuery());
    _loadStats();
  }

  /// Tapping a card lists what it counted; tapping it again stops.
  void _onCard(String kpi) {
    setState(() {
      _kpi = _kpi == kpi ? null : kpi;
      _filters = _filters.copyWith(status: '');
    });
    _remember();
    _list.setQuery(_listQuery());
  }

  /// "All": lets go of the chosen card.
  void _onAll() {
    final kpi = _kpi;
    if (kpi != null) _onCard(kpi);
  }

  /// "Clear": every filter and the chosen card go (the search stays).
  void _clearFilters() {
    setState(() {
      _filters = JobFilters.empty;
      _kpi = null;
    });
    _remember();
    _list.setQuery(_listQuery());
    _loadStats();
  }

  /// Apply or Clear in the Filter menu: the card is let go, as on the website.
  void _setFilters(JobFilters next) {
    setState(() {
      _filters = next;
      _kpi = null;
    });
    _remember();
    _list.setQuery(_listQuery());
    _loadStats();
  }

  Future<void> _openFilter() async {
    final next = await showJobFilterSheet(context, _filters);
    if (next != null && mounted) _setFilters(next);
  }

  List<SnapshotSection> _sections(JobStats s, bool scoped) {
    String hint(String text) =>
        scoped
            ? '${text[0].toUpperCase()}${text.substring(1)}'
            : 'Today: $text';
    SnapshotTone warnIf(int n) =>
        n > 0 ? SnapshotTone.warn : SnapshotTone.plain;
    SnapshotTone accentIf(int n) =>
        n > 0 ? SnapshotTone.accent : SnapshotTone.plain;
    return [
      SnapshotSection(scoped ? 'In selected dates' : 'Today (Qatar)', [
        SnapshotCard(
          kpi: 'createdToday',
          label: scoped ? 'Created' : 'Created today',
          hint:
              scoped
                  ? 'Jobs created in the selected dates'
                  : 'Opened today by created time (Qatar)',
          value: formatCount(s.createdOrScheduled),
        ),
        SnapshotCard(
          kpi: 'completedToday',
          label: scoped ? 'Completed' : 'Completed today',
          hint:
              scoped
                  ? 'Jobs completed in the selected dates (completion time)'
                  : 'Finished today by completion time (Qatar)',
          value: formatCount(s.count('completedToday')),
          trend: scoped ? null : s.trend('completedJobsPct'),
        ),
        SnapshotCard(
          kpi: 'cancelledToday',
          label: scoped ? 'Cancelled' : 'Cancelled today',
          hint:
              scoped
                  ? 'Jobs cancelled in the selected dates (cancel time)'
                  : 'Cancelled today by cancel time (Qatar)',
          value: formatCount(s.cancelledToday),
        ),
        SnapshotCard(
          kpi: 'unpaid',
          label: 'Unpaid',
          hint: hint('not paid yet (not cancelled)'),
          value: formatCount(s.count('unpaid')),
          tone: warnIf(s.count('unpaid')),
        ),
        // The website shows revenue to full admins only.
        if (AdminRoles.currentIsFullAdmin)
          SnapshotCard(
            kpi: 'revenueToday',
            label: scoped ? 'Revenue' : 'Revenue today',
            hint:
                scoped
                    ? 'Job prices of jobs completed in the selected dates, '
                        'without parts or repairs'
                    : 'Job prices of jobs completed today, without parts '
                        'or repairs',
            value: formatQar(s.revenueToday),
            trend: scoped ? null : s.trend('earningsPct'),
            tone: SnapshotTone.revenue,
          ),
      ]),
      SnapshotSection(
        scoped ? 'By status, in selected dates' : 'Today by status',
        [
          SnapshotCard(
            kpi: 'open',
            label: 'Open',
            hint: hint('not completed or cancelled'),
            value: formatCount(s.count('open')),
          ),
          SnapshotCard(
            kpi: 'pending',
            label: 'Pending',
            hint: hint('waiting for a technician'),
            value: formatCount(s.count('pending')),
            tone: warnIf(s.count('pending')),
          ),
          SnapshotCard(
            kpi: 'assigned',
            label: JobStatusLabels.labelFor('assigned'),
            hint: hint('assigned, not yet accepted'),
            value: formatCount(s.count('assigned')),
          ),
          SnapshotCard(
            kpi: 'accepted',
            label: JobStatusLabels.labelFor('accepted'),
            hint: hint('accepted by the technician'),
            value: formatCount(s.count('accepted')),
          ),
          SnapshotCard(
            kpi: 'en_route',
            label: JobStatusLabels.labelFor('en_route'),
            hint: hint('technician on the way'),
            value: formatCount(s.count('enRoute')),
            tone: SnapshotTone.info,
          ),
          SnapshotCard(
            kpi: 'arrived',
            label: JobStatusLabels.labelFor('arrived'),
            hint: hint('technician on site'),
            value: formatCount(s.count('arrived')),
            tone: SnapshotTone.info,
          ),
          SnapshotCard(
            kpi: 'in_progress',
            label: JobStatusLabels.labelFor('in_progress'),
            hint: hint('work started'),
            value: formatCount(s.count('inProgress')),
            tone: SnapshotTone.info,
          ),
          SnapshotCard(
            kpi: 'on_hold',
            label: 'On hold',
            hint: hint('paused on site (not workshop)'),
            value: formatCount(s.count('onHold')),
            tone: warnIf(s.count('onHold')),
          ),
          SnapshotCard(
            kpi: 'at_garage',
            label: 'At garage',
            hint: hint('vehicle at the workshop'),
            value: formatCount(s.count('atGarage')),
            tone: accentIf(s.count('atGarage')),
          ),
          SnapshotCard(
            kpi: 'returning',
            label: 'Returning',
            hint: hint('ready for drop-off'),
            value: formatCount(s.count('returning')),
            tone: accentIf(s.count('returning')),
          ),
        ],
      ),
    ];
  }

  /// The counts as chips: "All", every snapshot card in [_sections]' order,
  /// and "Clear" while a card or the Filter menu is on.
  Widget _countChips() {
    final stats = _stats;
    final scoped = stats?.scopedByDate ?? _filters.hasDates;
    return JobCountChips(
      cards: [
        for (final section in _sections(stats ?? const JobStats({}), scoped))
          ...section.cards,
      ],
      activeKpi: _kpi,
      // The counts cover today (or the chosen dates), not the whole list.
      scopeLabel: scoped ? 'Counts in chosen dates' : 'Counts for today',
      loading: stats == null,
      onAll: _onAll,
      onTap: _onCard,
      onClear: _kpi != null || _filters.activeCount > 0 ? _clearFilters : null,
    );
  }

  @override
  Widget build(BuildContext context) {
    // The page name and "Add New Lead" (the red + button) are drawn by the
    // frame's large header above this page.
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DispatchToolbar(
          search: AdminSearchField(
            hint: 'Name, phone or job ID',
            initialValue: _search,
            onChanged: _onSearch,
          ),
          filterCount: _filters.activeCount,
          onFilter: _openFilter,
          actions: [
            IconButton(
              tooltip: 'New job',
              style: IconButton.styleFrom(
                backgroundColor: AppColors.surface,
                fixedSize: const Size.square(48),
                minimumSize: const Size.square(48),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              onPressed: () => Navigator.of(context).pushNamed(Routes.jobNew),
              icon: const Icon(
                Icons.add_task,
                size: 22,
                color: AppColors.primary,
              ),
            ),
          ],
        ),
        Expanded(
          child: DispatchListView(
            controller: _list,
            topics: const {AdminTopic.jobs},
            onReload: _reloadAll,
            emptyMessage:
                _kpi != null || _filters.activeCount > 0
                    ? 'No jobs match. Clear the filters to see more.'
                    : 'No jobs found',
            // No floating button any more: only room to finish the scroll.
            bottomPadding: 24,
            header: _countChips(),
            cardBuilder: (context, job) => JobCard(job: job, kpi: _kpi),
          ),
        ),
      ],
    );
  }
}

String technicianNameOf(Map<String, dynamic> job) {
  final t = job['assignedTechnician'];
  if (t is Map) {
    final name = '${t['firstName'] ?? ''} ${t['lastName'] ?? ''}'.trim();
    if (name.isNotEmpty) return name;
  }
  return (job['legacyTechnicianName'] ?? '').toString().trim();
}

String vehicleOf(Map<String, dynamic> job) {
  final parts = [
    job['vehicleMake'],
    job['vehicleModel'],
    job['vehicleYear'],
  ].where((p) => p != null && p.toString().trim().isNotEmpty).join(' ');
  final plate = (job['licensePlate'] ?? '').toString().trim();
  return [
    parts,
    if (plate.isNotEmpty) plate,
  ].where((s) => s.isNotEmpty).join(' · ');
}

/// Sends the job's details on WhatsApp, as the website's "Share".
Future<void> shareJobOnWhatsApp(
  BuildContext context,
  Map<String, dynamic> job,
) async {
  final text = jobShareText(
    job,
    location: formatJobLocationDisplay(job),
    mapsLink: buildJobMapsLink(job) ?? '',
    vehicle: [
      job['vehicleMake'],
      job['vehicleModel'],
      job['vehicleYear'],
    ].where((p) => p != null && p.toString().trim().isNotEmpty).join(' '),
  );
  final ok = await launchUrl(
    Uri.parse('https://wa.me/?text=${Uri.encodeComponent(text)}'),
    mode: LaunchMode.externalApplication,
  );
  if (!ok && context.mounted) {
    showToast(context, 'WhatsApp did not open', error: true);
  }
}

/// One job, with what the website's table shows: ID, client (with business
/// or technician tag and the hold reason), the time the tapped card counted
/// it by, place, source, technician, price, status and payment.
///
/// Design version 7 ("Journey"): "#id · type" and the time in grey, the
/// client's name large, the tags and hold reason, the job's progress bar
/// with "Assigned · Khalid Hassan" and "2 of 6" under it, the car and place
/// lines, then payment, source and the price under a thin line. The whole
/// card opens the job; Share and Edit are on the job's page.
class JobCard extends StatelessWidget {
  const JobCard({super.key, required this.job, this.kpi});
  final Map<String, dynamic> job;

  /// The tapped count card, which decides the "when" time.
  final String? kpi;

  @override
  Widget build(BuildContext context) {
    String s(String k) => (job[k] ?? '').toString().trim();
    final id = (job['_id'] ?? job['id'] ?? '').toString();
    final status = s('job_status').isNotEmpty ? s('job_status') : s('status');
    final techRef = job['assignedTechnician'];
    final techId =
        techRef is Map ? (techRef['_id'] ?? techRef['id'])?.toString() : null;
    final fee = inspectionFeeTag(job);
    final when = jobWhen(job, kpi);
    final at = QatarDate.parse(when.at);
    final scheduled = QatarDate.parse(job['dateTime']);
    final place = s('location_label');
    final where = formatJobLocationDisplay(job);
    final pay = s('payment_status');
    final business = isBusinessPortalJob(job);
    final byTech = isTechnicianCreatedJob(job);
    final source = formatJobSourceLabel(job);
    final showPay = pay.isNotEmpty && status != 'cancelled';

    // "Customer App", with the tapped card's label and the scheduled day
    // when they apply (as the website's "when" cell). The time is on top.
    final meta = [
      if (source.isNotEmpty && source != '—') source,
      if (when.label != null) when.label!,
      if (when.showScheduled && scheduled != null)
        'Scheduled ${DateFormat('d MMM y').format(scheduled)}',
    ].join(' · ');
    final grey = AdminTypography.caption.copyWith(
      fontSize: 13,
      height: 1.3,
      color: AppColors.greyText,
    );

    return JourneyCard(
      padding: const EdgeInsets.fromLTRB(15, 13, 15, 14),
      onTap:
          id.isEmpty
              ? null
              : () => Navigator.of(context).pushNamed(Routes.jobDetailPath(id)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  [
                    jobDisplayId(job),
                    jobTypeLabel(job['jobType']?.toString()),
                  ].where((v) => v.isNotEmpty).join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: grey,
                ),
              ),
              if (at != null) ...[
                const SizedBox(width: 8),
                Text(_cardTime(at), style: grey),
              ],
            ],
          ),
          const SizedBox(height: 4),
          Text(
            s('clientName').isEmpty ? 'Customer' : s('clientName'),
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: AdminTypography.body.copyWith(
              fontSize: 18,
              height: 1.25,
              fontWeight: FontWeight.w700,
              color: _ink,
            ),
          ),
          if (business || byTech || fee != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  if (fee != null)
                    TagChip(
                      fee.label,
                      color:
                          fee.alert
                              ? AppColors.danger
                              : const Color(0xFFB54708),
                    ),
                  if (business)
                    TagChip(
                      s('businessName').isEmpty
                          ? 'Business'
                          : s('businessName'),
                      color: const Color(0xFF175CD3),
                    ),
                  if (byTech)
                    TagChip(
                      s('createdByTechnicianName').isEmpty
                          ? 'Technician'
                          : s('createdByTechnicianName'),
                      color: const Color(0xFF5925DC),
                    ),
                ],
              ),
            ),
          if (status == 'on_hold' && s('hold_reason').isNotEmpty)
            InfoLine(
              Icons.pause_circle_outline,
              holdReasonLine(s('hold_reason')),
              color: const Color(0xFFB54708),
              bold: true,
            ),
          _JourneyStage(
            journey: JobJourney.of(job),
            technician: technicianNameOf(job),
            technicianId: techId,
          ),
          InfoLine(Icons.directions_car_outlined, vehicleOf(job)),
          InfoLine(
            Icons.place_outlined,
            [place, where].where((v) => v.isNotEmpty).join(' · '),
          ),
          Container(
            margin: const EdgeInsets.only(top: 11),
            padding: const EdgeInsets.only(top: 11),
            decoration: const BoxDecoration(
              border: Border(top: BorderSide(color: _footerLine)),
            ),
            child: Row(
              children: [
                if (showPay) ...[
                  pay == 'paid'
                      ? const StatusPill(label: 'Paid', status: 'paid')
                      : const StatusPill(label: 'Unpaid', status: 'unpaid'),
                  const SizedBox(width: 8),
                ],
                Expanded(
                  child: Text(
                    meta,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: AdminTypography.body.copyWith(
                      fontSize: 13.5,
                      height: 1.35,
                      color: AppColors.greyText,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  job['price'] == null ? '—' : formatQar(job['price']),
                  style: AdminTypography.body.copyWith(
                    fontSize: 13.5,
                    height: 1.3,
                    fontWeight: FontWeight.w600,
                    color: _ink,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The job's progress bar, and under it "status · technician" in the
/// bar's colour with "2 of 6" in grey at the right ("No Technician" in red
/// while the job waits for one). The technician's name opens their page:
/// its touch area reaches up over the bar, so it is 44 tall without
/// spreading the lines apart.
class _JourneyStage extends StatelessWidget {
  const _JourneyStage({
    required this.journey,
    required this.technician,
    this.technicianId,
  });

  final JobJourney journey;
  final String technician;
  final String? technicianId;

  /// 10 above the bar; the bar is 6 tall and the words sit 7 under it.
  static const double _barTop = 10;
  static const EdgeInsets _words = EdgeInsets.only(
    top: _barTop + 6 + 7,
    bottom: 4,
  );

  @override
  Widget build(BuildContext context) {
    final j = journey;
    final cancelled = j.state == JourneyState.cancelled;
    final style = AdminTypography.body.copyWith(
      fontSize: 13.5,
      height: 1.3,
      fontWeight: FontWeight.w500,
      color: j.ink,
    );
    final id = technicianId ?? '';
    Widget tech = Padding(
      padding: _words,
      child: Text(
        technician.isEmpty ? 'No Technician' : technician,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style:
            technician.isEmpty && !cancelled
                ? style.copyWith(color: AppColors.primary)
                : style,
      ),
    );
    if (technician.isNotEmpty && id.isNotEmpty) {
      tech = Semantics(
        button: true,
        child: InkWell(
          onTap: () => Navigator.of(context).pushNamed('/technicians/$id'),
          borderRadius: BorderRadius.circular(8),
          child: ConstrainedBox(
            constraints: const BoxConstraints(minWidth: 44),
            child: tech,
          ),
        ),
      );
    }
    return Stack(
      children: [
        Positioned(
          left: 0,
          right: 0,
          top: _barTop,
          child: JourneyBar(journey: j),
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: _words,
              child: Text('${j.label} · ', style: style),
            ),
            Expanded(
              child: Align(
                alignment: AlignmentDirectional.centerStart,
                child: tech,
              ),
            ),
            if (!cancelled)
              Padding(
                padding: _words.copyWith(left: 8),
                child: Text(
                  j.stepText,
                  style: style.copyWith(
                    fontWeight: FontWeight.w400,
                    color: AppColors.greyText,
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

/// Dark words on a white card (names, the price).
const Color _ink = Color(0xFF111827);

/// The thin line above a job card's payment and price.
const Color _footerLine = Color(0xFFF0F1F3);

/// "7:49 PM" today, "2 Dec, 7:49 PM" this year, else with the year.
String _cardTime(DateTime at) {
  final now = DateTime.now();
  if (at.year == now.year && at.month == now.month && at.day == now.day) {
    return DateFormat('h:mm a').format(at);
  }
  if (at.year == now.year) return DateFormat('d MMM, h:mm a').format(at);
  return QatarDate.formatDateTime(at);
}

/// The counts over the job list (design version 7), one sideways row of
/// chips: "All" (no card chosen), one chip per snapshot card ("Created
/// today 3", "Unpaid 0", "Open 2", …) and "Clear" while a card or the
/// Filter menu is on. The chosen chip is red; tapping it again lets it go.
/// A long press tells what a chip counts. While the counts load, the chips
/// show their names only.
class JobCountChips extends StatefulWidget {
  const JobCountChips({
    super.key,
    required this.cards,
    required this.activeKpi,
    required this.onAll,
    required this.onTap,
    this.onClear,
    this.loading = false,
    this.scopeLabel,
  });

  final List<SnapshotCard> cards;

  /// Grey words between "All" and the counts: the span they cover.
  final String? scopeLabel;
  final String? activeKpi;
  final VoidCallback onAll;
  final ValueChanged<String> onTap;

  /// Shown as "Clear" when a card or a filter is on.
  final VoidCallback? onClear;

  /// No counts yet.
  final bool loading;

  @override
  State<JobCountChips> createState() => _JobCountChipsState();
}

class _JobCountChipsState extends State<JobCountChips> {
  final _chosen = GlobalKey();

  @override
  void initState() {
    super.initState();
    // Opened on a card (a Home count): bring its chip into view.
    if (widget.activeKpi != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        final chip = _chosen.currentContext;
        if (!mounted || chip == null) return;
        Scrollable.ensureVisible(
          chip,
          alignmentPolicy: ScrollPositionAlignmentPolicy.keepVisibleAtEnd,
        );
      });
    }
  }

  static String _hint(SnapshotCard card) {
    final trend = card.trend;
    return [
      card.hint,
      if (trend != null) '${trend >= 0 ? '+' : ''}$trend% vs yesterday',
    ].where((s) => s.isNotEmpty).join(' · ');
  }

  @override
  Widget build(BuildContext context) {
    final active = widget.activeKpi;
    final onClear = widget.onClear;
    return Padding(
      // A chip is 34 tall in a 48 touch band, so 7 of the band shows as
      // space above and below it. Seen: 12 under the search row (which
      // keeps 4 under itself) and 14 to the first card (the drawing's 2
      // under the chips and 12 above a card).
      padding: const EdgeInsets.only(top: 1, bottom: 7),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        child: Row(
          children: [
            _CountChip(
              label: 'All',
              selected: active == null,
              onPressed: widget.onAll,
            ),
            if ((widget.scopeLabel ?? '').isNotEmpty) ...[
              const SizedBox(width: 12),
              Text(
                widget.scopeLabel!,
                style: AdminTypography.body.copyWith(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppColors.greyText,
                ),
              ),
              const SizedBox(width: 4),
            ],
            for (final card in widget.cards) ...[
              const SizedBox(width: 8),
              _CountChip(
                key: card.kpi == active ? _chosen : null,
                label:
                    widget.loading ? card.label : '${card.label} ${card.value}',
                hint: _hint(card),
                selected: card.kpi == active,
                onPressed: () => widget.onTap(card.kpi),
              ),
            ],
            if (onClear != null) ...[
              const SizedBox(width: 8),
              _CountChip(
                label: 'Clear',
                icon: Icons.filter_alt_off_outlined,
                onPressed: onClear,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// One chip: 34 tall, fully round, white with dark words; red with white
/// words when chosen. Its touch area is 48 tall.
class _CountChip extends StatelessWidget {
  const _CountChip({
    super.key,
    required this.label,
    required this.onPressed,
    this.selected,
    this.hint = '',
    this.icon,
  });

  final String label;
  final VoidCallback onPressed;

  /// Null for a chip that is not a choice ("Clear").
  final bool? selected;
  final String hint;
  final IconData? icon;

  static const Color _chipInk = Color(0xFF374151);

  @override
  Widget build(BuildContext context) {
    final on = selected ?? false;
    final style = TextButton.styleFrom(
      backgroundColor: on ? AppColors.primary : AppColors.surface,
      foregroundColor: on ? Colors.white : _chipInk,
      minimumSize: const Size(0, 34),
      padding: const EdgeInsets.symmetric(horizontal: 13),
      shape: const StadiumBorder(),
      tapTargetSize: MaterialTapTargetSize.padded,
      visualDensity: VisualDensity.standard,
      textStyle: AdminTypography.body.copyWith(
        fontSize: 14,
        height: 1.2,
        fontWeight: FontWeight.w500,
      ),
    );
    final text = Semantics(selected: selected, child: Text(label, maxLines: 1));
    Widget chip =
        icon == null
            ? TextButton(onPressed: onPressed, style: style, child: text)
            : TextButton.icon(
              onPressed: onPressed,
              style: style,
              icon: Icon(icon, size: 17),
              label: text,
            );
    if (hint.isNotEmpty) chip = Tooltip(message: hint, child: chip);
    return chip;
  }
}
