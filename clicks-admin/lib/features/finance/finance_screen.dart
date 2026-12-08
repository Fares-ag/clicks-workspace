import 'dart:async';

import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/routing/routes.dart';
import '../../core/socket/admin_socket_service.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import '../payments/money_ui.dart';

/// Endpoints of the read-only finance overview (website: store/financeApi.js).
abstract final class FinanceApi {
  static const summary = '/finance-overview/summary';
  static const jobs = '/finance-overview/jobs';
}

const _paymentMethodLabels = {
  'card': 'Card',
  'wallet': 'Wallet',
  'cash': 'Cash',
  'fawran': 'Fawran',
};

/// Finance: a read-only overview of completed jobs' money, audited or not.
/// Auditing itself is done in the finance portal, as on the website.
class FinanceScreen extends StatefulWidget {
  const FinanceScreen({super.key});

  @override
  State<FinanceScreen> createState() => _FinanceScreenState();
}

class _FinanceScreenState extends State<FinanceScreen> {
  String _status = 'audited';
  String _search = '';
  String _from = '';
  String _to = '';
  int _searchFieldKey = 0;

  late final PagedLoader _jobs = PagedLoader(
    endpoint: FinanceApi.jobs,
    listKey: 'jobs',
    query: _jobsQuery(),
  )..refresh();

  Map<String, dynamic>? _summary;
  String? _summaryError;
  bool _summaryLoading = true;
  int _summaryGen = 0;
  StreamSubscription? _changes;
  Timer? _debounce;

  bool get _hasFilters =>
      _search.isNotEmpty || _from.isNotEmpty || _to.isNotEmpty;

  Map<String, dynamic> _filterQuery() => {
    if (_search.isNotEmpty) 'search': _search,
    if (_from.isNotEmpty) 'from': _from,
    if (_to.isNotEmpty) 'to': _to,
  };

  Map<String, dynamic> _jobsQuery() => {'status': _status, ..._filterQuery()};

  @override
  void initState() {
    super.initState();
    // After initState: the remembered answer may arrive synchronously.
    Future.microtask(_loadSummary);
    // A job completed or audited elsewhere changes these numbers.
    _changes = AdminSocketService.instance.changes
        .where((c) => c.topic == AdminTopic.jobs)
        .listen((_) {
          _debounce?.cancel();
          _debounce = Timer(const Duration(seconds: 2), _refreshAll);
        });
  }

  @override
  void dispose() {
    _changes?.cancel();
    _debounce?.cancel();
    _jobs.dispose();
    super.dispose();
  }

  Future<void> _loadSummary() async {
    if (!mounted) return;
    final gen = ++_summaryGen;
    setState(() {
      _summaryLoading = true;
      _summaryError = null;
    });
    final res = await DioHelper.getWithMemory(
      url: FinanceApi.summary,
      query: _filterQuery(),
      onData: (data) {
        if (!mounted || gen != _summaryGen) return;
        setState(() => _summary = mapOf(data));
      },
    );
    if (!mounted || gen != _summaryGen) return;
    setState(() {
      _summaryLoading = false;
      if (!DioHelper.isOk(res)) {
        final status = res.statusCode ?? 0;
        _summaryError =
            status == 401 || status == 403
                ? 'Full admin access is required.'
                : DioHelper.errorMessage(res) ?? 'Please try again.';
      }
    });
  }

  Future<void> _refreshAll() async {
    await Future.wait([_loadSummary(), _jobs.refresh()]);
  }

  void _filtersChanged() {
    _summary = null;
    _loadSummary();
    _jobs.setQuery(_jobsQuery());
  }

  void _reset() {
    setState(() {
      _search = '';
      _from = '';
      _to = '';
      _searchFieldKey++;
    });
    _filtersChanged();
  }

