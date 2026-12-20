import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/auth/admin_roles.dart';
import '../../core/auth/staff_countries.dart';
import '../../core/components/journey.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../jobs/job_list_query.dart';
import '../jobs/jobs_screen.dart';
import '../main/main_frame.dart';
import 'dashboard_charts.dart';
import 'dashboard_data.dart';
import 'dashboard_widgets.dart';

/// How often the live parts (summary, technicians, unpaid) are read again
/// while the page is on screen (website: SUMMARY_POLL_MS).
const _pollEvery = Duration(seconds: 45);

/// Dashboard (Home): the live ops snapshot, in design version 7 ("Journey")
/// at the top: the SOS strip, "Jobs right now", the technicians online and
/// today's unpaid jobs; the website's lists and charts under them.
///
/// Every ops role sees it. Earnings, the earnings chart, Technician
/// Performance and Technician Rankings are for full admins only, as on the
/// website (the server refuses them to other roles).
class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen>
    with WidgetsBindingObserver {
  late final bool _isFullAdmin = AdminRoles.currentIsFullAdmin;

  DashboardSummary? _summary;
  String? _summaryError;
  bool _summaryLoading = true;

  /// Online / On Job technicians; null until the first answer.
  List<LiveTechnician>? _techs;
  bool _techsFailed = false;

  /// Today's figures (GET /jobs/stats, the Jobs page's chips): created,
  /// completed and cancelled today, and unpaid; null until they arrive.
  JobStats? _today;

  String _earningsTf = '30days';
  List<ChartPoint>? _earnings;
  bool _earningsBusy = false;

  String _jobsTf = '30days';
  List<ChartPoint>? _jobs;
  bool _jobsBusy = false;

  List<TechPerformanceRow>? _perf;

  DateTime _date = DateTime.now();
  num? _overall;
  int? _overallJobs;

  /// Earnings of the day before [_date].
  num? _dayBefore;
  bool _overallBusy = false;
  String? _overallError;

  Timer? _poll;
  Timer? _liveDebounce;
  StreamSubscription? _changesSub;
  StreamSubscription? _reconnectSub;
  bool _appInFront = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // Right after the first build: the remembered answers arrive at once
    // and call setState, which initState itself may not do.
    scheduleMicrotask(_loadAll);
    _poll = Timer.periodic(_pollEvery, (_) {
      if (_visible) _loadLive();
    });
    // Job and SOS events move the counts, as on the website.
    _changesSub = AdminSocketService.instance.changes
        .where((c) => c.topic == AdminTopic.jobs || c.topic == AdminTopic.sos)
        .listen((_) => _liveReload());
    _reconnectSub = AdminSocketService.instance.reconnects.listen(
      (_) => _loadAll(),
    );
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _poll?.cancel();
    _liveDebounce?.cancel();
    _changesSub?.cancel();
    _reconnectSub?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final front = state == AppLifecycleState.resumed;
    if (front && !_appInFront && mounted) _loadLive();
    _appInFront = front;
  }

  bool get _visible =>
      mounted && _appInFront && (ModalRoute.of(context)?.isCurrent ?? true);

  void _liveReload() {
    _liveDebounce?.cancel();
    _liveDebounce = Timer(const Duration(seconds: 1), () {
      if (_visible) _loadLive();
    });
  }

  /// Every section at once, in parallel.
  Future<void> _loadAll() async {
    await Future.wait([
      _loadLive(),
      _loadJobs(),
      if (_isFullAdmin) ...[_loadEarnings(), _loadPerf(), _loadOverall()],
    ]);
  }

  /// What moves on its own: the summary, who is online, today's figures,
  /// and today's earnings when today is the day shown.
  Future<void> _loadLive() async {
    await Future.wait([
      _loadSummary(),
      _loadTechs(),
      _loadToday(),
      if (_isFullAdmin && _showingToday) _loadOverall(quiet: true),
    ]);
  }

  bool get _showingToday => DateUtils.isSameDay(_date, DateTime.now());

  Future<void> _loadTechs() async {
    final res = await DioHelper.getWithMemory(
      url: EndPoints.techniciansLiveMap,
      onData: (d) {
        final list = parseLiveTechnicians(d);
        if (mounted) {
          setState(() {
            _techs = list;
            _techsFailed = false;
          });
        }
      },
    );
    if (mounted && !DioHelper.isOk(res) && _techs == null) {
      setState(() => _techsFailed = true);
    }
  }

  Future<void> _loadToday() async {
    await DioHelper.getWithMemory(
      url: '${EndPoints.jobs}/stats',
      onData: (d) {
        if (d is! Map) return;
        final stats = JobStats(Map<String, dynamic>.from(d));
        if (mounted) setState(() => _today = stats);
      },
    );
  }

  Future<void> _loadSummary() async {
    final res = await DioHelper.getWithMemory(
      url: DashboardApi.summary,
      onData: (d) {
        final s = DashboardSummary.fromJson(d);
        if (mounted) setState(() => _summary = s);
      },
    );
    if (!mounted) return;
    setState(() {
      _summaryLoading = false;
      _summaryError =
          DioHelper.isOk(res)
              ? null
              : DioHelper.errorMessage(res) ??
                  'The dashboard did not load. Pull down to try again.';
    });
  }

  Future<void> _loadEarnings() async {
    final tf = _earningsTf;
    setState(() => _earningsBusy = true);
    await DioHelper.getWithMemory(
      url: DashboardApi.earnings,
      query: {'timeframe': tf},
      onData: (d) {
        final pts = parseChart(d, 'earnings');
        if (mounted && tf == _earningsTf) setState(() => _earnings = pts);
      },
    );
    if (mounted && tf == _earningsTf) {
      setState(() {
        _earningsBusy = false;
        _earnings ??= const [];
      });
    }
  }

  Future<void> _loadJobs() async {
    final tf = _jobsTf;
    setState(() => _jobsBusy = true);
    await DioHelper.getWithMemory(
      url: DashboardApi.jobCompletion,
      query: {'timeframe': tf},
      onData: (d) {
        final pts = parseChart(d, 'jobs');
        if (mounted && tf == _jobsTf) setState(() => _jobs = pts);
      },
    );
    if (mounted && tf == _jobsTf) {
      setState(() {
        _jobsBusy = false;
        _jobs ??= const [];
      });
    }
  }

  Future<void> _loadPerf() async {
    await DioHelper.getWithMemory(
      url: DashboardApi.technicianPerformance,
      onData: (d) {
        final rows = parseTechPerformance(d);
        if (mounted) setState(() => _perf = rows);
      },
    );
    if (mounted && _perf == null) setState(() => _perf = const []);
  }

  /// The chosen day's earnings and the day before's, live. [quiet]: a
  /// refresh in the background, without the spinner.
  Future<void> _loadOverall({bool quiet = false}) async {
    final picked = _date;
    final day = QatarDate.toLocalDateString(picked);
    final prevDay = QatarDate.toLocalDateString(
      DateTime(picked.year, picked.month, picked.day - 1),
    );
    bool current() => mounted && day == QatarDate.toLocalDateString(_date);
    setState(() {
      if (!quiet) _overallBusy = true;
      _overallError = null;
    });
    final results = await Future.wait([
      DioHelper.getWithMemory(
        url: DashboardApi.earningsByDate,
        query: {'date': day},
        onData: (d) {
          if (d is! Map || !current()) return;
          final v = d['totalEarnings'];
          final n = d['jobCount'];
          setState(() {
            if (v is num) _overall = v;
            _overallJobs = n is num ? n.toInt() : null;
          });
        },
      ),
      DioHelper.getWithMemory(
        url: DashboardApi.earningsByDate,
        query: {'date': prevDay},
        onData: (d) {
          final v = d is Map ? d['totalEarnings'] : null;
          if (current() && v is num) setState(() => _dayBefore = v);
        },
      ),
    ]);
    if (!current()) return;
    setState(() {
      _overallBusy = false;
      if (!DioHelper.isOk(results.first)) {
        _overallError =
            DioHelper.errorMessage(results.first) ?? 'Could not load that day.';
      }
    });
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: _date,
      firstDate: DateTime(2020),
      lastDate: DateTime(now.year + 1, 12, 31),
    );
    if (picked == null || !mounted) return;
    setState(() {
      _date = picked;
      // Not the old day's figures under the new day's name.
      _overall = null;
      _overallJobs = null;
      _dayBefore = null;
    });
    _loadOverall();
  }

  /// A tab or More page changes the page in the frame; anything else
  /// (a job, a technician) opens over it.
  void _open(String path) {
    if (isMenuPath(path)) {
      openMenuPage(path);
      return;
    }
    Navigator.of(context).pushNamed(path);
  }

  Widget _gap([double h = 12]) => SizedBox(height: h);

  /// A white card or chart, 16 px in from the screen's sides.
  Widget _inset(Widget child) => Padding(
    padding: const EdgeInsets.symmetric(horizontal: 16),
    child: child,
  );

  @override
  Widget build(BuildContext context) {
    final s = _summary;
    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: _loadAll,
      child: ListView(
        // With the header's 6 px, the drawing's 14 px under the page name.
        padding: const EdgeInsets.fromLTRB(0, 8, 0, 32),
        children: [
          if (s == null && _summaryLoading)
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 0),
              child: Text(
                'Loading dashboard…',
                style: AdminTypography.body.copyWith(
                  fontSize: 13.5,
                  color: AppColors.greyText,
                ),
              ),
            ),
          if (_summaryError != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 12),
              child: Text(
                _summaryError!,
                style: AdminTypography.caption.copyWith(
                  color: AppColors.danger,
                ),
              ),
            ),
          if (s == null && _summaryLoading)
            const Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            ),
          if (s != null) ..._summarySections(s),
          ..._chartSections(),
          if (s != null) ..._bottomSections(s),
        ],
      ),
    );
  }

  List<Widget> _summarySections(DashboardSummary s) {
    final firstSos = s.firstSos;
    return [
      _inset(
        SosStrip(
          count: s.sosWaiting,
          name: (firstSos?['customerName'] ?? '').toString().trim(),
          since: QatarDate.parse(firstSos?['createdAt']),
          inCall: firstSos?['status'] == 'in_call',
          onTap: () => _open('/sos'),
        ),
      ),
      _gap(),
      _inset(
        JobsRightNowCard(
          summary: s,
          today: _today,
          onStatus: (status) => JobsScreen.openFiltered(status: status),
          onKpi: (kpi) => JobsScreen.openFiltered(kpi: kpi),
        ),
      ),
      _gap(),
      _inset(
        TechniciansCard(
          online: s.techsOnline,
          onJob: s.techsOnJob,
          technicians: _techs,
          failed: _techsFailed,
          onOpenMap: () => _open('/live-map'),
          onOpenTechnician: (id) => _open('/technicians/$id'),
        ),
      ),
      if ((_today?.count('unpaid') ?? 0) > 0) ...[
        _gap(),
        _inset(
          UnpaidTodayRow(
            count: _today!.count('unpaid'),
            onTap: () => JobsScreen.openFiltered(kpi: 'unpaid'),
          ),
        ),
      ],
      // The queues come before the money on a phone: they are what a
      // dispatcher acts on. An empty queue is left out: the steps above
      // already show its 0.
      if (s.pendingList.isNotEmpty) ...[
        _gap(),
        _inset(
          _QueueCard(
            title: 'Pending jobs',
            count: s.pending,
            link: 'View all',
            onLink: () => JobsScreen.openFiltered(status: 'pending'),
            rows: [
              for (var i = 0; i < s.pendingList.length; i++)
                pendingJobRow(context, s.pendingList[i], i, _open),
            ],
          ),
        ),
      ],
      if (s.sosWaitingList.isNotEmpty) ...[
        _gap(),
        _inset(
          _QueueCard(
            title: 'Waiting SOS',
            count: s.sosOpen,
            link: 'Open inbox',
            onLink: () => _open('/sos'),
            rows: [
              for (var i = 0; i < s.sosWaitingList.length; i++)
                sosRow(s.sosWaitingList[i], i, _open),
            ],
          ),
        ),
      ],
      if (_isFullAdmin) ...[
        _gap(),
        _inset(
          EarningsCard(
            currency: s.currency,
            date: _date,
            dayTotal: _overall,
            dayJobs: _overallJobs,
            dayBefore: _dayBefore,
            allTime: s.totalEarnings,
            allTimeAsOf: s.statsComputedAt,
            loading: _overallBusy,
            error: _overallError,
            onPickDate: _pickDate,
          ),
        ),
      ],
      _gap(),
      _inset(TeamCard(summary: s, open: _open)),
      _gap(),
    ];
  }

  List<Widget> _chartSections() {
    final currency = _summary?.currency ?? currentCurrency();
    return [
      if (_isFullAdmin) ...[
        _inset(
          DashCard(
            title: 'Earnings over time',
            busy: _earningsBusy,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TimeframeTabs(
                  value: _earningsTf,
                  onChanged: (v) {
                    if (v == _earningsTf) return;
                    setState(() => _earningsTf = v);
                    _loadEarnings();
                  },
                ),
                const SizedBox(height: 12),
                EarningsChart(
                  points: _earnings,
                  timeframe: _earningsTf,
                  currency: currency,
                ),
              ],
            ),
          ),
        ),
        _gap(),
      ],
      _inset(
        DashCard(
          title: 'Job Completion Trends',
          busy: _jobsBusy,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TimeframeTabs(
                value: _jobsTf,
                onChanged: (v) {
                  if (v == _jobsTf) return;
                  setState(() => _jobsTf = v);
                  _loadJobs();
                },
              ),
              const SizedBox(height: 12),
              JobCompletionChart(points: _jobs, timeframe: _jobsTf),
            ],
          ),
        ),
      ),
      _gap(),
      if (_isFullAdmin) ...[
        _inset(
          DashCard(
            title: 'Technician Performance',
            note: 'All time · top 6 active technicians',
            child: TechPerformanceChart(rows: _perf),
          ),
        ),
        _gap(),
      ],
    ];
  }

  List<Widget> _bottomSections(DashboardSummary s) {
    // Sources is an admin page: the Manage link is for full admins only.
    Widget? manage() =>
        _isFullAdmin
            ? TextButton(
              onPressed: () => _open('/sources'),
              child: const Text('Manage'),
            )
            : null;
    return [
      _inset(
        DashCard(
          title: 'Job Status Distribution',
          note: 'All time · ${formatCount(s.submitted)} jobs',
          child: JobStatusPie(slices: s.statusSlices, total: s.submitted),
        ),
      ),
      _gap(),
      _inset(
        DashCard(
          title: 'Job Sources',
          note: 'All time · top 5',
          action: manage(),
          child: SourcesList(rows: s.sources, empty: 'No source data yet'),
        ),
      ),
      _gap(),
      _inset(
        DashCard(
          title: 'Job Sub-Sources',
          note: 'All time · top 5',
          action: manage(),
          child: SourcesList(
            rows: s.subSources,
            empty: 'No sub-source data yet',
          ),
        ),
      ),
      if (_isFullAdmin) ...[
        _gap(),
        _inset(
          DashCard(
            title: 'Technician Rankings',
            note: 'All time',
            child: TechnicianRankings(rows: _perf, open: _open),
          ),
        ),
      ],
    ];
  }
}

