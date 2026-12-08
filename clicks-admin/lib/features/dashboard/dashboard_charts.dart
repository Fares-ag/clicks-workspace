import 'dart:math' as math;

import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';

import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import 'dashboard_data.dart';

const _axisStyle = TextStyle(fontSize: 11, color: AppColors.muted);

/// White card with a title, as on the website.
class DashCard extends StatelessWidget {
  const DashCard({
    super.key,
    required this.title,
    required this.child,
    this.action,
    this.note,
    this.busy = false,
  });

  final String title;
  final Widget child;
  final Widget? action;

  /// Grey words under the title: what span the figures cover.
  final String? note;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    // The white card of the Journey look, as the cards above the charts.
    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            height: 2,
            child:
                busy
                    ? const LinearProgressIndicator(
                      minHeight: 2,
                      color: AppColors.primary,
                      backgroundColor: Colors.transparent,
                    )
                    : null,
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            title,
                            style: AdminTypography.body.copyWith(
                              fontWeight: FontWeight.w700,
                              fontSize: 16.5,
                              height: 1.3,
                              color: const Color(0xFF111827),
                            ),
                          ),
                          if ((note ?? '').isNotEmpty)
                            Text(
                              note!,
                              style: AdminTypography.body.copyWith(
                                fontSize: 13,
                                height: 1.35,
                                color: AppColors.greyText,
                              ),
                            ),
                        ],
                      ),
                    ),
                    if (action != null) action!,
                  ],
                ),
                const SizedBox(height: 10),
                child,
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The website's timeframe tabs (12 months / 30 days / 7 days / 24 hours).
class TimeframeTabs extends StatelessWidget {
  const TimeframeTabs({
    super.key,
    required this.value,
    required this.onChanged,
  });

  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(
        color: AppColors.selection,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        children: [
          for (final t in kTimeframes)
            Expanded(
              child: GestureDetector(
                onTap: () => onChanged(t.$1),
                child: Container(
                  height: 34,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color:
                        value == t.$1 ? AppColors.surface : Colors.transparent,
                    borderRadius: BorderRadius.circular(6),
                    boxShadow:
                        value == t.$1
                            ? const [
                              BoxShadow(
                                color: Color(0x14101828),
                                blurRadius: 2,
                              ),
                            ]
                            : null,
                  ),
                  child: Text(
                    t.$2,
                    style: AdminTypography.caption.copyWith(
                      fontWeight: FontWeight.w600,
                      color:
                          value == t.$1
                              ? AppColors.primary
                              : AppColors.textMuted,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _ChartPlaceholder extends StatelessWidget {
  const _ChartPlaceholder(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 160,
    child: Center(
      child: Text(
        text,
        style: AdminTypography.body.copyWith(color: AppColors.muted),
      ),
    ),
  );
}

Widget _bottomTitles(List<ChartPoint> points, double value, TitleMeta meta) {
  final i = value.round();
  if (i < 0 || i >= points.length || (value - i).abs() > 0.01) {
    return const SizedBox.shrink();
  }
  final step = labelStep(points.length);
  if (i % step != 0 && i != points.length - 1) return const SizedBox.shrink();
  // The last day always gets its label; the regular label just before it
  // gives way when the two would touch ("4 Dec5 Dec").
  final last = points.length - 1;
  if (i != last && i % step == 0 && last % step != 0 && last - i < step) {
    return const SizedBox.shrink();
  }
  return SideTitleWidget(
    meta: meta,
    child: Text(shortChartLabel(points[i].raw), style: _axisStyle),
  );
}

Widget _leftTitles(double value, TitleMeta meta) {
  if (value == meta.max && value != meta.min) return const SizedBox.shrink();
  return SideTitleWidget(
    meta: meta,
    child: Text(formatCount(value), style: _axisStyle),
  );
}

double _niceMax(double maxValue) {
  if (maxValue <= 0) return 5;
  final exp = math.pow(10, (math.log(maxValue) / math.ln10).floor()).toDouble();
  final f = maxValue / exp;
  final nice =
      f <= 1
          ? 1
          : f <= 2
          ? 2
          : f <= 5
          ? 5
          : 10;
  return nice * exp;
}

/// "Earnings" card: line chart, admins only.
class EarningsChart extends StatelessWidget {
  const EarningsChart({
    super.key,
    required this.points,
    required this.timeframe,
    required this.currency,
  });

  final List<ChartPoint>? points;
  final String timeframe;
  final String currency;

  @override
  Widget build(BuildContext context) {
    final pts = points;
    if (pts == null) return const _ChartPlaceholder('Loading…');
    if (pts.isEmpty) {
      return const _ChartPlaceholder('No earnings data for this period');
    }
    final top = _niceMax(pts.map((p) => p.value).reduce(math.max));
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Earnings of last ${timeframeLabel(timeframe)}',
          style: AdminTypography.caption,
        ),
        const SizedBox(height: 12),
        SizedBox(
          height: 220,
          child: LineChart(
            LineChartData(
              minX: 0,
              maxX: math.max(1, pts.length - 1).toDouble(),
              minY: 0,
              maxY: top,
              gridData: FlGridData(
                drawVerticalLine: false,
                horizontalInterval: top / 4,
                getDrawingHorizontalLine:
                    (_) =>
                        const FlLine(color: Color(0xFFF2F4F7), strokeWidth: 1),
              ),
              borderData: FlBorderData(show: false),
              titlesData: FlTitlesData(
                topTitles: const AxisTitles(),
                rightTitles: const AxisTitles(),
                leftTitles: AxisTitles(
                  sideTitles: SideTitles(
                    showTitles: true,
                    reservedSize: 44,
                    interval: top / 4,
                    getTitlesWidget: _leftTitles,
                  ),
                ),
                bottomTitles: AxisTitles(
                  sideTitles: SideTitles(
                    showTitles: true,
                    reservedSize: 26,
                    interval: 1,
                    getTitlesWidget: (v, m) => _bottomTitles(pts, v, m),
                  ),
                ),
              ),
              lineTouchData: LineTouchData(
                touchTooltipData: LineTouchTooltipData(
                  getTooltipColor: (_) => AppColors.textPrimary,
                  fitInsideHorizontally: true,
                  fitInsideVertically: true,
                  getTooltipItems:
                      (spots) => [
                        for (final s in spots)
                          LineTooltipItem(
                            '${pts[s.spotIndex].raw}\nEarnings: ${formatMoney(s.y, currency)}',
                            const TextStyle(color: Colors.white, fontSize: 12),
                          ),
                      ],
                ),
              ),
              lineBarsData: [
                LineChartBarData(
                  spots: [
                    for (var i = 0; i < pts.length; i++)
                      FlSpot(i.toDouble(), pts[i].value),
                  ],
                  isCurved: true,
                  preventCurveOverShooting: true,
                  color: AppColors.primary,
                  barWidth: 2,
                  dotData: FlDotData(
                    show: pts.length <= 31,
                    getDotPainter:
                        (_, _, _, _) => FlDotCirclePainter(
                          radius: 3,
                          color: AppColors.primary,
                          strokeWidth: 0,
                        ),
                  ),
                  belowBarData: BarAreaData(
                    show: true,
                    color: AppColors.primary.withValues(alpha: 0.06),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// "Job Completion Trends": bar chart, every ops role.
class JobCompletionChart extends StatelessWidget {
  const JobCompletionChart({
    super.key,
    required this.points,
    required this.timeframe,
  });

  final List<ChartPoint>? points;
  final String timeframe;

  @override
  Widget build(BuildContext context) {
    final pts = points;
    if (pts == null) return const _ChartPlaceholder('Loading…');
    if (pts.isEmpty) {
      return const _ChartPlaceholder('No job data for this period');
    }
    // Job counts: whole numbers on the axis (1, 2, 3…, never 1.25).
    final top = math.max(
      5.0,
      _niceMax(pts.map((p) => p.value).reduce(math.max)),
    );
    final barWidth = (220 / pts.length).clamp(3.0, 18.0);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Analytics of last ${timeframeLabel(timeframe)}',
          style: AdminTypography.caption,
        ),
        const SizedBox(height: 12),
        SizedBox(
          height: 220,
          child: BarChart(
            BarChartData(
              minY: 0,
              maxY: top,
              gridData: FlGridData(
                drawVerticalLine: false,
                horizontalInterval: top / 4,
                getDrawingHorizontalLine:
                    (_) =>
                        const FlLine(color: Color(0xFFF2F4F7), strokeWidth: 1),
              ),
              borderData: FlBorderData(show: false),
              titlesData: FlTitlesData(
                topTitles: const AxisTitles(),
                rightTitles: const AxisTitles(),
                leftTitles: AxisTitles(
                  sideTitles: SideTitles(
                    showTitles: true,
                    reservedSize: 32,
                    interval: top / 5,
                    getTitlesWidget: _leftTitles,
                  ),
                ),
                bottomTitles: AxisTitles(
                  sideTitles: SideTitles(
                    showTitles: true,
                    reservedSize: 26,
                    getTitlesWidget: (v, m) => _bottomTitles(pts, v, m),
                  ),
                ),
              ),
              barTouchData: BarTouchData(
                touchTooltipData: BarTouchTooltipData(
                  getTooltipColor: (_) => AppColors.textPrimary,
                  fitInsideHorizontally: true,
                  fitInsideVertically: true,
                  getTooltipItem:
                      (group, _, rod, _) => BarTooltipItem(
                        '${pts[group.x].raw}\nTotal No. of jobs: ${formatCount(rod.toY)}',
                        const TextStyle(color: Colors.white, fontSize: 12),
                      ),
                ),
              ),
              barGroups: [
                for (var i = 0; i < pts.length; i++)
                  BarChartGroupData(
                    x: i,
                    barRods: [
                      BarChartRodData(
                        toY: pts[i].value,
                        width: barWidth,
                        color: AppColors.primary,
                        borderRadius: BorderRadius.vertical(
                          top: Radius.circular(math.min(6, barWidth / 2)),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

const _completedColor = Color(0xFFEBC4C4);
const _inProgressColor = Color(0xFFC45A5A);
const _cancelledColor = Color(0xFF7A1919);

class _LegendDot extends StatelessWidget {
  const _LegendDot(this.color, this.label);
  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Container(
        width: 10,
        height: 10,
        decoration: BoxDecoration(color: color, shape: BoxShape.circle),
      ),
      const SizedBox(width: 6),
      Text(label, style: AdminTypography.caption),
    ],
  );
}

/// "Technician Performance": stacked bars per technician, admins only.
class TechPerformanceChart extends StatelessWidget {
  const TechPerformanceChart({super.key, required this.rows});

  final List<TechPerformanceRow>? rows;

  @override
  Widget build(BuildContext context) {
    final data = rows;
    if (data == null) return const _ChartPlaceholder('Loading…');
    if (data.isEmpty) return const _ChartPlaceholder('No technician data yet');
    // Website: domain [0, dataMax + 10].
    final top = _niceMax(
      data.map((r) => r.stacked).reduce(math.max).toDouble() + 10,
    );
    final chart = BarChart(
      BarChartData(
        minY: 0,
        maxY: top,
        gridData: FlGridData(
          drawVerticalLine: false,
          horizontalInterval: top / 5,
          getDrawingHorizontalLine:
              (_) => const FlLine(color: Color(0xFFF2F4F7), strokeWidth: 1),
        ),
        borderData: FlBorderData(show: false),
        titlesData: FlTitlesData(
          topTitles: const AxisTitles(),
          rightTitles: const AxisTitles(),
          leftTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 32,
              interval: top / 5,
              getTitlesWidget: _leftTitles,
            ),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 26,
              getTitlesWidget: (v, meta) {
                final i = v.round();
                if (i < 0 || i >= data.length) return const SizedBox.shrink();
                final first = data[i].name.split(' ').first;
                return SideTitleWidget(
                  meta: meta,
                  child: SizedBox(
                    width: 56,
                    child: Text(
                      first,
                      style: _axisStyle,
                      textAlign: TextAlign.center,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                );
              },
            ),
          ),
        ),
        barTouchData: BarTouchData(
          touchTooltipData: BarTouchTooltipData(
            getTooltipColor: (_) => AppColors.textPrimary,
            fitInsideHorizontally: true,
            fitInsideVertically: true,
            maxContentWidth: 180,
            getTooltipItem: (group, _, _, _) {
              final r = data[group.x];
              return BarTooltipItem(
                '${r.name}\nCompleted: ${r.completed}\n'
                'InProgress: ${r.inProgress}\nCancelled: ${r.cancelled}',
                const TextStyle(color: Colors.white, fontSize: 12),
              );
            },
          ),
        ),
        barGroups: [
          for (var i = 0; i < data.length; i++)
            BarChartGroupData(
              x: i,
              barRods: [
                BarChartRodData(
                  toY: data[i].stacked.toDouble(),
                  width: 22,
                  color: Colors.transparent,
                  borderRadius: const BorderRadius.vertical(
                    top: Radius.circular(6),
                  ),
                  rodStackItems: [
                    BarChartRodStackItem(
                      0,
                      data[i].completed.toDouble(),
                      _completedColor,
                    ),
                    BarChartRodStackItem(
                      data[i].completed.toDouble(),
                      (data[i].completed + data[i].inProgress).toDouble(),
                      _inProgressColor,
                    ),
                    BarChartRodStackItem(
                      (data[i].completed + data[i].inProgress).toDouble(),
                      data[i].stacked.toDouble(),
                      _cancelledColor,
                    ),
                  ],
                ),
              ],
            ),
        ],
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Wrap(
          spacing: 14,
          runSpacing: 6,
          children: [
            _LegendDot(_completedColor, 'Completed'),
            _LegendDot(_inProgressColor, 'In progress'),
            _LegendDot(_cancelledColor, 'Cancelled'),
          ],
        ),
        const SizedBox(height: 12),
        LayoutBuilder(
          builder: (context, c) {
            final wanted = 40.0 + data.length * 64;
            if (wanted <= c.maxWidth) {
              return SizedBox(height: 240, child: chart);
            }
            // Many technicians: the chart scrolls inside its card.
            return SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: SizedBox(width: wanted, height: 240, child: chart),
            );
          },
        ),
      ],
    );
  }
}

/// "Job Status Distribution": doughnut + legend.
class JobStatusPie extends StatefulWidget {
  const JobStatusPie({super.key, required this.slices, required this.total});

  final List<StatusSlice> slices;
  final int total;

  @override
  State<JobStatusPie> createState() => _JobStatusPieState();
}

class _JobStatusPieState extends State<JobStatusPie> {
  int _active = 0;

  @override
  Widget build(BuildContext context) {
    final shown = widget.slices.where((s) => s.value > 0).toList();
    return Column(
      children: [
        SizedBox(
          height: 190,
          child: Stack(
            alignment: Alignment.center,
            children: [
              if (shown.isEmpty)
                Container(
                  width: 160,
                  height: 160,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.all(color: AppColors.selection, width: 20),
                  ),
                )
              else
                PieChart(
                  PieChartData(
                    centerSpaceRadius: 60,
                    sectionsSpace: 1,
                    startDegreeOffset: -90,
                    pieTouchData: PieTouchData(
                      touchCallback: (event, response) {
                        final i = response?.touchedSection?.touchedSectionIndex;
                        if (i != null && i >= 0 && i != _active) {
                          setState(() => _active = i);
                        }
                      },
                    ),
                    sections: [
                      for (var i = 0; i < shown.length; i++)
                        PieChartSectionData(
                          value: shown[i].value.toDouble(),
                          color: shown[i].color,
                          radius: i == _active ? 30 : 20,
                          showTitle: false,
                        ),
                    ],
                  ),
                ),
              Text(
                '${widget.total} Jobs',
                style: AdminTypography.body.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        for (final s in widget.slices)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(
              children: [
                Container(
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(
                    color: s.color,
                    shape: BoxShape.circle,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(child: Text(s.label, style: AdminTypography.body)),
                Text(
                  '${s.percentage}%',
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}
