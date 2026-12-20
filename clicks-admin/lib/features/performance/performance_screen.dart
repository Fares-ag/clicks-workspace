import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/auth/staff_countries.dart';
import '../../core/components/admin_empty_state.dart';
import '../../core/components/admin_search_field.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/primary_button.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import 'csv_export.dart';
import 'paged_loader.dart';

/// Endpoints of the website's store/performanceApi.js.
class PerformanceApi {
  PerformanceApi._();
  static const list = '/performance';
  static const exportCsv = '/performance/export-csv';
}

String _money(dynamic v) {
  final n = v is num ? v : num.tryParse('${v ?? ''}') ?? 0;
  return withCurrency(NumberFormat('#,##0.00').format(n));
}

String _count(dynamic v) {
  final n = v is num ? v : num.tryParse('${v ?? ''}') ?? 0;
  return NumberFormat('#,##0.##').format(n);
}

/// Performance: one card per technician with the website's eight columns,
/// search, and Export CSV. Full admins only (the router checks the role).
class PerformanceScreen extends StatefulWidget {
  const PerformanceScreen({super.key});

  @override
  State<PerformanceScreen> createState() => _PerformanceScreenState();
}

class _PerformanceScreenState extends State<PerformanceScreen> {
  final _loader = PagedLoader(
    endpoint: PerformanceApi.list,
    listKey: 'performance',
    alwaysSendSearch: true,
  );
  final _scroll = ScrollController();
  bool _exporting = false;

  @override
  void initState() {
    super.initState();
    _loader.reload();
    _scroll.addListener(() {
      if (_scroll.position.extentAfter < 300 && _loader.error == null) {
        _loader.loadMore();
      }
    });
  }

  @override
  void dispose() {
    _scroll.dispose();
    _loader.dispose();
    super.dispose();
  }

  Future<void> _export() async {
    setState(() => _exporting = true);
    await exportCsv(
      context,
      url: PerformanceApi.exportCsv,
      fileName:
          'performance-report-${DateTime.now().millisecondsSinceEpoch}.csv',
      failure: 'Failed to export CSV. Please try again.',
      success:
          'CSV Exported. The performance report has been exported successfully.',
    );
    if (mounted) setState(() => _exporting = false);
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(12, 12, 12, 8),
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.sm),
            decoration: AppDecorations.toolbar(),
            child: Row(
              children: [
                Expanded(
                  child: AdminSearchField(
                    hint: 'Search',
                    onChanged: (v) => _loader.reload(search: v),
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                PrimaryButton(
                  label: _exporting ? 'Exporting...' : 'Export CSV',
                  compact: true,
                  outlined: true,
                  loading: _exporting,
                  onPressed: _exporting ? null : _export,
                ),
              ],
            ),
          ),
        ),
        Expanded(
          child: ListenableBuilder(
            listenable: _loader,
            builder:
                (context, _) => RefreshIndicator(
                  color: AppColors.primary,
                  onRefresh: () => _loader.reload(),
                  child: _list(),
                ),
          ),
        ),
      ],
    );
  }

  Widget _list() {
    final l = _loader;
    if (!l.hasData && l.loading) {
      return const Center(child: CircularProgressIndicator(strokeWidth: 2));
    }
    if (l.items.isEmpty) {
      return ListView(
        children: [
          Container(
            margin: const EdgeInsets.symmetric(horizontal: 12),
            height: 240,
            decoration: AppDecorations.card(),
            child: AdminEmptyState(message: l.error ?? 'No technicians found'),
          ),
        ],
      );
    }
    final footer = l.hasMore || l.error != null;
    return ListView.separated(
      controller: _scroll,
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(12, 0, 12, 96),
      itemCount: l.items.length + (footer ? 1 : 0),
      separatorBuilder: (_, _) => const SizedBox(height: 10),
      itemBuilder: (context, i) {
        if (i >= l.items.length) {
          return Padding(
            padding: const EdgeInsets.all(AppSpacing.md),
            child:
                l.error != null
                    ? Column(
                      children: [
                        Text(
                          l.error!,
                          style: AdminTypography.caption.copyWith(
                            color: AppColors.danger,
                          ),
                        ),
                        if (l.hasMore)
                          PrimaryButton(
                            label: 'Try again',
                            outlined: true,
                            onPressed: l.loadMore,
                          ),
                      ],
                    )
                    : const Center(
                      child: CircularProgressIndicator(strokeWidth: 2),
                    ),
          );
        }
        return PerformanceCard(row: l.items[i]);
      },
    );
  }
}

class PerformanceCard extends StatelessWidget {
  const PerformanceCard({super.key, required this.row});
  final Map<String, dynamic> row;

  @override
  Widget build(BuildContext context) {
    final id = (row['_id'] ?? '').toString();
    final name = '${row['firstName'] ?? ''} ${row['lastName'] ?? ''}'.trim();
    final rate = _count(row['cancellationRate']);
    final cells = <(String, String)>[
      // The server adds up the jobs' own prices (not the technician's pay,
      // not parts); its "totalProfit" is the same figure, so it is not
      // shown twice.
      ('Job value', _money(row['totalEarnings'])),
      ('Completed Jobs', _count(row['completedJobs'])),
      ('Total Online Hours', '${_count(row['totalOnlineHours'])}h'),
      ('Ongoing Jobs', _count(row['ongoingJobs'])),
      ('Cash Balance', _money(row['cashBalance'])),
    ];
    return DispatchCard(
      onTap:
          id.isEmpty
              ? null
              : () => Navigator.of(context).pushNamed('/technicians/$id'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              CircleAvatar(
                radius: 18,
                backgroundColor: AppColors.primaryTint,
                child: Text(
                  _initials(name),
                  style: const TextStyle(
                    color: AppColors.primary,
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  name.isEmpty ? 'Technician' : name,
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ),
              Tooltip(
                message: 'Cancellation Rate',
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primaryTint,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: AppColors.primaryLine),
                  ),
                  child: Text(
                    '$rate%',
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.primary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          LayoutBuilder(
            builder: (context, c) {
              final w = (c.maxWidth - 12) / 2;
              return Wrap(
                spacing: 12,
                runSpacing: 8,
                children: [
                  for (final cell in cells)
                    SizedBox(
                      width: w,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(cell.$1, style: AdminTypography.caption),
                          Text(
                            cell.$2,
                            style: AdminTypography.body.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}

String _initials(String name) {
  final parts = name.split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  return (parts.first[0] + (parts.length > 1 ? parts.last[0] : ''))
      .toUpperCase();
}