/// A queue (pending jobs, waiting SOS) in a white Journey card: its name
/// and count, a link to the whole list, and the rows with thin lines
/// between them.
class _QueueCard extends StatelessWidget {
  const _QueueCard({
    required this.title,
    required this.count,
    required this.link,
    required this.onLink,
    required this.rows,
  });

  final String title;
  final int count;
  final String link;
  final VoidCallback onLink;
  final List<Widget> rows;

  @override
  Widget build(BuildContext context) {
    return JourneyCard(
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 8, 4, 0),
            child: Row(
              children: [
                Flexible(
                  child: Text(
                    title,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AdminTypography.body.copyWith(
                      fontSize: 16.5,
                      height: 1.3,
                      fontWeight: FontWeight.w700,
                      color: JourneyColors.ink,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF5F6F8),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    formatCount(count),
                    style: AdminTypography.body.copyWith(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: JourneyColors.ink,
                    ),
                  ),
                ),
                const Spacer(),
                TextButton(
                  onPressed: onLink,
                  style: TextButton.styleFrom(
                    foregroundColor: AppColors.primary,
                    minimumSize: const Size(48, 44),
                  ),
                  child: Text(
                    link,
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
              ],
            ),
          ),
          for (var i = 0; i < rows.length; i++) ...[
            if (i > 0)
              const Divider(
                height: 1,
                thickness: 1,
                indent: 16,
                color: Color(0xFFEEF0F3),
              ),
            rows[i],
          ],
          const SizedBox(height: 6),
        ],
      ),
    );
  }
}
