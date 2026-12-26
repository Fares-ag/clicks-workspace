import 'dart:math' as math;

import 'package:clicks_technician/core/api/dio_helper.dart';
import 'package:clicks_technician/core/api/end_points/end_points.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/core/theme/sanad_tokens.dart';
import 'package:clicks_technician/core/theme/sanad_widgets.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:clicks_technician/features/home/ui/view/widgets/notifications_popup.dart';
import 'package:clicks_technician/features/money_requests/ui/money_requests_screen.dart';
import 'package:clicks_technician/features/salary_advance/ui/salary_advance_card.dart';
import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:flutter_screenutil/flutter_screenutil.dart';
import 'package:intl/intl.dart' hide TextDirection;
import '../../../../core/config/tech_market.dart';

/// Figma Earnings — welcome header, total card, mini stats, chart, performance.
class EarningsTab extends StatefulWidget {
  const EarningsTab({super.key, this.visible = false});

  /// [MainShell] IndexedStack builds all tabs at once — only fetch when shown.
  final bool visible;

  @override
  State<EarningsTab> createState() => _EarningsTabState();
}

class _EarningsTabState extends State<EarningsTab> {
  static const _dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  bool _loading = false;
  bool _loadedOnce = false;

  /// Counts pull-to-refresh, so the money requests card reads again too.
  int _refreshes = 0;
  String? _error;
  Map<String, dynamic> _perf = {};

  @override
  void initState() {
    super.initState();
    if (widget.visible) _load();
  }

  @override
  void didUpdateWidget(covariant EarningsTab oldWidget) {
    super.didUpdateWidget(oldWidget);
    // Every time the tab is opened, not only the first: the figures used to
    // stay as they were until the technician pulled the screen down.
    if (widget.visible && !oldWidget.visible) {
      _load();
    }
  }

  Future<void> _load() async {
    setState(() {
      // Keep the last figures on screen while the new ones load.
      _loading = !_loadedOnce;
      _error = null;
    });
    try {
      final res = await DioHelper.getData(url: EndPoints.dashboard);
      if (res.statusCode == 200) {
        final perf = res.data['performance'];
        _perf = perf is Map
            ? Map<String, dynamic>.from(perf)
            : <String, dynamic>{};
      } else {
        _error = DioHelper.errorMessage(res) ?? t('Failed to load earnings');
      }
    } catch (_) {
      _error = t('Failed to load earnings');
    }
    if (mounted) {
      setState(() {
        _loading = false;
        _loadedOnce = true;
      });
    }
  }

  num _n(String key) {
    final v = _perf[key];
    if (v is num) return v;
    return num.tryParse(v?.toString() ?? '') ?? 0;
  }

  String _fmt(num value) =>
      localDigits(NumberFormat('#,##0', 'en').format(value.round()));

  /// Empty when the technician's name is not known yet: the heading then
  /// greets "Technician".
  String _firstName(String full) {
    final name = full.trim();
    if (name.isEmpty) return '';
    return name.split(RegExp(r'\s+')).first;
  }