  @override
  Widget build(BuildContext context) {
    return RefreshWhileOpen(
      onRefresh: _refreshAll,
      child: PagedCardList(
        loader: _jobs,
        emptyMessage:
            _status == 'audited'
                ? 'No audited jobs match these filters'
                : 'No non-audited jobs match these filters',
        header: [
          const PageIntro(
            'Read-only overview. Auditing is done in the finance portal.',
          ),
          if (_summaryError != null)
            ToneBanner(
              'Failed to load the finance summary. $_summaryError',
              tone: Tone.danger,
            )
          else ...[
            if (_hasFilters)
              Padding(
                padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                child: Text(
                  'Totals match the filters below.',
                  style: AdminTypography.caption,
                ),
              ),
            _SummaryCard(
              title: 'Audited finance',
              subtitle: 'Completed jobs finance has signed off.',
              bucket: mapOf(_summary?['audited']),
              loading: _summary == null && _summaryLoading,
              tone: Tone.success,
            ),
            const SizedBox(height: 10),
            _SummaryCard(
              title: 'Non-audited finance',
              subtitle: 'Completed jobs still awaiting a finance audit.',
              bucket: mapOf(_summary?['pending']),
              loading: _summary == null && _summaryLoading,
              tone: Tone.pending,
              moneyUnavailable:
                  !_summaryLoading && _summary?['pendingComputed'] == false,
            ),
            const SizedBox(height: 10),
            _TotalCard(
              total:
                  _summary == null && _summaryLoading
                      ? '...'
                      : '${_summary?['totalCompleted'] ?? 0}',
              note:
                  _hasFilters
                      ? 'Completed jobs matching these filters.'
                      : 'Every completed job, audited or not.',
            ),
          ],
          const SizedBox(height: AppSpacing.md),
          Container(
            padding: const EdgeInsets.all(AppSpacing.sm),
            decoration: AppDecorations.toolbar(),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                MoneyTabs(
                  tabs: const [
                    ('audited', 'Audited', 0),
                    ('pending', 'Non-audited', 0),
                  ],
                  selected: _status,
                  onSelected: (v) {
                    if (v == _status) return;
                    setState(() => _status = v);
                    _jobs.setQuery(_jobsQuery());
                  },
                ),
                const SizedBox(height: AppSpacing.sm),
                AdminSearchField(
                  key: ValueKey('fin-search-$_searchFieldKey'),
                  hint: 'Job ID, client, phone, issue...',
                  onChanged: (v) {
                    if (v == _search) return;
                    setState(() => _search = v);
                    _filtersChanged();
                  },
                ),
                const SizedBox(height: AppSpacing.sm),
                Row(
                  children: [
                    Expanded(
                      child: DayField(
                        label: 'From',
                        value: _from,
                        onChanged: (v) {
                          setState(() => _from = v);
                          _filtersChanged();
                        },
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    Expanded(
                      child: DayField(
                        label: 'To',
                        value: _to,
                        onChanged: (v) {
                          setState(() => _to = v);
                          _filtersChanged();
                        },
                      ),
                    ),
                  ],
                ),
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: _hasFilters ? _reset : null,
                    child: const Text('Reset'),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          ListenableBuilder(
            listenable: _jobs,
            builder:
                (context, _) =>
                    _jobs.loaded
                        ? Padding(
                          padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                          child: Text(
                            '${_jobs.total} job${_jobs.total == 1 ? '' : 's'}',
                            style: AdminTypography.caption,
                          ),
                        )
                        : const SizedBox.shrink(),
          ),
        ],
        cardBuilder: (context, job) => FinanceJobCard(job: job),
      ),
    );
  }
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({
    required this.title,
    required this.subtitle,
    required this.bucket,
    required this.loading,
    required this.tone,
    this.moneyUnavailable = false,
  });

  final String title;
  final String subtitle;
  final Map<String, dynamic>? bucket;
  final bool loading;
  final Tone tone;
  final bool moneyUnavailable;

  String _amount(dynamic v) {
    if (loading) return '...';
    if (moneyUnavailable) return '—';
    return formatMoney(v ?? 0);
  }

  @override
  Widget build(BuildContext context) {
    final b = bucket ?? const {};
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: AppDecorations.card().copyWith(
        border: Border(left: BorderSide(color: toneText(tone), width: 4)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              ToneBadge(
                loading ? '...' : '${b['count'] ?? 0} jobs',
                tone: tone,
              ),
            ],
          ),
          Text(subtitle, style: AdminTypography.caption),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: FigureCell(
                  label: 'Revenue',
                  value: _amount(b['revenue']),
                ),
              ),
              Expanded(
                child: FigureCell(
                  label: 'Cost total',
                  value: _amount(b['costTotal']),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          FigureCell(
            label: 'Net profit',
            value: _amount(b['netProfit']),
            strong: true,
          ),
          if (!loading && moneyUnavailable)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                'Totals unavailable — the recompute timed out. The job count is accurate.',
                style: AdminTypography.caption.copyWith(
                  color: AppColors.danger,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _TotalCard extends StatelessWidget {
  const _TotalCard({required this.total, required this.note});
  final String total;
  final String note;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: AppDecorations.card(),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Total completed jobs',
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
                Text(note, style: AdminTypography.caption),
              ],
            ),
          ),
          Text(
            total,
            style: AdminTypography.pageTitle.copyWith(color: AppColors.primary),
          ),
        ],
      ),
    );
  }
}

