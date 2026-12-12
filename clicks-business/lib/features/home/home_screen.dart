import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:intl/intl.dart';

import '../../core/components/sanad_widgets.dart';
import '../../core/constants/job_status_labels.dart';
import '../../core/helper/cache_helper.dart';
import '../../core/helper/job_format.dart';
import '../../core/motion/content_switcher.dart';
import '../../core/motion/press_scale.dart';
import '../../core/motion/tab_crossfade_stack.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/app_colors.dart';
import 'home_cubit.dart';

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create:
          (_) =>
              HomeCubit()
                ..load()
                ..startPolling(),
      child: const _MainShell(),
    );
  }
}

Future<void> _logout(BuildContext context) async {
  await CacheHelper.clear();
  if (context.mounted) {
    Navigator.of(context).pushNamedAndRemoveUntil(Routes.login, (_) => false);
  }
}

Future<void> _openJob(BuildContext context, String id) async {
  await Navigator.of(context).pushNamed(Routes.jobDetail, arguments: id);
  if (context.mounted) {
    context.read<HomeCubit>().load(silent: true);
  }
}

class _MainShell extends StatefulWidget {
  const _MainShell();

  @override
  State<_MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<_MainShell> {
  int _tab = 0;

  Future<void> _openNewJob() async {
    final created = await Navigator.of(context).pushNamed(Routes.newJob);
    if (created == true && mounted) {
      context.read<HomeCubit>().load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.pageBackground,
      body: TabCrossfadeStack(
        index: _tab,
        children: const [_DashboardTab(), _JobsTab()],
      ),
      bottomNavigationBar: SanadBottomBar(
        selectedIndex: _tab,
        onSelected: (i) {
          if (i == 2) {
            _openNewJob();
            return;
          }
          setState(() => _tab = i);
        },
        items: const [
          SanadNavItem(
            icon: Icons.grid_view_outlined,
            selectedIcon: Icons.grid_view_rounded,
            label: 'Dashboard',
          ),
          SanadNavItem(
            icon: Icons.work_outline,
            selectedIcon: Icons.work,
            label: 'Jobs',
          ),
          SanadNavItem(
            icon: Icons.add_circle_outline,
            selectedIcon: Icons.add_circle,
            label: 'New Job',
          ),
        ],
      ),
    );
  }
}

// ---------------------------------------------------------------- Dashboard

class _DashboardTab extends StatelessWidget {
  const _DashboardTab();

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        const _WelcomeHeader(),
        Expanded(
          child: BlocBuilder<HomeCubit, HomeState>(
            builder: (context, state) {
              final cubit = context.read<HomeCubit>();
              final Widget body;
              if ((state is HomeInitial || state is HomeLoading) &&
                  cubit.submitted == 0) {
                body = const Center(
                  key: ValueKey('loading'),
                  child: CircularProgressIndicator(),
                );
              } else if (state is HomeError && cubit.submitted == 0) {
                body = _ErrorView(
                  key: const ValueKey('error'),
                  message: state.message,
                  onRetry: () => cubit.load(),
                );
              } else {
                final pending = cubit.pendingList;
                body = RefreshIndicator(
                  key: const ValueKey('content'),
                  onRefresh: () => cubit.load(silent: true),
                  // Built row by row as it scrolls into view. Row 0 is
                  // everything above the pending list.
                  child: ListView.builder(
                    physics: const AlwaysScrollableScrollPhysics(),
                    padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
                    itemCount: 1 + (pending.isEmpty ? 1 : pending.length),
                    itemBuilder: (context, i) {
                      if (i == 0) {
                        return Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            _EarningsCard(cubit: cubit),
                            const SizedBox(height: 14),
                            _MetricsGrid(cubit: cubit),
                            const SizedBox(height: 18),
                            const Text(
                              'Pending Jobs',
                              style: TextStyle(
                                fontFamily: AppFonts.family,
                                fontSize: 20,
                                fontWeight: FontWeight.w700,
                                color: AppColors.textPrimary,
                              ),
                            ),
                            const SizedBox(height: 12),
                          ],
                        );
                      }
                      if (pending.isEmpty) {
                        return const _EmptyCard(message: 'No pending jobs');
                      }
                      final job = pending[i - 1];
                      return _PendingJobCard(
                        key: ValueKey('pending-${job['_id']}'),
                        job: job,
                      );
                    },
                  ),
                );
              }
              return ContentSwitcher(child: body);
            },
          ),
        ),
      ],
    );
  }
}