  /// Always 7 bars Sun→Sat for the chart axis.
  List<({String label, double amount})> _weeklyBars() {
    final raw = _perf['earningsData'];
    final byDay = List<double>.filled(7, 0);
    if (raw is List) {
      for (final e in raw) {
        if (e is! Map) continue;
        final amount = e['amount'];
        final a = amount is num
            ? amount.toDouble()
            : double.tryParse(amount?.toString() ?? '') ?? 0;
        final d = DateTime.tryParse((e['date'] ?? '').toString());
        final dayIndex = e['dayIndex'];
        if (dayIndex is num && dayIndex >= 0 && dayIndex < 7) {
          byDay[dayIndex.toInt()] += a;
        } else if (d != null) {
          // Sunday=0: DateTime.weekday is Mon=1..Sun=7
          final idx = d.toUtc().weekday % 7;
          byDay[idx] += a;
        }
      }
    }
    return List.generate(
      7,
      (i) => (label: t(_dayLabels[i]), amount: byDay[i]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final cubit = context.watch<HomeCubit>();
    final name = _firstName(cubit.technicianName);

    return Scaffold(
      backgroundColor: SanadColors.ground,
      body: Column(
        children: [
          _WelcomeHeader(
            name: name,
            hasUnread: cubit.unreadNotifications > 0,
          ),
          Expanded(
            child: RefreshIndicator(
              color: SanadColors.red,
              onRefresh: () async {
                setState(() => _refreshes++);
                await _load();
                if (mounted) await cubit.fetchHomeMeta();
              },
              child: _loading
                  ? ListView(
                      children: [
                        SizedBox(height: 120.h),
                        const Center(
                          child: CircularProgressIndicator(
                            color: SanadColors.red,
                          ),
                        ),
                      ],
                    )
                  : _error != null
                      ? ListView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: EdgeInsets.all(16.w),
                          children: [
                            SizedBox(height: 80.h),
                            Text(
                              _error!,
                              textAlign: TextAlign.center,
                              style: _text(14, SanadColors.muted),
                            ),
                            SizedBox(height: 12.h),
                            TextButton(
                              onPressed: _load,
                              child: Text(t('Retry')),
                            ),
                          ],
                        )
                      : ListView(
                          physics: const AlwaysScrollableScrollPhysics(),
                          padding: EdgeInsets.fromLTRB(16.w, 16.h, 16.w, 28.h),
                          children: [
                            _TotalEarningsCard(
                              amount: _fmt(_n('totalEarnings')),
                            ),
                            SizedBox(height: 12.h),
                            Row(
                              children: [
                                Expanded(
                                  child: _MiniStatCard(
                                    icon: Icons.monetization_on_outlined,
                                    iconColor: SanadColors.amber,
                                    label: t('Cash Balance'),
                                    value: _fmt(_n('cashBalance')),
                                  ),
                                ),
                                SizedBox(width: 12.w),
                                Expanded(
                                  child: _MiniStatCard(
                                    icon: Icons.watch_later_outlined,
                                    iconColor: SanadColors.red,
                                    label: t('Weekly Hours'),
                                    value: _fmt(_n('weeklyOnlineHours')),
                                  ),
                                ),
                              ],
                            ),
                            SizedBox(height: 12.h),
                            // Purchase money asked from finance.
                            MoneyRequestsCard(
                              visible: widget.visible,
                              refreshTick: _refreshes,
                            ),
                            // Part of the salary early; brings its own gap.
                            SalaryAdvanceCard(
                              visible: widget.visible,
                              refreshTick: _refreshes,
                            ),
                            SizedBox(height: 12.h),
                            _CompletedJobsCard(
                              count: _fmt(_n('completedJobs')),
                              changePct: _n('completedJobsChangePct').toDouble(),
                            ),
                            SizedBox(height: 12.h),
                            _WeeklyEarningChart(
                              bars: _weeklyBars(),
                              weekTotal: _n('weeklyEarningsTotal').toDouble() > 0
                                  ? _n('weeklyEarningsTotal').toDouble()
                                  : _weeklyBars().fold<double>(
                                      0, (s, b) => s + b.amount),
                            ),
                            SizedBox(height: 12.h),
                            _WeeklyPerformanceCard(
                              hours: _n('weeklyOnlineHours').toDouble(),
                              hoursChangePct:
                                  _n('weeklyOnlineHoursChangePct').toDouble(),
                              completed: _fmt(_n('weeklyCompletedJobs')),
                              rejected: _fmt(_n('weeklyRejectedJobs')),
                              cancelled: _fmt(_n('weeklyCancelledJobs')),
                              completedTrend:
                                  _n('completedJobsTrendPct').toDouble(),
                              rejectedTrend:
                                  _n('rejectedJobsTrendPct').toDouble(),
                              cancelledTrend:
                                  _n('cancelledJobsTrendPct').toDouble(),
                            ),
                          ],
                        ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Dark red heading block with rounded lower corners: the greeting on two
/// lines and a round bell.
class _WelcomeHeader extends StatelessWidget {
  const _WelcomeHeader({required this.name, required this.hasUnread});
  final String name;
  final bool hasUnread;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        color: SanadColors.redDark,
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(20.r)),
      ),
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: EdgeInsets.fromLTRB(16.w, 8.h, 16.w, 16.h),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name.isEmpty
                          ? t('Welcome Technician,')
                          : t('Welcome {name},', {'name': name}),

                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: _text(17, Colors.white, weight: FontWeight.w700),
                    ),
                    SizedBox(height: 1.h),
                    Text(
                      t("Ready for today's jobs?"),
                      style: _text(12, Colors.white.withValues(alpha: 0.85)),
                    ),
                  ],
                ),
              ),
              SizedBox(width: 10.w),
              _EarningsBell(hasUnread: hasUnread),
            ],
          ),
        ),
      ),
    );
  }
}

class _EarningsBell extends StatelessWidget {
  const _EarningsBell({required this.hasUnread});
  final bool hasUnread;

