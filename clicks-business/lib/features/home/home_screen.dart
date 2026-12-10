import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:intl/intl.dart';

import '../../core/components/sanad_widgets.dart';
import '../../core/constants/job_status_labels.dart';
import '../../core/helper/assets_manager.dart';
import '../../core/helper/cache_helper.dart';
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
    final businessName = CacheHelper.get('business_name') ?? 'Business';
    final userName = CacheHelper.get('user_name') ?? '';

    return Scaffold(
      backgroundColor: AppColors.pageBackground,
      appBar: AppBar(
        title: Row(
          children: [
            Image.asset(
              AssetsManager.logoHeader,
              height: 18,
              color: AppColors.primary,
              colorBlendMode: BlendMode.srcIn,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    userName.isNotEmpty ? userName : businessName,
                    style: const TextStyle(
                      fontFamily: AppFonts.family,
                      fontWeight: FontWeight.w700,
                      fontSize: 15,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  if (userName.isNotEmpty && businessName != userName)
                    Text(
                      businessName,
                      style: TextStyle(
                        fontFamily: AppFonts.family,
                        fontSize: 12,
                        color: AppColors.muted,
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
        actions: [
          HeaderIconButton(
            icon: Icons.logout_outlined,
            tooltip: 'Log out',
            onTap: () async {
              await CacheHelper.clear();
              if (context.mounted) {
                Navigator.of(
                  context,
                ).pushNamedAndRemoveUntil(Routes.login, (_) => false);
              }
            },
          ),
          const SizedBox(width: 16),
        ],
      ),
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
            icon: Icons.dashboard_outlined,
            selectedIcon: Icons.dashboard,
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

class _DashboardTab extends StatelessWidget {
  const _DashboardTab();

  @override
  Widget build(BuildContext context) {
    return BlocBuilder<HomeCubit, HomeState>(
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
          body = Center(
            key: const ValueKey('error'),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(state.message),
                TextButton(
                  onPressed: () => cubit.load(),
                  child: const Text('Retry'),
                ),
              ],
            ),
          );
        } else {
          final pending = cubit.pendingList;
          body = RefreshIndicator(
            key: const ValueKey('content'),
            onRefresh: () => cubit.load(silent: true),
            // Built row by row as it scrolls into view. Row 0 is everything
            // above the pending list.
            child: ListView.builder(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
              itemCount: 1 + (pending.isEmpty ? 1 : pending.length),
              itemBuilder: (context, i) {
                if (i == 0) {
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Dashboard',
                        style: TextStyle(
                          fontFamily: AppFonts.family,
                          fontSize: 20,
                          fontWeight: FontWeight.w700,
                          letterSpacing: -0.2,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      Text(
                        'Your jobs & earnings',
                        style: TextStyle(
                          fontFamily: AppFonts.family,
                          fontSize: 14,
                          color: AppColors.muted,
                        ),
                      ),
                      const SizedBox(height: 16),
                      _MetricsGrid(cubit: cubit),
                      const SizedBox(height: 16),
                      _EarningsCard(cubit: cubit),
                      const SizedBox(height: 20),
                      _SectionHeader(title: 'Pending Jobs · ${cubit.pending}'),
                      const SizedBox(height: 8),
                    ],
                  );
                }
                if (pending.isEmpty) {
                  return const _EmptyCard(message: 'No pending jobs');
                }
                final job = pending[i - 1];
                return _PendingJobRow(
                  key: ValueKey('pending-${job['_id']}'),
                  job: job,
                );
              },
            ),
          );
        }
        return ContentSwitcher(child: body);
      },
    );
  }
}

class _JobsTab extends StatelessWidget {
  const _JobsTab();

  @override
  Widget build(BuildContext context) {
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
          final jobs = cubit.jobs;
          body = RefreshIndicator(
            key: const ValueKey('content'),
            onRefresh: () => cubit.load(silent: true),
            // Built row by row as it scrolls into view. Row 0 is the heading.
            child: ListView.builder(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
              itemCount: 1 + (jobs.isEmpty ? 1 : jobs.length),
              itemBuilder: (context, i) {
                if (i == 0) {
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Job Management',
                        style: TextStyle(
                          fontFamily: AppFonts.family,
                          fontSize: 20,
                          fontWeight: FontWeight.w700,
                          letterSpacing: -0.2,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Jobs',
                        style: TextStyle(
                          fontFamily: AppFonts.family,
                          fontSize: 16,
                          fontWeight: FontWeight.w500,
                          color: AppColors.textPrimary,
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                  );
                }
                if (jobs.isEmpty) {
                  return const _EmptyCard(
                    message: 'No jobs yet. Tap New Job to create one.',
                  );
                }
                final job = jobs[i - 1];
                return _JobTile(key: ValueKey('job-${job['_id']}'), job: job);
              },
            ),
          );
        }
        return ContentSwitcher(child: body);
      },
    );
  }
}