/// Red block across the top: "Welcome Khalid," and the business name, with
/// the log-out button. The status bar sits on it.
class _WelcomeHeader extends StatelessWidget {
  const _WelcomeHeader();

  @override
  Widget build(BuildContext context) {
    final businessName = CacheHelper.get('business_name') ?? '';
    final userName = (CacheHelper.get('user_name') ?? '').trim();
    final firstName = userName.split(RegExp(r'\s+')).first;
    final title = firstName.isEmpty ? 'Welcome,' : 'Welcome $firstName,';
    final subtitle = businessName.isNotEmpty ? businessName : 'Business Portal';

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Container(
        width: double.infinity,
        decoration: const BoxDecoration(
          gradient: AppColors.headerGradient,
          borderRadius: BorderRadius.vertical(bottom: Radius.circular(24)),
        ),
        child: SafeArea(
          bottom: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 14, 16, 22),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontFamily: AppFonts.family,
                          fontSize: 23,
                          fontWeight: FontWeight.w700,
                          height: 1.25,
                          color: Colors.white,
                        ),
                      ),
                      Text(
                        subtitle,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontFamily: AppFonts.family,
                          fontSize: 15,
                          color: Colors.white.withValues(alpha: 0.85),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                RoundIconButton(
                  icon: Icons.logout_rounded,
                  tooltip: 'Log out',
                  glass: true,
                  onTap: () => _logout(context),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _EarningsCard extends StatelessWidget {
  const _EarningsCard({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    final money = NumberFormat('#,##0', 'en_US');
    final trend = cubit.earningsTrendPct;
    return Container(
      padding: const EdgeInsets.fromLTRB(20, 20, 18, 20),
      decoration: BoxDecoration(
        gradient: AppColors.earningsGradient,
        borderRadius: BorderRadius.circular(AppShape.card),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Total Earnings',
                  style: TextStyle(
                    fontFamily: AppFonts.family,
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: Colors.white.withValues(alpha: 0.82),
                  ),
                ),
                const SizedBox(height: 2),
                ContentSwitcher(
                  alignment: AlignmentDirectional.centerStart,
                  child: FittedBox(
                    key: ValueKey(cubit.totalEarnings),
                    fit: BoxFit.scaleDown,
                    alignment: AlignmentDirectional.centerStart,
                    child: Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(text: money.format(cubit.totalEarnings)),
                          TextSpan(
                            text: ' QAR',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                              color: Colors.white.withValues(alpha: 0.85),
                            ),
                          ),
                        ],
                      ),
                      style: const TextStyle(
                        fontFamily: AppFonts.family,
                        fontSize: 34,
                        fontWeight: FontWeight.w700,
                        height: 1.2,
                        color: Colors.white,
                      ),
                    ),
                  ),
                ),
                if (trend != null) ...[
                  const SizedBox(height: 6),
                  Text(
                    'Today ${trend >= 0 ? '+' : ''}${trend.toStringAsFixed(1)}% vs yesterday',
                    style: TextStyle(
                      fontFamily: AppFonts.family,
                      fontSize: 12,
                      color: Colors.white.withValues(alpha: 0.85),
                    ),
                  ),
                ],
                const SizedBox(height: 2),
                Text(
                  'Estimated earnings (your cut)',
                  style: TextStyle(
                    fontFamily: AppFonts.family,
                    fontSize: 12,
                    color: Colors.white.withValues(alpha: 0.7),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Container(
            width: 76,
            height: 76,
            decoration: BoxDecoration(
              color: Colors.white.withValues(alpha: 0.95),
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.payments_outlined,
              size: 32,
              color: AppColors.primary,
            ),
          ),
        ],
      ),
    );
  }
}

