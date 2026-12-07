import 'dart:ui';

import 'package:clicks_technician/core/config/device_capability.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/text_styles.dart';
import 'package:clicks_technician/core/notifications/job_notification_service.dart';
import 'package:clicks_technician/core/permissions/permissions_setup_sheet.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/activity_tab.dart';
import 'package:clicks_technician/features/home/ui/view/earnings_tab.dart';
import 'package:clicks_technician/features/home/ui/view/home_screen.dart';
import 'package:clicks_technician/features/home/ui/view/open_active_job_screen.dart';
import 'package:clicks_technician/features/home/ui/view/settings_tab.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/incoming_job_modal.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/incoming_job_top_banner.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/pending_assignments_banner.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:clicks_technician/features/money_requests/logic/money_request_events.dart';
import 'package:clicks_technician/features/money_requests/ui/money_request_detail_screen.dart';
import 'package:clicks_technician/features/package_sales/logic/package_sale_events.dart';
import 'package:clicks_technician/features/package_sales/ui/sale_screen.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';

/// Figma bottom nav + global Incoming Job overlay on any tab.
class MainShell extends StatefulWidget {
  const MainShell({super.key});

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> with WidgetsBindingObserver {
  int _index = 0;
  final Set<int> _visited = {0};
  bool _hadIncomingAssignedJob = false;
  bool _showIncomingDetails = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _promptPermissionsIfNeeded());
    // A money request opened from a notice, a push or the inbox opens over
    // the signed-in app; one tapped while the app was closed opens now.
    MoneyRequestEvents.openScreen = _openMoneyRequest;
    WidgetsBinding.instance
        .addPostFrameCallback((_) => MoneyRequestEvents.openPending());
    PackageSaleEvents.openScreen = _openPackageSale;
    WidgetsBinding.instance
        .addPostFrameCallback((_) => PackageSaleEvents.openPending());
  }

  void _openPackageSale(NavigatorState nav, String id) {
    // That sale already on screen: it reads the news by itself.
    if (PackageSaleEvents.onScreen == id) return;
    // ignore: discarded_futures
    nav.push(SaleScreen.routeById(id));
  }

  void _openMoneyRequest(NavigatorState nav, String id) {
    // Already the screen on top (Open tapped on a notice while looking at
    // that request): it reads the news by itself, so no second copy.
    Route<dynamic>? top;
    nav.popUntil((route) {
      top = route;
      return true;
    });
    if (top?.settings.name == MoneyRequestDetailScreen.routeName(id)) return;
    // ignore: discarded_futures
    nav.push(MoneyRequestDetailScreen.route(id));
  }

  Future<void> _promptPermissionsIfNeeded() async {
    if (!mounted) return;
    await PermissionsSetupSheet.showIfNeeded(context, atAppStart: true);
  }

  /// Tell the technician about jobs that left their list on their own. Shown
  /// after the frame, once any job screen has closed itself.
  void _showJobNotices(HomeCubit cubit) {
    final lines = <String>[];
    for (var n = cubit.takeJobNotice(); n != null; n = cubit.takeJobNotice()) {
      lines.add(n);
    }
    if (lines.isEmpty) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(SanadRadius.dialog.r),
          ),
          contentPadding: EdgeInsets.fromLTRB(22.w, 22.h, 22.w, 4.h),
          actionsPadding: EdgeInsetsDirectional.fromSTEB(22.w, 0, 14.w, 10.h),
          content: Text(
            lines.join('\n\n'),
            style: TextStyle(
              fontFamily: 'Poppins',
              fontSize: 15.sp,
              fontWeight: FontWeight.w700,
              color: SanadColors.ink,
              height: 1.4,
            ),
          ),
          actions: [
            TextButton(
              style: TextButton.styleFrom(
                foregroundColor: SanadColors.red,
              ),
              onPressed: () => Navigator.pop(ctx),
              child: Text(t('OK')),
            ),
          ],
        ),
      );
    });
  }

  /// System Back on the shell. Flutter's default closes the screen, which
  /// ends the live connection and location sharing while the technician
  /// believes the app is merely in the background.
  Future<void> _onSystemBack() async {
    if (_showIncomingDetails) {
      setState(() => _showIncomingDetails = false);
      return;
    }
    if (_index != 0) {
      setState(() => _index = 0);
      return;
    }
    await DeviceCapability.moveAppToBackground();
  }

  @override
  void dispose() {
    // Signed out: nothing opens over the sign-in screen. (A newer shell may
    // already have put its own in place: that one stays.)
    if (MoneyRequestEvents.openScreen == _openMoneyRequest) {
      MoneyRequestEvents.openScreen = null;
    }
    if (PackageSaleEvents.openScreen == _openPackageSale) {
      PackageSaleEvents.openScreen = null;
    }
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    JobNotificationService.instance.setForeground(
      state == AppLifecycleState.resumed,
    );
    if (state == AppLifecycleState.resumed) {
      context.read<HomeCubit>().onAppResumed();
      context.read<HomeCubit>().recheckLocationPermission();
    } else if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      context.read<HomeCubit>().onAppBackgrounded();
    }
  }

  Future<void> _acceptAndOpenJob(HomeCubit cubit) async {
    final ok = await cubit.acceptJob();
    if (!mounted) return;
    if (ok) {
      setState(() => _showIncomingDetails = false);
      await openActiveJobScreen(context, cubit);
    }
  }

  @override
  Widget build(BuildContext context) {
    return BlocConsumer<HomeCubit, HomeState>(
      listener: (context, state) {
        final cubit = context.read<HomeCubit>();
        final status = cubit.jobStatus;
        if (status != 'assigned' && _showIncomingDetails) {
          setState(() => _showIncomingDetails = false);
        }
        // Silence the alarm only when no job at all is waiting. It used to
        // stop as soon as the job on screen was accepted, although another
        // job was still waiting.
        final incomingAssigned = cubit.hasRingableAssignedJob;
        if (_hadIncomingAssignedJob && !incomingAssigned) {
          JobNotificationService.instance
              .cancelUrgentJobNotification(markHandled: false);
        }
        _hadIncomingAssignedJob = incomingAssigned;
        _showJobNotices(cubit);
      },
      builder: (context, state) {
        final cubit = context.read<HomeCubit>();
        final status = cubit.jobStatus;
        // Only a recent assignment gets the banner over every tab. On
        // production some technicians have dozens of months-old assigned jobs;
        // after each finished job one of them came back as "New job assigned"
        // with Accept only. They stay in the waiting list (Home, "View").
        final showIncoming = cubit.activeJob != null &&
            status == 'assigned' &&
            HomeCubit.isRingableAssignment(cubit.activeJob!);
        final photoHome = _index == 0;
        final idleIcon = Colors.white.withValues(alpha: 0.82);
        final shownId = cubit.jobId;
        final moreWaiting = cubit.pendingAssignedJobs
            .where((j) => (j['_id'] ?? j['job_id'])?.toString() != shownId)
            .length;

        return PopScope(
          canPop: false,
          onPopInvokedWithResult: (didPop, _) {
            if (!didPop) _onSystemBack();
          },
          child: Stack(
          children: [
            Scaffold(
              backgroundColor:
                  photoHome ? const Color(0xFF320A0A) : Colors.white,
              body: IndexedStack(
                index: _index,
                children: [
                  const HomeScreen(),
                  _visited.contains(1)
                      ? ActivityTab(visible: _index == 1)
                      : const SizedBox.shrink(),
                  _visited.contains(2)
                      ? EarningsTab(visible: _index == 2)
                      : const SizedBox.shrink(),
                  _visited.contains(3)
                      ? SettingsTab(visible: _index == 3)
                      : const SizedBox.shrink(),
                ],
              ),
              bottomNavigationBar: photoHome && !DeviceCapability.isLowEnd
                  ? ClipRect(
                      child: BackdropFilter(
                        filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
                        child: Container(
                          decoration: BoxDecoration(
                            color: const Color(0xFF5C1515)
                                .withValues(alpha: 0.72),
                            border: Border.all(
                              color: const Color(0x28EFEFEF),
                              width: 1.5,
                            ),
                          ),
                          child: _navRow(context, photoHome, idleIcon, cubit),
                        ),
                      ),
                    )
                  : Container(
                      // Version 2: the same dark red bar on every tab.
                      decoration: const BoxDecoration(
                        color: SanadColors.redDeep,
                        border: Border(
                          top: BorderSide(color: Color(0x28EFEFEF)),
                        ),
                      ),
                      child: _navRow(context, photoHome, idleIcon, cubit),
                    ),
            ),
            if (showIncoming)
              Positioned(
                top: 0,
                right: 0,
                left: 0,
                child: IncomingJobTopBanner(
                  cubit: cubit,
                  onExpand: () => setState(() => _showIncomingDetails = true),
                  onAccept: () => _acceptAndOpenJob(cubit),
                  moreWaiting: moreWaiting,
                  onViewAll: () => showPendingAssignmentsSheet(context, cubit),
                ),
              ),
            if (showIncoming && _showIncomingDetails)
              Positioned.fill(
                child: IncomingJobModal(
                  cubit: cubit,
                  onAccept: () => _acceptAndOpenJob(cubit),
                ),
              ),
          ],
          ),
        );
      },
    );
  }

  Widget _navRow(
    BuildContext context,
    bool photoHome,
    Color idleIcon,
    HomeCubit cubit,
  ) {
    return SafeArea(
      top: false,
      child: Padding(
        padding: EdgeInsets.symmetric(vertical: 6.h, horizontal: 10.w),
        child: Row(
          children: [
            _NavItem(
              icon: Icons.home_outlined,
              selectedIcon: Icons.home_rounded,
              label: t('Home'),
              selected: _index == 0,
              photoHome: photoHome,
              idleColor: idleIcon,
              onTap: () {
                if (_index == 0) return;
                setState(() => _index = 0);
                // Back on Home: the balance may have changed meanwhile.
                cubit.fetchHomeMeta(force: true);
              },
            ),
            _NavItem(
              icon: Icons.history_rounded,
              selectedIcon: Icons.history_rounded,
              label: t('Activity'),
              selected: _index == 1,
              photoHome: photoHome,
              idleColor: idleIcon,
              onTap: () {
                setState(() {
                  _visited.add(1);
                  _index = 1;
                });
                cubit.fetchHistory();
              },
            ),
            _NavItem(
              icon: Icons.attach_money_rounded,
              selectedIcon: Icons.attach_money_rounded,
              label: t('Earnings'),
              selected: _index == 2,
              photoHome: photoHome,
              idleColor: idleIcon,
              onTap: () {
                setState(() {
                  _visited.add(2);
                  _index = 2;
                });
                cubit.fetchHomeMeta(force: true);
              },
            ),
            _NavItem(
              icon: Icons.settings_outlined,
              selectedIcon: Icons.settings_rounded,
              label: t('Settings'),
              selected: _index == 3,
              photoHome: photoHome,
              idleColor: idleIcon,
              onTap: () => setState(() {
                _visited.add(3);
                _index = 3;
              }),
            ),
          ],
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.icon,
    required this.selectedIcon,
    required this.label,
    required this.selected,
    required this.photoHome,
    required this.idleColor,
    required this.onTap,
  });

  final IconData icon;
  final IconData selectedIcon;
  final String label;
  final bool selected;
  final bool photoHome;
  final Color idleColor;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = selected ? Colors.white : idleColor;
    return Expanded(
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(6.r),
        child: Container(
          margin: EdgeInsets.symmetric(horizontal: 3.w),
          padding: EdgeInsets.symmetric(vertical: 8.h),
          decoration: BoxDecoration(
            color: selected ? SanadColors.red : Colors.transparent,
            borderRadius: BorderRadius.circular(6.r),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(selected ? selectedIcon : icon, color: color, size: 22.sp),
              SizedBox(height: 2.h),
              Text(
                label,
                style: TextStyles.font12RegularBlack.copyWith(
                  color: color,
                  fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                  fontSize: 11.sp,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