class _MetricsGrid extends StatelessWidget {
  const _MetricsGrid({required this.cubit});
  final HomeCubit cubit;

  @override
  Widget build(BuildContext context) {
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 10,
      crossAxisSpacing: 10,
      childAspectRatio: 1.45,
      children: [
        _MetricCard(
          label: 'Submitted Jobs',
          value: '${cubit.submitted}',
          icon: Icons.article_outlined,
        ),
        _MetricCard(
          label: 'Completed Jobs',
          value: '${cubit.completed}',
          icon: Icons.check_circle_outline,
          trend: cubit.completedTrendPct,
        ),
        _MetricCard(
          label: 'On Going Jobs',
          value: '${cubit.ongoing}',
          icon: Icons.timelapse_outlined,
        ),
        _MetricCard(
          label: 'Pending Jobs',
          value: '${cubit.pending}',
          icon: Icons.info_outline,
          warning: true,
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
    this.trend,
    this.warning = false,
  });

  final String label;
  final String value;
  final IconData icon;
  final double? trend;
  final bool warning;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: warning ? AppColors.warning : AppColors.border,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 22, color: AppColors.muted),
          const Spacer(),
          ContentSwitcher(
            alignment: AlignmentDirectional.centerStart,
            child: Text(
              value,
              key: ValueKey(value),
              style: TextStyle(
                fontFamily: AppFonts.family,
                fontSize: 24,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          Text(
            label,
            style: TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 12,
              color: AppColors.muted,
            ),
          ),
          if (trend != null) ...[
            const SizedBox(height: 4),
            Text(
              '${trend! >= 0 ? '+' : ''}${trend!.toStringAsFixed(1)}% vs yesterday',
              style: TextStyle(
                fontFamily: AppFonts.family,
                fontSize: 11,
                fontWeight: FontWeight.w500,
                color: trend! >= 0 ? AppColors.success : AppColors.danger,
              ),
            ),
          ],
        ],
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
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: AppColors.earningsGradient,
        borderRadius: BorderRadius.circular(12),
        boxShadow: const [
          BoxShadow(
            color: Color(0x1A101828),
            blurRadius: 12,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Total Earnings',
            style: TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 16,
              color: Colors.white.withValues(alpha: 0.9),
            ),
          ),
          const SizedBox(height: 4),
          ContentSwitcher(
            alignment: AlignmentDirectional.centerStart,
            child: Text(
              '${money.format(cubit.totalEarnings)} QAR',
              key: ValueKey(cubit.totalEarnings),
              style: TextStyle(
                fontFamily: AppFonts.family,
                fontSize: 32,
                fontWeight: FontWeight.w700,
                color: Colors.white,
              ),
            ),
          ),
          if (cubit.earningsTrendPct != null) ...[
            const SizedBox(height: 6),
            Text(
              'Today ${cubit.earningsTrendPct! >= 0 ? '+' : ''}${cubit.earningsTrendPct!.toStringAsFixed(1)}% vs yesterday',
              style: TextStyle(
                fontFamily: AppFonts.family,
                fontSize: 12,
                color: Colors.white.withValues(alpha: 0.85),
              ),
            ),
          ],
          const SizedBox(height: 8),
          Text(
            'Estimated earnings (your cut)',
            style: TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 12,
              color: Colors.white.withValues(alpha: 0.75),
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({required this.title});
  final String title;

  @override
  Widget build(BuildContext context) {
    return Text(
      title,
      style: TextStyle(
        fontFamily: AppFonts.family,
        fontSize: 16,
        fontWeight: FontWeight.w600,
      ),
    );
  }
}

class _EmptyCard extends StatelessWidget {
  const _EmptyCard({required this.message});
  final String message;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Text(
        message,
        textAlign: TextAlign.center,
        style: TextStyle(fontFamily: AppFonts.family, color: AppColors.muted),
      ),
    );
  }
}