class _MetricsGrid extends StatelessWidget {
  const _MetricsGrid({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    Widget pair(Widget a, Widget b) => IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [Expanded(child: a), const SizedBox(width: 12), Expanded(child: b)],
      ),
    );
    final trend = cubit.completedTrendPct;
    return Column(
      children: [
        pair(
          _MetricCard(
            label: 'Submitted Jobs',
            value: '${cubit.submitted}',
            icon: Icons.description_outlined,
            iconColor: AppColors.orange,
          ),
          _MetricCard(
            label: 'Completed Jobs',
            value: '${cubit.completed}',
            icon: Icons.check_circle_outline,
            iconColor: AppColors.success,
            badge:
                trend == null
                    ? null
                    : SanadPill(
                      label:
                          '${trend >= 0 ? '+' : ''}${trend.toStringAsFixed(1)}% vs yesterday',
                      tone: trend >= 0 ? SanadTone.green : SanadTone.danger,
                      compact: true,
                    ),
          ),
        ),
        const SizedBox(height: 12),
        pair(
          _MetricCard(
            label: 'On Going Jobs',
            value: '${cubit.ongoing}',
            icon: Icons.timelapse_outlined,
            iconColor: AppColors.primary,
          ),
          _MetricCard(
            label: 'Pending Jobs',
            value: '${cubit.pending}',
            icon: Icons.info_outline,
            iconColor: AppColors.warning,
            fill: AppColors.pendingFill,
            edge: AppColors.pendingEdge,
          ),
        ),
      ],
    );
  }
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({
    required this.label,
    required this.value,
    required this.icon,
    required this.iconColor,
    this.badge,
    this.fill = AppColors.card,
    this.edge = AppColors.border,
  });

  final String label;
  final String value;
  final IconData icon;
  final Color iconColor;
  final Widget? badge;
  final Color fill;
  final Color edge;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      padding: const EdgeInsets.all(14),
      color: fill,
      borderColor: edge,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 22, color: iconColor),
          const SizedBox(height: 6),
          Text(
            label,
            style: const TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: AppColors.muted,
            ),
          ),
          const SizedBox(height: 2),
          Wrap(
            spacing: 6,
            runSpacing: 4,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              ContentSwitcher(
                alignment: AlignmentDirectional.centerStart,
                child: Text(
                  value,
                  key: ValueKey(value),
                  style: const TextStyle(
                    fontFamily: AppFonts.family,
                    fontSize: 24,
                    fontWeight: FontWeight.w700,
                    height: 1.2,
                    color: AppColors.textPrimary,
                  ),
                ),
              ),
              if (badge != null) badge!,
            ],
          ),
        ],
      ),
    );
  }
}

class _PendingJobCard extends StatelessWidget {
  const _PendingJobCard({super.key, required this.job});
  final Map<String, dynamic> job;