  @override
  Widget build(BuildContext context) {
    final size = SanadSizes.iconButton.r;
    return Material(
      color: Colors.white.withValues(alpha: 0.16),
      shape: CircleBorder(
        side: BorderSide(color: Colors.white.withValues(alpha: 0.28)),
      ),
      child: InkWell(
        customBorder: const CircleBorder(),
        onTap: () async {
          await showNotificationsPopup(context);
          if (context.mounted) {
            context.read<HomeCubit>().fetchHomeMeta();
          }
        },
        child: SizedBox(
          width: size,
          height: size,
          child: Stack(
            alignment: Alignment.center,
            clipBehavior: Clip.none,
            children: [
              Icon(
                Icons.notifications_none_rounded,
                size: 20.r,
                color: Colors.white,
              ),
              if (hasUnread)
                PositionedDirectional(
                  end: 9.r,
                  top: 9.r,
                  child: Container(
                    width: 8.r,
                    height: 8.r,
                    decoration: BoxDecoration(
                      color: const Color(0xFFF79009),
                      shape: BoxShape.circle,
                      border: Border.all(color: SanadColors.redDark),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The red card: label, the big figure and the Sanad mark.
class _TotalEarningsCard extends StatelessWidget {
  const _TotalEarningsCard({required this.amount});

  /// Gross profit on the jobs finance has audited (the server works it out).
  /// The owner asked on 7 Dec 2026 for no explaining line under it.
  final String amount;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(14.w, 16.h, 14.w, 16.h),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(SanadRadius.card.r),
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [SanadColors.red, SanadColors.redDark],
        ),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  t('Total Earnings'),
                  style: _text(12, Colors.white.withValues(alpha: 0.8),
                      weight: FontWeight.w700),
                ),
                SizedBox(height: 4.h),
                Text(
                  amount,
                  style: _text(34, Colors.white, weight: FontWeight.w800)
                      .copyWith(height: 1.1),
                ),
              ],
            ),
          ),
          // Not the old Clicks "C" mark (arrow.svg): Sanad's brand only.
          Icon(
            Icons.account_balance_wallet_rounded,
            size: 52.r,
            color: Colors.white.withValues(alpha: 0.9),
          ),
        ],
      ),
    );
  }
}

class _MiniStatCard extends StatelessWidget {
  const _MiniStatCard({
    required this.icon,
    required this.iconColor,
    required this.label,
    required this.value,
  });

  final IconData icon;
  final Color iconColor;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return SanadCard(
      padding: EdgeInsets.all(14.w),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: iconColor, size: 22.r),
          SizedBox(height: 8.h),
          Text(label,
              style: _text(12, SanadColors.muted, weight: FontWeight.w700)),
          SizedBox(height: 4.h),
          Text(
            value,
            style: _text(24, SanadColors.ink, weight: FontWeight.w800)
                .copyWith(height: 1.15),
          ),
        ],
      ),
    );
  }
}

class _CompletedJobsCard extends StatelessWidget {
  const _CompletedJobsCard({required this.count, required this.changePct});
  final String count;
  final double changePct;

  @override
  Widget build(BuildContext context) {
    final positive = changePct >= 0;
    // A signed figure reads left to right in Arabic too ("+١٢.٥٠%").
    final pctLabel =
        ltrText('${positive ? '+' : ''}${changePct.toStringAsFixed(2)}%');

    return SanadCard(
      padding: EdgeInsets.all(14.w),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(t('Completed Jobs'),
                    style:
                        _text(12, SanadColors.muted, weight: FontWeight.w700)),
                SizedBox(height: 4.h),
                Text(
                  count,
                  style: _text(24, SanadColors.ink, weight: FontWeight.w800)
                      .copyWith(height: 1.15),
                ),
              ],
            ),
          ),
          SizedBox(width: 8.w),
          SanadPill(
            t('{change} Vs last month', {'change': pctLabel}),
            tone: positive ? SanadTone.green : SanadTone.danger,
          ),
        ],
      ),
    );
  }
}

class _WeeklyEarningChart extends StatelessWidget {
  const _WeeklyEarningChart({required this.bars, required this.weekTotal});
  final List<({String label, double amount})> bars;
  final double weekTotal;