class _PendingJobRow extends StatelessWidget {
  const _PendingJobRow({super.key, required this.job});
  final Map<String, dynamic> job;

  @override
  Widget build(BuildContext context) {
    final id = job['_id']?.toString() ?? '';
    DateTime? dt;
    final raw = job['dateTime'];
    if (raw != null) dt = DateTime.tryParse(raw.toString());

    return PressScale(
      enabled: id.isNotEmpty,
      child: Card(
        margin: const EdgeInsets.only(bottom: 8),
        child: ListTile(
          onTap:
              id.isEmpty
                  ? null
                  : () async {
                    await Navigator.of(
                      context,
                    ).pushNamed(Routes.jobDetail, arguments: id);
                    if (context.mounted) {
                      context.read<HomeCubit>().load(silent: true);
                    }
                  },
          title: Text(
            job['issue']?.toString() ?? job['jobType']?.toString() ?? 'Job',
            style: TextStyle(
              fontFamily: AppFonts.family,
              fontWeight: FontWeight.w600,
              fontSize: 14,
            ),
          ),
          subtitle: Text(
            [
              job['clientName'],
              job['clientMobileNumber'],
            ].whereType<String>().where((s) => s.isNotEmpty).join(', '),
            style: TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 12,
              color: AppColors.muted,
            ),
          ),
          trailing:
              dt != null
                  ? Text(
                    DateFormat('HH:mm').format(dt.toLocal()),
                    style: TextStyle(
                      fontFamily: AppFonts.family,
                      fontSize: 12,
                      color: AppColors.muted,
                    ),
                  )
                  : null,
        ),
      ),
    );
  }
}

class _JobTile extends StatelessWidget {
  const _JobTile({super.key, required this.job});
  final Map<String, dynamic> job;

  @override
  Widget build(BuildContext context) {
    final id = job['_id']?.toString() ?? '';
    final name = job['clientName']?.toString() ?? 'Customer';
    final status = job['job_status']?.toString() ?? '';
    final jobType = job['jobType']?.toString() ?? '';
    final price = job['price'];
    DateTime? dt;
    final raw = job['dateTime'] ?? job['createdAt'];
    if (raw != null) dt = DateTime.tryParse(raw.toString());

    return PressScale(
      enabled: id.isNotEmpty,
      child: Card(
        margin: const EdgeInsets.only(bottom: 8),
        child: InkWell(
          borderRadius: BorderRadius.circular(AppShape.card),
          onTap:
              id.isEmpty
                  ? null
                  : () async {
                    await Navigator.of(
                      context,
                    ).pushNamed(Routes.jobDetail, arguments: id);
                    if (context.mounted) {
                      context.read<HomeCubit>().load(silent: true);
                    }
                  },
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        name,
                        style: TextStyle(
                          fontFamily: AppFonts.family,
                          fontWeight: FontWeight.w600,
                          fontSize: 15,
                        ),
                      ),
                    ),
                    StatusPill(
                      status: status,
                      label: JobStatusLabels.labelFor(status),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  [
                    if (jobType.isNotEmpty) jobType,
                    if (price != null) 'QR $price',
                    if (dt != null)
                      DateFormat('dd MMM · HH:mm').format(dt.toLocal()),
                  ].join(' · '),
                  style: TextStyle(
                    fontFamily: AppFonts.family,
                    fontSize: 12,
                    color: AppColors.muted,
                  ),
                ),
                if (id.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    '#${id.length > 8 ? id.substring(id.length - 8).toUpperCase() : id.toUpperCase()}',
                    style: TextStyle(
                      fontFamily: AppFonts.family,
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primary,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