/// finance_revenue / finance_cost_total / finance_net_profit exist only once
/// finance audits the job; before that the website says "Not audited".
String _jobMoney(Map<String, dynamic> job, dynamic value) {
  if (moneyNum(value) == null) {
    return job['finance_status'] == 'audited' ? '—' : 'Not audited';
  }
  return formatMoney(value, currency: textOf(job, 'currency'));
}

class FinanceJobCard extends StatelessWidget {
  const FinanceJobCard({super.key, required this.job});
  final Map<String, dynamic> job;

  @override
  Widget build(BuildContext context) {
    final id = textOf(job, '_id');
    final ref =
        textOf(job, 'job_reference').isNotEmpty
            ? textOf(job, 'job_reference')
            : (textOf(job, 'job_id').isNotEmpty
                ? textOf(job, 'job_id')
                : (id.length > 6 ? '#${id.substring(id.length - 6)}' : id));
    final method = textOf(job, 'payment_method').toLowerCase();
    final audited = job['finance_status'] == 'audited';
    final reaudits = int.tryParse('${job['finance_reaudit_count'] ?? 0}') ?? 0;
    final net = moneyNum(job['finance_net_profit']);
    return DispatchCard(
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
                  ref,
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              ToneBadge(
                audited ? 'Audited' : 'Not audited',
                tone: audited ? Tone.success : Tone.pending,
              ),
            ],
          ),
          if (reaudits > 0)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: ToneBadge('RE-AUDITED x$reaudits', tone: Tone.warning),
            ),
          InfoLine(
            Icons.person_outline,
            textOf(job, 'clientName').isEmpty ? '-' : textOf(job, 'clientName'),
          ),
          InfoLine(Icons.phone_outlined, textOf(job, 'clientMobileNumber')),
          InfoLine(
            Icons.payments_outlined,
            'Payment Method: ${method.isEmpty ? '-' : (_paymentMethodLabels[method] ?? method)}',
          ),
          InfoLine(
            Icons.event_available_outlined,
            'Completed At: ${QatarDate.formatDateTime(job['completed_at'] ?? job['createdAt'], empty: '-')}',
          ),
          const SizedBox(height: AppSpacing.sm),
          Row(
            children: [
              Expanded(
                child: FigureCell(
                  label: 'Revenue',
                  value: _jobMoney(job, job['finance_revenue']),
                ),
              ),
              Expanded(
                child: FigureCell(
                  label: 'Cost Total',
                  value: _jobMoney(job, job['finance_cost_total']),
                ),
              ),
              Expanded(
                child: FigureCell(
                  label: 'Net Profit',
                  value: _jobMoney(job, job['finance_net_profit']),
                  strong: true,
                  color:
                      net == null
                          ? null
                          : (net < 0 ? AppColors.danger : AppColors.success),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