  @override
  Widget build(BuildContext context) {
    final id = job['_id']?.toString() ?? '';
    final dt = JobFormat.when(job);
    final status = job['job_status']?.toString() ?? 'pending';
    final title =
        job['issue']?.toString() ?? job['jobType']?.toString() ?? 'Job';
    final who = [
      job['clientName'],
      job['clientMobileNumber'],
    ].whereType<Object>().map((e) => e.toString()).where((s) => s.isNotEmpty);

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: PressScale(
        enabled: id.isNotEmpty,
        child: SanadCard(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          onTap: id.isEmpty ? null : () => _openJob(context, id),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(Icons.schedule, size: 15, color: AppColors.muted),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      dt == null ? '' : JobFormat.relative(dt),
                      style: const TextStyle(
                        fontFamily: AppFonts.family,
                        fontSize: 13,
                        color: AppColors.muted,
                      ),
                    ),
                  ),
                  StatusPill(
                    status: status,
                    label: JobStatusLabels.labelFor(status),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                title,
                style: const TextStyle(
                  fontFamily: AppFonts.family,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.textPrimary,
                ),
              ),
              if (who.isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(
                  who.join(', '),
                  style: const TextStyle(
                    fontFamily: AppFonts.family,
                    fontSize: 14,
                    color: AppColors.muted,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

// --------------------------------------------------------------------- Jobs

class _JobsTab extends StatefulWidget {
  const _JobsTab();

  @override
  State<_JobsTab> createState() => _JobsTabState();
}

class _JobsTabState extends State<_JobsTab> {
  JobFilter _filter = JobFilter.all;

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: SafeArea(
        bottom: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
              child: Row(
                children: [
                  // Shrinks on small phones rather than cutting the word.
                  const Expanded(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: AlignmentDirectional.centerStart,
                      child: Text(
                        'Job Management',
                        maxLines: 1,
                        softWrap: false,
                        style: TextStyle(
                          fontFamily: AppFonts.family,
                          fontSize: 28,
                          fontWeight: FontWeight.w700,
                          color: AppColors.textPrimary,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  RoundIconButton(
                    icon: Icons.logout_rounded,
                    tooltip: 'Log out',
                    onTap: () => _logout(context),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            SizedBox(
              height: 38,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                itemCount: JobFilter.values.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (context, i) {
                  final f = JobFilter.values[i];
                  return _FilterChip(
                    label: f.label,
                    selected: f == _filter,
                    onTap: () => setState(() => _filter = f),
                  );
                },
              ),
            ),
            Expanded(child: _jobList()),
          ],
        ),
      ),
    );
  }

  Widget _jobList() {
    return BlocBuilder<HomeCubit, HomeState>(
      builder: (context, state) {
        final cubit = context.read<HomeCubit>();
        final Widget body;
        if ((state is HomeInitial || state is HomeLoading) &&
            cubit.jobs.isEmpty) {
          body = const Center(
            key: ValueKey('loading'),
            child: CircularProgressIndicator(),
          );
        } else {
          final jobs = cubit.jobs.where(_filter.matches).toList();
          final empty =
              _filter == JobFilter.all
                  ? 'No jobs yet. Tap New Job to create one.'
                  : 'No ${_filter.label.toLowerCase()} jobs.';
          body = RefreshIndicator(
            key: ValueKey('content-${_filter.name}'),
            onRefresh: () => cubit.load(silent: true),
            // Built row by row as it scrolls into view.
            child: ListView.builder(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 24),
              itemCount: jobs.isEmpty ? 1 : jobs.length,
              itemBuilder: (context, i) {
                if (jobs.isEmpty) return _EmptyCard(message: empty);
                final job = jobs[i];
                return _JobCard(key: ValueKey('job-${job['_id']}'), job: job);
              },
            ),
          );
        }
        return ContentSwitcher(child: body);
      },
    );
  }
}

class _FilterChip extends StatelessWidget {
  const _FilterChip({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final shape = StadiumBorder(
      side: BorderSide(
        color: selected ? AppColors.primary : AppColors.border,
      ),
    );
    return Semantics(
      button: true,
      selected: selected,
      label: label,
      excludeSemantics: true,
      child: PressScale(
        child: Material(
          color: selected ? AppColors.primary : AppColors.card,
          shape: shape,
          child: InkWell(
            onTap: onTap,
            customBorder: shape,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Center(
                widthFactor: 1,
                child: Text(
                  label,
                  style: TextStyle(
                    fontFamily: AppFonts.family,
                    fontSize: 14,
                    fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                    color: selected ? Colors.white : AppColors.textPrimary,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// The technician app's job card: date and status, the client in bold, the
/// job in grey, and a red "view details" button.
class _JobCard extends StatelessWidget {
  const _JobCard({super.key, required this.job});
  final Map<String, dynamic> job;

  @override
  Widget build(BuildContext context) {
    final id = job['_id']?.toString() ?? '';
    final name = job['clientName']?.toString() ?? 'Customer';
    final status = job['job_status']?.toString() ?? '';
    final jobType = job['jobType']?.toString() ?? '';
    final price = job['price'];
    final dt = JobFormat.when(job);
    final open = id.isEmpty ? null : () => _openJob(context, id);

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: PressScale(
        enabled: open != null,
        child: SanadCard(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          onTap: open,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Icon(
                    Icons.calendar_today_outlined,
                    size: 15,
                    color: AppColors.muted,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      dt == null ? '' : JobFormat.full(dt),
                      style: const TextStyle(
                        fontFamily: AppFonts.family,
                        fontSize: 13,
                        color: AppColors.muted,
                      ),
                    ),
                  ),
                  if (status.isNotEmpty)
                    StatusPill(
                      status: status,
                      label: JobStatusLabels.labelFor(status),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                name,
                style: const TextStyle(
                  fontFamily: AppFonts.family,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: AppColors.textPrimary,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                [
                  if (jobType.isNotEmpty) jobType,
                  if (price != null) 'QR $price',
                  if (id.isNotEmpty) JobFormat.shortId(id),
                ].join(' · '),
                style: const TextStyle(
                  fontFamily: AppFonts.family,
                  fontSize: 14,
                  color: AppColors.muted,
                ),
              ),
              if (open != null) ...[
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: open,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size.fromHeight(42),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppShape.cardButton),
                    ),
                    textStyle: const TextStyle(
                      fontFamily: AppFonts.family,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  child: const Text('view details'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

// ------------------------------------------------------------------- shared

class _EmptyCard extends StatelessWidget {
  const _EmptyCard({required this.message});
  final String message;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      padding: const EdgeInsets.all(20),
      child: Text(
        message,
        textAlign: TextAlign.center,
        style: const TextStyle(
          fontFamily: AppFonts.family,
          fontSize: 14,
          color: AppColors.muted,
        ),
      ),
    );
  }
}

class _ErrorView extends StatelessWidget {
  const _ErrorView({super.key, required this.message, required this.onRetry});
  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontFamily: AppFonts.family,
                fontSize: 15,
                color: AppColors.muted,
              ),
            ),
            const SizedBox(height: 8),
            TextButton(onPressed: onRetry, child: const Text('Retry')),
          ],
        ),
      ),
    );
  }
}