  @override
  Widget build(BuildContext context) {
    final maxAmt = bars.isEmpty
        ? 0.0
        : bars.map((b) => b.amount).reduce((a, b) => a > b ? a : b);
    final axisMax = maxAmt <= 0
        ? 200.0
        : (maxAmt <= 200 ? 200.0 : (maxAmt * 1.15).ceilToDouble());
    // English has always written this total with the amount first
    // ("1,240 QAR"), so it keeps that; Arabic has its one form.
    final weekNumber = NumberFormat('#,##0', 'en').format(weekTotal.round());
    final weekAmount = appIsArabic
        ? money(weekNumber)
        : '$weekNumber ${TechMarket.currency}';


    return SanadCard(
      padding: EdgeInsets.fromLTRB(14.w, 14.h, 14.w, 14.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            t('Weekly Earning'),
            style: _text(15, SanadColors.ink, weight: FontWeight.w700),
          ),
          SizedBox(height: 2.h),
          Text(
            t('Total earning in this week : {amount}', {'amount': weekAmount}),
            style: _text(12, SanadColors.muted),
          ),
          SizedBox(height: 14.h),
          SizedBox(
            height: 172.h,
            // A chart keeps its shape in Arabic: the scale on the left, the
            // week running Sunday to Saturday from left to right.
            child: Directionality(
              textDirection: TextDirection.ltr,
              child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  width: 28.w,
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Text(
                        localDigits(axisMax.toStringAsFixed(0)),
                        style: _text(10, SanadColors.faint),
                      ),
                      // Leave room so the axis "0" sits above day labels.
                      Padding(
                        padding: EdgeInsets.only(bottom: 18.h),
                        child: Text(
                          localDigits('0'),
                          style: _text(10, SanadColors.faint),
                        ),
                      ),
                    ],
                  ),
                ),
                SizedBox(width: 8.w),
                Expanded(
                  child: LayoutBuilder(
                    builder: (context, constraints) {
                      final labelGap = 8.h;
                      final labelH = 14.h;
                      final hasHighlight = maxAmt > 0;
                      final badgeReserve = hasHighlight ? 28.h : 0.0;
                      final maxBarH = math.max(
                        6.0,
                        constraints.maxHeight -
                            labelGap -
                            labelH -
                            badgeReserve,
                      );
                      return Row(
                        crossAxisAlignment: CrossAxisAlignment.end,
                        children: bars.map((b) {
                          final ratio = axisMax <= 0
                              ? 0.0
                              : (b.amount / axisMax).clamp(0.0, 1.0);
                          final h = math.max(6.0, maxBarH * ratio);
                          final highlight = b.amount == maxAmt && maxAmt > 0;
                          return Expanded(
                            child: Padding(
                              padding: EdgeInsets.symmetric(horizontal: 3.w),
                              child: Column(
                                mainAxisAlignment: MainAxisAlignment.end,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  if (highlight)
                                    Container(
                                      margin: EdgeInsets.only(bottom: 6.h),
                                      padding: EdgeInsets.symmetric(
                                        horizontal: 6.w,
                                        vertical: 2.h,
                                      ),
                                      decoration: BoxDecoration(
                                        color: SanadColors.red,
                                        borderRadius: BorderRadius.circular(
                                            (SanadRadius.pill - 2).r),
                                      ),
                                      child: Text(
                                        localDigits(b.amount.toStringAsFixed(0)),
                                        style: _text(9, Colors.white,
                                            weight: FontWeight.w700),
                                      ),
                                    ),
                                  Container(
                                    height: h,
                                    decoration: BoxDecoration(
                                      color: highlight
                                          ? SanadColors.red
                                          : SanadColors.line,
                                      borderRadius: BorderRadius.vertical(
                                        top: Radius.circular(8.r),
                                        bottom: Radius.circular(3.r),
                                      ),
                                    ),
                                  ),
                                  SizedBox(height: labelGap),
                                  Text(
                                    b.label,
                                    maxLines: 1,
                                    overflow: TextOverflow.clip,
                                    style: _text(
                                      11,
                                      highlight
                                          ? SanadColors.red
                                          : SanadColors.muted,
                                      weight: highlight
                                          ? FontWeight.w700
                                          : FontWeight.w400,
                                    ).copyWith(height: 1.1),
                                  ),
                                ],
                              ),
                            ),
                          );
                        }).toList(),
                      );
                    },
                  ),
                ),
              ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _WeeklyPerformanceCard extends StatelessWidget {
  const _WeeklyPerformanceCard({
    required this.hours,
    required this.hoursChangePct,
    required this.completed,
    required this.rejected,
    required this.cancelled,
    required this.completedTrend,
    required this.rejectedTrend,
    required this.cancelledTrend,
  });

  final double hours;
  final double hoursChangePct;
  final String completed;
  final String rejected;
  final String cancelled;
  final double completedTrend;
  final double rejectedTrend;
  final double cancelledTrend;

  @override
  Widget build(BuildContext context) {
    final maxHours = 80.0;
    final progress = (hours / maxHours).clamp(0.0, 1.0);
    final hoursUp = hoursChangePct >= 0;

    return SanadCard(
      padding: EdgeInsets.fromLTRB(14.w, 14.h, 14.w, 14.h),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            t('Weekly Performance'),
            style: _text(15, SanadColors.ink, weight: FontWeight.w700),
          ),
          SizedBox(height: 8.h),
          SizedBox(
            height: 150.h,
            width: double.infinity,
            child: CustomPaint(
              painter: _SemiGaugePainter(progress: progress),
              child: Center(
                child: Padding(
                  padding: EdgeInsets.only(top: 42.h),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            t('{hours} Hrs', {
                              'hours': hours.toStringAsFixed(0),
                            }),
                            style: _text(28, SanadColors.ink,
                                weight: FontWeight.w800),
                          ),
                          SizedBox(width: 6.w),
                          Container(
                            margin: EdgeInsets.only(top: 4.h),
                            padding: EdgeInsets.symmetric(
                              horizontal: 6.w,
                              vertical: 2.h,
                            ),
                            decoration: BoxDecoration(
                              color: hoursUp
                                  ? SanadColors.greenBg
                                  : SanadColors.dangerBg,
                              borderRadius: BorderRadius.circular(
                                  (SanadRadius.pill - 2).r),
                            ),
                            child: Text(
                              ltrText(
                                '${hoursUp ? '+' : ''}${hoursChangePct.toStringAsFixed(0)}%',
                              ),
                              style: _text(
                                10,
                                hoursUp
                                    ? SanadColors.green
                                    : SanadColors.danger,
                                weight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                      SizedBox(height: 4.h),
                      Text(
                        t('Total Hours Online This Week'),
                        style: _text(12, SanadColors.muted),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          SizedBox(height: 8.h),
          const Divider(height: 1, color: SanadColors.line),
          SizedBox(height: 12.h),
          Row(
            children: [
              Expanded(
                child: _PerfMetric(
                  label: t('Completed Jobs'),
                  value: completed,
                  trendPct: completedTrend,
                  // Higher completed is good → green up / red down
                  goodWhenUp: true,
                ),
              ),
              Expanded(
                child: _PerfMetric(
                  label: t('Rejected Jobs'),
                  value: rejected,
                  trendPct: rejectedTrend,
                  // Higher rejected is bad → red up / green down
                  goodWhenUp: false,
                ),
              ),
              Expanded(
                child: _PerfMetric(
                  label: t('Canceled Jobs'),
                  value: cancelled,
                  trendPct: cancelledTrend,
                  goodWhenUp: false,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _PerfMetric extends StatelessWidget {
  const _PerfMetric({
    required this.label,
    required this.value,
    required this.trendPct,
    required this.goodWhenUp,
  });

  final String label;
  final String value;
  final double trendPct;
  final bool goodWhenUp;

  @override
  Widget build(BuildContext context) {
    final up = trendPct > 0;
    final flat = trendPct.abs() < 0.01;
    final isGood = flat ? true : (up ? goodWhenUp : !goodWhenUp);
    final arrowColor = flat
        ? SanadColors.muted
        : (isGood ? SanadColors.online : SanadColors.danger);

    return Column(
      children: [
        Text(
          label,
          textAlign: TextAlign.center,
          style: _text(11, SanadColors.muted, weight: FontWeight.w600),
        ),
        SizedBox(height: 6.h),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text(
              value,
              style: _text(18, SanadColors.ink, weight: FontWeight.w800),
            ),
            if (!flat) ...[
              SizedBox(width: 4.w),
              Icon(
                up ? Icons.arrow_upward_rounded : Icons.arrow_downward_rounded,
                size: 14.r,
                color: arrowColor,
              ),
            ],
          ],
        ),
      ],
    );
  }
}

class _SemiGaugePainter extends CustomPainter {
  _SemiGaugePainter({required this.progress});
  final double progress;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height * 0.88);
    final radius = math.min(size.width / 2 - 12, size.height - 16);
    const start = math.pi;
    const sweep = math.pi;

    final bg = Paint()
      ..color = SanadColors.line
      ..style = PaintingStyle.stroke
      ..strokeWidth = 16
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius),
      start,
      sweep,
      false,
      bg,
    );

    final fg = Paint()
      ..color = SanadColors.red
      ..style = PaintingStyle.stroke
      ..strokeWidth = 16
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius),
      start,
      sweep * progress,
      false,
      fg,
    );
  }

  @override
  bool shouldRepaint(covariant _SemiGaugePainter oldDelegate) =>
      oldDelegate.progress != progress;
}

TextStyle _text(
  double size,
  Color color, {
  FontWeight weight = FontWeight.w400,
}) =>
    TextStyle(
      fontFamily: 'Poppins',
      fontSize: size.sp,
      fontWeight: weight,
      color: color,
    );
