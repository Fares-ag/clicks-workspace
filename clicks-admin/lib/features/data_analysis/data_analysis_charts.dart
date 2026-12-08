import 'dart:math' as math;

import 'package:fl_chart/fl_chart.dart';
import 'package:flutter/material.dart';

import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../../core/theme/app_spacing.dart';
import 'data_analysis_logic.dart';

/// Charts and cards of the Data Analysis page, one per card, full width.
///
/// As on the website every chart shows ONE measure in the one brand red;
/// the only other colours are the green and red of a change against the
/// previous period, which always carry an arrow and words too. Tap a bar,
/// point or square to read its number under the chart.

const _red = AppColors.primary;
const _ink3 = Color(0xFF667085);
const _grid = Color(0xFFEEF0F3);
const _tooltipBg = Color(0xFF252525);

TextStyle get _small =>
    AdminTypography.caption.copyWith(color: _ink3, fontSize: 11);

class DaCard extends StatelessWidget {
  const DaCard({
    super.key,
    required this.title,
    this.subtitle,
    this.action,
    required this.child,
  });

  final String title;
  final String? subtitle;
  final Widget? action;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.all(14),
      decoration: AppDecorations.card(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(title, style: AdminTypography.heading.copyWith(fontSize: 16)),
          if (subtitle != null && subtitle!.isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              subtitle!,
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
          ],
          if (action != null) ...[const SizedBox(height: 8), action!],
          const SizedBox(height: 12),
          child,
        ],
      ),
    );
  }
}

class DaEmpty extends StatelessWidget {
  const DaEmpty([this.text = 'No rows for this filter.', Key? key])
    : super(key: key);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 16),
    child: Text(
      text,
      textAlign: TextAlign.center,
      style: AdminTypography.caption.copyWith(color: AppColors.muted),
    ),
  );
}

/// A line under a chart with the number of what was tapped.
class _Readout extends StatelessWidget {
  const _Readout({
    required this.title,
    required this.value,
    required this.hint,
  });
  final String? title;
  final String? value;
  final String hint;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: AppColors.selection,
        borderRadius: BorderRadius.circular(AppRadii.md),
      ),
      child:
          title == null
              ? Text(hint, style: _small)
              : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title!,
                    style: AdminTypography.caption.copyWith(
                      fontWeight: FontWeight.w600,
                      color: AppColors.textPrimary,
                    ),
                  ),
                  Text(
                    value ?? '',
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.textPrimary,
                    ),
                  ),
                ],
              ),
    );
  }
}

// --- Headline numbers --------------------------------------------------------

class DaDelta extends StatelessWidget {
  const DaDelta({super.key, required this.value});
  final dynamic value;

  @override
  Widget build(BuildContext context) {
    if (value == null) return const SizedBox.shrink();
    final n = numOf(value);
    final up = n > 0.05;
    final down = n < -0.05;
    final color =
        up ? AppColors.success : (down ? AppColors.danger : AppColors.muted);
    final arrow = up ? '▲' : (down ? '▼' : '•');
    final shown =
        n.abs() >= 1000
            ? '${formatNumber(n.abs().round())}%'
            : '${n.abs().toStringAsFixed(1)}%';
    return Text.rich(
      TextSpan(
        children: [
          TextSpan(
            text: '$arrow ',
            style: TextStyle(color: color, fontSize: 10),
          ),
          TextSpan(
            text: '${up ? 'Up ' : (down ? 'Down ' : '')}$shown ',
            style: TextStyle(color: color, fontWeight: FontWeight.w600),
          ),
          const TextSpan(text: 'vs previous period'),
        ],
      ),
      style: _small,
    );
  }
}

class _Sparkline extends StatelessWidget {
  const _Sparkline(this.values);
  final List<double> values;

  @override
  Widget build(BuildContext context) {
    if (values.length < 2) return const SizedBox.shrink();
    return SizedBox(
      width: 64,
      height: 24,
      child: CustomPaint(painter: _SparkPainter(values)),
    );
  }
}

class _SparkPainter extends CustomPainter {
  _SparkPainter(this.values);
  final List<double> values;

  @override
  void paint(Canvas canvas, Size size) {
    const pad = 2.0;
    final mx = values.reduce(math.max);
    final mn = values.reduce(math.min);
    final span = (mx - mn) == 0 ? 1 : mx - mn;
    final pts = [
      for (var i = 0; i < values.length; i++)
        Offset(
          pad + i * (size.width - pad * 2) / (values.length - 1),
          size.height - pad - (values[i] - mn) / span * (size.height - pad * 2),
        ),
    ];
    final line = Path()..moveTo(pts.first.dx, pts.first.dy);
    for (final p in pts.skip(1)) {
      line.lineTo(p.dx, p.dy);
    }
    final area =
        Path.from(line)
          ..lineTo(pts.last.dx, size.height)
          ..lineTo(pts.first.dx, size.height)
          ..close();
    canvas.drawPath(area, Paint()..color = _red.withValues(alpha: 0.08));
    canvas.drawPath(
      line,
      Paint()
        ..color = _red
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.6
        ..strokeJoin = StrokeJoin.round,
    );
    canvas.drawCircle(pts.last, 2.5, Paint()..color = _red);
  }

  @override
  bool shouldRepaint(_SparkPainter old) => old.values != values;
}

class KpiTile extends StatelessWidget {
  const KpiTile({
    super.key,
    required this.label,
    required this.value,
    this.change,
    this.spark,
    this.note,
  });

  final String label;
  final String value;
  final dynamic change;
  final List<double>? spark;
  final String? note;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: AppDecorations.card(),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(child: Text(label, style: AdminTypography.label)),
              if (spark != null) _Sparkline(spark!),
            ],
          ),
          const SizedBox(height: 4),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              style: AdminTypography.heading.copyWith(
                fontSize: 20,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          const SizedBox(height: 2),
          if (change != null)
            DaDelta(value: change)
          else if (note != null)
            Text(note!, style: _small),
        ],
      ),
    );
  }
}

// --- Ranked bars ---------------------------------------------------------------

class DaColumn {
  const DaColumn(this.title, this.render);
  final String title;
  final String Function(Map row) render;
}

final shareColumn = DaColumn('Share', (r) => shareText(r['share']));
final revenueColumn = DaColumn('Revenue', (r) => formatMoney(r['revenue']));
final ticketColumn = DaColumn('Avg ticket', (r) => formatMoney(r['avgTicket']));

/// A ranked list whose first number is also drawn as a bar; the other
/// numbers are written under it.
class BarList extends StatelessWidget {
  const BarList({
    super.key,
    required this.rows,
    required this.labelKey,
    this.labelTitle = '',
    this.subKey,
    this.valueKey = 'count',
    this.valueTitle = 'Jobs',
    this.valueFormat = formatNumber,
    this.columns = const [],
    this.limit = 8,
    this.empty = 'No rows for this filter.',
    this.onRowTap,
  });

  final List<Map> rows;
  final String labelKey;
  final String labelTitle;
  final String? subKey;
  final String valueKey;
  final String valueTitle;
  final String Function(dynamic) valueFormat;
  final List<DaColumn> columns;
  final int limit;
  final String empty;
  final void Function(Map row)? onRowTap;

  @override
  Widget build(BuildContext context) {
    final data = rows.take(limit).toList();
    if (data.isEmpty) return DaEmpty(empty);
    final max = math.max(
      1.0,
      data.map((r) => numOf(r[valueKey])).fold<double>(0, math.max),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            Expanded(child: Text(labelTitle, style: _small)),
            Text(valueTitle, style: _small),
          ],
        ),
        const Divider(height: 10, color: AppColors.border),
        for (var i = 0; i < data.length; i++) _row(data[i], max),
      ],
    );
  }

  Widget _row(Map row, double max) {
    final value = numOf(row[valueKey]);
    final label = (row[labelKey] ?? '').toString().trim();
    final shown = label.isEmpty ? 'Unmapped' : label;
    final sub = subKey == null ? '' : (row[subKey] ?? '').toString().trim();
    final showSub = sub.isNotEmpty && sub.toLowerCase() != shown.toLowerCase();
    final extra = columns
        .map((c) => '${c.title} ${c.render(row)}')
        .join('  ·  ');
    final content = Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Text.rich(
                  TextSpan(
                    children: [
                      TextSpan(
                        text: shown,
                        style: AdminTypography.caption.copyWith(
                          fontSize: 13,
                          color: AppColors.textPrimary,
                          fontWeight: FontWeight.w500,
                        ),
                      ),
                      if (showSub) TextSpan(text: '  $sub', style: _small),
                    ],
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                valueFormat(value),
                style: AdminTypography.caption.copyWith(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: AppColors.textPrimary,
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          LayoutBuilder(
            builder:
                (context, c) => Align(
                  alignment: Alignment.centerLeft,
                  child: Container(
                    height: 6,
                    width:
                        value > 0 ? math.max(3.0, c.maxWidth * value / max) : 0,
                    decoration: BoxDecoration(
                      color: _red,
                      borderRadius: BorderRadius.circular(3),
                    ),
                  ),
                ),
          ),
          if (extra.isNotEmpty) ...[
            const SizedBox(height: 3),
            Text(extra, style: _small),
          ],
        ],
      ),
    );
    if (onRowTap == null) return content;
    return InkWell(onTap: () => onRowTap!(row), child: content);
  }
}

// --- Trend ---------------------------------------------------------------------

class _Measure {
  const _Measure(this.id, this.label, this.format);
  final String id;
  final String label;
  final String Function(dynamic) format;
}

const _measures = <_Measure>[
  _Measure('jobs', 'Jobs', formatNumber),
  _Measure('revenue', 'Revenue', formatMoney),
  _Measure('avgTicket', 'Avg ticket', formatMoney),
];

double _niceStep(double max, {int ticks = 4}) {
  if (max <= 0) return 1;
  final raw = max / ticks;
  final mag = math.pow(10, (math.log(raw) / math.ln10).floor()).toDouble();
  final norm = raw / mag;
  final nice = norm <= 1 ? 1 : (norm <= 2 ? 2 : (norm <= 5 ? 5 : 10));
  return math.max(1, nice * mag);
}

class TrendCard extends StatefulWidget {
  const TrendCard({super.key, required this.trend});
  final Map? trend;

  @override
  State<TrendCard> createState() => _TrendCardState();
}

class _TrendCardState extends State<TrendCard> {
  String _measure = 'jobs';
  int? _selected;

  @override
  void didUpdateWidget(TrendCard old) {
    super.didUpdateWidget(old);
    if (old.trend != widget.trend) _selected = null;
  }

  @override
  Widget build(BuildContext context) {
    final items = mapList(widget.trend?['items']);
    final grain = (widget.trend?['grain'] ?? 'day').toString();
    final grainWord =
        grain == 'week' ? 'week' : (grain == 'month' ? 'month' : 'day');
    final hasPartial = items.any((r) => r['partial'] == true);
    final m = _measures.firstWhere((x) => x.id == _measure);
    return DaCard(
      title: 'Jobs and revenue over time',
      subtitle:
          'One point per $grainWord, Qatar time'
          '${hasPartial ? '. A hollow point is a $grainWord only partly inside the period' : ''}',
      action: SegmentedButton<String>(
        showSelectedIcon: false,
        style: const ButtonStyle(
          visualDensity: VisualDensity.compact,
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        ),
        segments: [
          for (final x in _measures)
            ButtonSegment(value: x.id, label: Text(x.label)),
        ],
        selected: {_measure},
        onSelectionChanged: (s) => setState(() => _measure = s.first),
      ),
      child:
          items.length < 2
              ? const DaEmpty('Not enough days in this period to draw a trend.')
              : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SizedBox(height: 220, child: _chart(items, m, grainWord)),
                  _readout(items, grainWord),
                ],
              ),
    );
  }

  Widget _readout(List<Map> items, String grainWord) {
    final i = _selected;
    if (i == null || i >= items.length) {
      return const _Readout(
        title: null,
        value: null,
        hint: 'Tap a point to see its numbers.',
      );
    }
    final r = items[i];
    final parts = _measures
        .map((x) => '${x.label} ${x.format(r[x.id])}')
        .join(' · ');
    return _Readout(
      title:
          '${r['label']}${r['partial'] == true ? ' (part of the $grainWord)' : ''}',
      value: parts,
      hint: '',
    );
  }

  Widget _chart(List<Map> items, _Measure m, String grainWord) {
    final values = [for (final r in items) numOf(r[m.id])];
    final maxV = values.fold<double>(0, math.max);
    final step = _niceStep(maxV);
    final maxY = (maxV / step).ceil() * step;
    final labelEvery = math.max(1, (items.length / 4).ceil());
    final manyPoints = items.length > 14;
    return LineChart(
      LineChartData(
        minY: 0,
        maxY: maxY == 0 ? 1 : maxY,
        minX: 0,
        maxX: (items.length - 1).toDouble(),
        gridData: FlGridData(
          drawVerticalLine: false,
          horizontalInterval: step,
          getDrawingHorizontalLine:
              (_) => const FlLine(color: _grid, strokeWidth: 1),
        ),
        borderData: FlBorderData(show: false),
        titlesData: FlTitlesData(
          topTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          rightTitles: const AxisTitles(
            sideTitles: SideTitles(showTitles: false),
          ),
          leftTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 40,
              interval: step,
              getTitlesWidget:
                  (v, meta) => SideTitleWidget(
                    meta: meta,
                    child: Text(compactNumber(v), style: _small),
                  ),
            ),
          ),
          bottomTitles: AxisTitles(
            sideTitles: SideTitles(
              showTitles: true,
              reservedSize: 24,
              interval: 1,
              getTitlesWidget: (v, meta) {
                final i = v.round();
                if (v != i.toDouble() ||
                    i < 0 ||
                    i >= items.length ||
                    i % labelEvery != 0) {
                  return const SizedBox.shrink();
                }
                return SideTitleWidget(
                  meta: meta,
                  child: Text('${items[i]['label']}', style: _small),
                );
              },
            ),
          ),
        ),
        lineTouchData: LineTouchData(
          touchCallback: (event, resp) {
            final spots = resp?.lineBarSpots;
            if (!event.isInterestedForInteractions ||
                spots == null ||
                spots.isEmpty) {
              return;
            }
            final i = spots.first.spotIndex;
            if (i != _selected) setState(() => _selected = i);
          },
          touchTooltipData: LineTouchTooltipData(
            getTooltipColor: (_) => _tooltipBg,
            fitInsideHorizontally: true,
            fitInsideVertically: true,
            getTooltipItems:
                (spots) => [
                  for (final s in spots)
                    LineTooltipItem(
                      '${items[s.spotIndex]['label']}\n${m.label} ${m.format(items[s.spotIndex][m.id])}',
                      const TextStyle(
                        color: Colors.white,
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                ],
          ),
        ),
        lineBarsData: [
          LineChartBarData(
            spots: [
              for (var i = 0; i < values.length; i++)
                FlSpot(i.toDouble(), values[i]),
            ],
            isCurved: true,
            curveSmoothness: 0.2,
            preventCurveOverShooting: true,
            color: _red,
            barWidth: 2,
            isStrokeCapRound: true,
            belowBarData: BarAreaData(
              show: true,
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  _red.withValues(alpha: 0.16),
                  _red.withValues(alpha: 0.01),
                ],
              ),
            ),
            dotData: FlDotData(
              checkToShowDot: (spot, _) {
                final i = spot.x.round();
                final partial =
                    i >= 0 && i < items.length && items[i]['partial'] == true;
                return partial || !manyPoints;
              },
              getDotPainter: (spot, _, __, i) {
                final partial =
                    i >= 0 && i < items.length && items[i]['partial'] == true;
                return partial
                    ? FlDotCirclePainter(
                      radius: 4,
                      color: Colors.white,
                      strokeWidth: 2,
                      strokeColor: _red,
                    )
                    : FlDotCirclePainter(
                      radius: 3,
                      color: _red,
                      strokeWidth: 1.5,
                      strokeColor: Colors.white,
                    );
              },
            ),
          ),
        ],
      ),
      duration: Duration.zero,
    );
  }
}

// --- Columns: hours of the day, days of the week -------------------------------

class _ColumnItem {
  const _ColumnItem(this.label, this.tip, this.count, this.revenue);
  final String label;
  final String tip;
  final double count;
  final dynamic revenue;
}

class _ColumnsChart extends StatefulWidget {
  const _ColumnsChart({required this.data, this.labelEvery = 1});
  final List<_ColumnItem> data;
  final int labelEvery;

  @override
  State<_ColumnsChart> createState() => _ColumnsChartState();
}

class _ColumnsChartState extends State<_ColumnsChart> {
  int? _selected;

  @override
  void didUpdateWidget(_ColumnsChart old) {
    super.didUpdateWidget(old);
    if (old.data != widget.data) _selected = null;
  }

  @override
  Widget build(BuildContext context) {
    final data = widget.data;
    final maxV = data.fold<double>(0, (m, d) => math.max(m, d.count));
    final step = _niceStep(maxV);
    final maxY = math.max(step, (maxV / step).ceil() * step);
    final sel = _selected;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 200,
          child: LayoutBuilder(
            builder: (context, c) {
              final slot = (c.maxWidth - 34) / data.length;
              final width = (slot * 0.62).clamp(4.0, 24.0);
              // A thumb is wider than a bar: the whole slot, top to
              // bottom, counts as a tap on its bar.
              final reach = ((slot - width) / 2).clamp(0.0, 40.0);
              return BarChart(
                BarChartData(
                  maxY: maxY,
                  alignment: BarChartAlignment.spaceAround,
                  gridData: FlGridData(
                    drawVerticalLine: false,
                    horizontalInterval: step,
                    getDrawingHorizontalLine:
                        (_) => const FlLine(color: _grid, strokeWidth: 1),
                  ),
                  borderData: FlBorderData(show: false),
                  titlesData: FlTitlesData(
                    topTitles: const AxisTitles(
                      sideTitles: SideTitles(showTitles: false),
                    ),
                    rightTitles: const AxisTitles(
                      sideTitles: SideTitles(showTitles: false),
                    ),
                    leftTitles: AxisTitles(
                      sideTitles: SideTitles(
                        showTitles: true,
                        reservedSize: 34,
                        interval: step,
                        getTitlesWidget:
                            (v, meta) => SideTitleWidget(
                              meta: meta,
                              child: Text(compactNumber(v), style: _small),
                            ),
                      ),
                    ),
                    bottomTitles: AxisTitles(
                      sideTitles: SideTitles(
                        showTitles: true,
                        reservedSize: 22,
                        getTitlesWidget: (v, meta) {
                          final i = v.round();
                          if (i < 0 ||
                              i >= data.length ||
                              i % widget.labelEvery != 0) {
                            return const SizedBox.shrink();
                          }
                          return SideTitleWidget(
                            meta: meta,
                            child: Text(data[i].label, style: _small),
                          );
                        },
                      ),
                    ),
                  ),
                  barTouchData: BarTouchData(
                    allowTouchBarBackDraw: true,
                    touchExtraThreshold: EdgeInsets.symmetric(
                      horizontal: reach,
                    ),
                    touchCallback: (event, resp) {
                      final spot = resp?.spot;
                      if (!event.isInterestedForInteractions || spot == null) {
                        return;
                      }
                      final i = spot.touchedBarGroupIndex;
                      if (i != _selected) setState(() => _selected = i);
                    },
                    touchTooltipData: BarTouchTooltipData(
                      getTooltipColor: (_) => _tooltipBg,
                      fitInsideHorizontally: true,
                      fitInsideVertically: true,
                      getTooltipItem:
                          (group, gi, rod, ri) => BarTooltipItem(
                            '${data[gi].tip}\n${formatNumber(data[gi].count)} jobs',
                            const TextStyle(
                              color: Colors.white,
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                    ),
                  ),
                  barGroups: [
                    for (var i = 0; i < data.length; i++)
                      BarChartGroupData(
                        x: i,
                        barRods: [
                          BarChartRodData(
                            toY: data[i].count,
                            color: sel == i ? AppColors.primaryDeep : _red,
                            width: width,
                            borderRadius: const BorderRadius.vertical(
                              top: Radius.circular(4),
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
                duration: Duration.zero,
              );
            },
          ),
        ),
        _Readout(
          title: sel == null || sel >= data.length ? null : data[sel].tip,
          value:
              sel == null || sel >= data.length
                  ? null
                  : '${formatNumber(data[sel].count)} jobs'
                      '${data[sel].revenue != null ? ' · Revenue ${formatMoney(data[sel].revenue)}' : ''}',
          hint: 'Tap a bar to see its numbers.',
        ),
      ],
    );
  }
}

class HourCard extends StatelessWidget {
  const HourCard({super.key, required this.hours});
  final dynamic hours;

  @override
  Widget build(BuildContext context) {
    final data = [
      for (final r in mapList(hours))
        _ColumnItem(
          numOf(r['hour']).round().toString().padLeft(2, '0'),
          '${formatHour(numOf(r['hour']).round())}–${formatHour((numOf(r['hour']).round() + 1) % 24)}',
          numOf(r['count']),
          r['revenue'],
        ),
    ];
    _ColumnItem? peak;
    for (final d in data) {
      if (d.count > (peak?.count ?? 0)) peak = d;
    }
    return DaCard(
      title: 'Hour of day (Qatar)',
      subtitle:
          peak == null
              ? ''
              : 'Peak hour: ${peak.tip} with ${formatNumber(peak.count)} jobs',
      child:
          data.any((d) => d.count > 0)
              ? _ColumnsChart(data: data, labelEvery: 3)
              : const DaEmpty('No hourly data.'),
    );
  }
}

class WeekdayCard extends StatelessWidget {
  const WeekdayCard({super.key, required this.weekdays});
  final dynamic weekdays;

  @override
  Widget build(BuildContext context) {
    final rows = mapList(weekdays);
    final data = [
      for (var i = 0; i < rows.length; i++)
        _ColumnItem(
          i < 7 ? kWeekdays[i] : (rows[i]['label'] ?? '').toString(),
          i < 7 ? kWeekdaysLong[i] : (rows[i]['label'] ?? '').toString(),
          numOf(rows[i]['count']),
          rows[i]['revenue'],
        ),
    ];
    _ColumnItem? peak;
    for (final d in data) {
      if (d.count > (peak?.count ?? 0)) peak = d;
    }
    return DaCard(
      title: 'Day of week (Qatar)',
      subtitle:
          peak == null
              ? ''
              : 'Busiest day: ${peak.tip} with ${formatNumber(peak.count)} jobs',
      child:
          data.any((d) => d.count > 0)
              ? _ColumnsChart(data: data)
              : const DaEmpty('No weekday data.'),
    );
  }
}

// --- Busiest times: weekday x hour ---------------------------------------------

class _HeatLegend extends StatelessWidget {
  const _HeatLegend();

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Text('Fewer jobs', style: _small),
        const SizedBox(width: 6),
        for (final c in kHeatSteps)
          Container(width: 14, height: 8, color: Color(c)),
        const SizedBox(width: 6),
        Text('More', style: _small),
      ],
    );
  }
}

class BusyTimesCard extends StatefulWidget {
  const BusyTimesCard({
    super.key,
    required this.time,
    this.title = 'Busiest times',
  });
  final Map? time;
  final String title;

  @override
  State<BusyTimesCard> createState() => _BusyTimesCardState();
}

class _BusyTimesCardState extends State<BusyTimesCard> {
  (int, int)? _hit;

  @override
  Widget build(BuildContext context) {
    final raw = widget.time?['matrix'];
    final matrix = <List<double>>[
      if (raw is List)
        for (final row in raw)
          [
            if (row is List)
              for (final c in row) numOf(c),
          ],
    ];
    var max = 0.0;
    for (final row in matrix) {
      for (final c in row) {
        if (c > max) max = c;
      }
    }
    final busiest = busiestTime(widget.time);
    final subtitle =
        busiest != null
            ? 'Busiest: ${weekdayLong(busiest['weekday'], busiest['label'])} around '
                '${formatHour(numOf(busiest['hour']).round())} (${formatNumber(busiest['count'])} jobs)'
            : 'Day of week against hour of day, Qatar time';
    final hit = _hit;
    return DaCard(
      title: widget.title,
      subtitle: subtitle,
      action: const _HeatLegend(),
      child:
          max == 0
              ? const DaEmpty('No jobs with a time in this period.')
              : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  LayoutBuilder(
                    builder: (context, c) {
                      const dayW = 32.0;
                      final cell = (c.maxWidth - dayW) / 24;
                      return GestureDetector(
                        onTapDown: (d) {
                          final p = d.localPosition;
                          final h = ((p.dx - dayW) / cell).floor();
                          final day = ((p.dy - 16) / (cell + 2)).floor();
                          if (h < 0 ||
                              h >= 24 ||
                              day < 0 ||
                              day >= matrix.length) {
                            return;
                          }
                          setState(() => _hit = (day, h));
                        },
                        child: Column(
                          children: [
                            SizedBox(
                              height: 16,
                              child: Row(
                                children: [
                                  const SizedBox(width: dayW),
                                  for (var h = 0; h < 24; h++)
                                    SizedBox(
                                      width: cell,
                                      child: Text(
                                        h % 3 == 0
                                            ? h.toString().padLeft(2, '0')
                                            : '',
                                        style: _small.copyWith(fontSize: 9),
                                        overflow: TextOverflow.visible,
                                        softWrap: false,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            for (var d = 0; d < matrix.length; d++)
                              SizedBox(
                                height: cell + 2,
                                child: Row(
                                  children: [
                                    SizedBox(
                                      width: dayW,
                                      child: Text(
                                        d < 7 ? kWeekdays[d] : '',
                                        style: _small,
                                      ),
                                    ),
                                    for (var h = 0; h < 24; h++)
                                      Container(
                                        width: cell,
                                        height: cell,
                                        margin: const EdgeInsets.symmetric(
                                          vertical: 1,
                                        ),
                                        decoration: BoxDecoration(
                                          color: Color(
                                            heatShade(
                                              h < matrix[d].length
                                                  ? matrix[d][h]
                                                  : 0,
                                              max,
                                            ),
                                          ),
                                          border:
                                              hit == (d, h)
                                                  ? Border.all(
                                                    color:
                                                        AppColors.textPrimary,
                                                    width: 1.5,
                                                  )
                                                  : null,
                                        ),
                                      ),
                                  ],
                                ),
                              ),
                          ],
                        ),
                      );
                    },
                  ),
                  _Readout(
                    title:
                        hit == null
                            ? null
                            : '${hit.$1 < 7 ? kWeekdaysLong[hit.$1] : ''} ${formatHour(hit.$2)}–${formatHour((hit.$2 + 1) % 24)}',
                    value:
                        hit == null
                            ? null
                            : () {
                              final n =
                                  hit.$2 < matrix[hit.$1].length
                                      ? matrix[hit.$1][hit.$2]
                                      : 0;
                              return '${formatNumber(n)} ${n == 1 ? 'job' : 'jobs'}';
                            }(),
                    hint: 'Tap a square to see its number.',
                  ),
                ],
              ),
    );
  }
}

// --- Ratings, speed, customers -------------------------------------------------

class RatingsCard extends StatelessWidget {
  const RatingsCard({super.key, required this.ratings});
  final Map? ratings;

  @override
  Widget build(BuildContext context) {
    final r = ratings;
    final rated = numOf(r?['rated']);
    final rows = mapList(r?['distribution'])
      ..sort((a, b) => numOf(b['stars']).compareTo(numOf(a['stars'])));
    final max = math.max(
      1.0,
      rows.fold<double>(0, (m, x) => math.max(m, numOf(x['count']))),
    );
    return DaCard(
      title: 'Customer ratings',
      subtitle:
          rated > 0
              ? '${formatNumber(r?['ratedShare'])}% of jobs were rated'
              : '',
      child:
          rated == 0
              ? const DaEmpty('No ratings in this period.')
              : Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    width: 90,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          numOf(r?['average']).toStringAsFixed(2),
                          style: AdminTypography.pageTitle.copyWith(
                            fontSize: 28,
                          ),
                        ),
                        Text('out of 5', style: _small),
                        Text('${formatNumber(rated)} ratings', style: _small),
                      ],
                    ),
                  ),
                  Expanded(
                    child: Column(
                      children: [
                        for (final row in rows)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 3),
                            child: Row(
                              children: [
                                SizedBox(
                                  width: 30,
                                  child: Text(
                                    '${formatNumber(row['stars'])} ★',
                                    style: _small,
                                  ),
                                ),
                                Expanded(
                                  child: LayoutBuilder(
                                    builder:
                                        (context, c) => Align(
                                          alignment: Alignment.centerLeft,
                                          child: Container(
                                            height: 6,
                                            width:
                                                numOf(row['count']) > 0
                                                    ? math.max(
                                                      3.0,
                                                      c.maxWidth *
                                                          numOf(row['count']) /
                                                          max,
                                                    )
                                                    : 0,
                                            decoration: BoxDecoration(
                                              color: _red,
                                              borderRadius:
                                                  BorderRadius.circular(3),
                                            ),
                                          ),
                                        ),
                                  ),
                                ),
                                SizedBox(
                                  width: 70,
                                  child: Text(
                                    '${formatNumber(row['count'])}  ${formatNumber(row['share'])}%',
                                    textAlign: TextAlign.right,
                                    style: _small,
                                  ),
                                ),
                              ],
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

class SpeedCard extends StatelessWidget {
  const SpeedCard({super.key, required this.durations, required this.statuses});
  final Map? durations;
  final Map? statuses;

  Widget _stat(String label, String big, String note) => Expanded(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: AdminTypography.label),
        const SizedBox(height: 2),
        FittedBox(
          fit: BoxFit.scaleDown,
          alignment: Alignment.centerLeft,
          child: Text(
            big,
            style: AdminTypography.heading.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        Text(note, style: _small),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final arrival =
        durations?['arrival'] is Map ? durations!['arrival'] as Map : null;
    final onSite =
        durations?['onSite'] is Map ? durations!['onSite'] as Map : null;
    final total = numOf(statuses?['total']);
    return DaCard(
      title: 'Service speed',
      subtitle: 'Half of the jobs were at or under these times',
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _stat(
            'Time to arrive',
            formatMinutes(arrival?['median']),
            numOf(arrival?['jobs']) > 0
                ? 'Average ${formatMinutes(arrival?['average'])} · ${formatNumber(arrival?['jobs'])} jobs'
                : 'No arrival times recorded',
          ),
          const SizedBox(width: 10),
          _stat(
            'Time on site',
            formatMinutes(onSite?['median']),
            numOf(onSite?['jobs']) > 0
                ? 'Average ${formatMinutes(onSite?['average'])} · ${formatNumber(onSite?['jobs'])} jobs'
                : 'No work times recorded',
          ),
          const SizedBox(width: 10),
          _stat(
            'Cancelled',
            total > 0 ? '${formatNumber(statuses?['cancelRate'])}%' : '—',
            total > 0
                ? '${formatNumber(statuses?['cancelled'])} of ${formatNumber(total)} requests'
                : 'No requests in this period',
          ),
        ],
      ),
    );
  }
}

class CustomersCard extends StatelessWidget {
  const CustomersCard({super.key, required this.data});
  final Map? data;

  @override
  Widget build(BuildContext context) {
    final split =
        data?['customerSplit'] is Map ? data!['customerSplit'] as Map : null;
    final returning = numOf(split?['returning']);
    final fresh = numOf(split?['new']);
    final total = returning + fresh;
    final rShare = total == 0 ? 0.0 : (returning / total * 1000).round() / 10;
    final nShare = (100 - rShare).toStringAsFixed(1);
    Widget legend(Color c, String label, double n, String share) => Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Row(
        children: [
          Container(
            width: 10,
            height: 10,
            decoration: BoxDecoration(
              color: c,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              label,
              style: AdminTypography.caption.copyWith(
                color: AppColors.textPrimary,
              ),
            ),
          ),
          Text(
            formatNumber(n),
            style: AdminTypography.caption.copyWith(
              fontWeight: FontWeight.w700,
              color: AppColors.textPrimary,
            ),
          ),
          const SizedBox(width: 8),
          SizedBox(
            width: 48,
            child: Text('$share%', textAlign: TextAlign.right, style: _small),
          ),
        ],
      ),
    );
    return DaCard(
      title: 'New and returning customers',
      subtitle: 'Returning = had a job with us before this period',
      child:
          total == 0
              ? const DaEmpty(
                'No customers with a phone number in this period.',
              )
              : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: SizedBox(
                      height: 12,
                      child: Row(
                        children: [
                          Expanded(
                            flex: (rShare * 10).round(),
                            child: Container(color: _red),
                          ),
                          Expanded(
                            flex: ((100 - rShare) * 10).round(),
                            child: Container(color: AppColors.primaryLine),
                          ),
                        ],
                      ),
                    ),
                  ),
                  legend(_red, 'Returning', returning, formatNumber(rShare)),
                  legend(AppColors.primaryLine, 'New', fresh, nShare),
                  const SizedBox(height: 8),
                  Text(
                    '${formatNumber(data?['repeatRate'])}% booked more than once in this period',
                    style: AdminTypography.caption,
                  ),
                  Text(
                    '${formatNumber(data?['repeatRevenueShare'])}% of revenue came from those repeat customers',
                    style: AdminTypography.caption,
                  ),
                ],
              ),
    );
  }
}

class TechniciansCard extends StatelessWidget {
  const TechniciansCard({super.key, required this.technicians});
  final dynamic technicians;

  @override
  Widget build(BuildContext context) {
    return DaCard(
      title: 'Technicians',
      subtitle: 'Jobs finished in this period, with rating and time to arrive',
      child: BarList(
        rows: mapList(technicians),
        labelKey: 'name',
        labelTitle: 'Technician',
        empty: 'No technician is recorded on these jobs.',
        columns: [
          revenueColumn,
          DaColumn(
            'Rating',
            (r) =>
                r['rating'] == null
                    ? '—'
                    : '${numOf(r['rating']).toStringAsFixed(1)} ★ (${formatNumber(r['rated'])})',
          ),
          DaColumn('Avg arrival', (r) => formatMinutes(r['arrivalMinutes'])),
        ],
      ),
    );
  }
}

// --- Two-way grid: issue x make ------------------------------------------------

class MatrixCard extends StatefulWidget {
  const MatrixCard({
    super.key,
    required this.title,
    required this.subtitle,
    required this.data,
  });
  final String title;
  final String subtitle;
  final Map? data;

  @override
  State<MatrixCard> createState() => _MatrixCardState();
}

class _MatrixCardState extends State<MatrixCard> {
  MatrixData? _prepared;
  Map? _for;
  (String, String, double)? _hit;

  @override
  Widget build(BuildContext context) {
    if (!identical(_for, widget.data)) {
      _for = widget.data;
      _prepared = prepareMatrix(widget.data);
      _hit = null;
    }
    final m = _prepared!;
    const headW = 104.0;
    const cellW = 46.0;
    return DaCard(
      title: widget.title,
      subtitle: widget.subtitle,
      action: const _HeatLegend(),
      child:
          m.max == 0
              ? const DaEmpty()
              : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const SizedBox(width: headW),
                            for (final c in m.cols)
                              SizedBox(
                                width: cellW,
                                child: Text(
                                  c.label,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  textAlign: TextAlign.center,
                                  style: _small.copyWith(fontSize: 10),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        for (final r in m.rows)
                          Row(
                            children: [
                              SizedBox(
                                width: headW,
                                child: Text(
                                  r.label,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: _small,
                                ),
                              ),
                              for (final c in m.cols)
                                GestureDetector(
                                  onTap:
                                      () => setState(
                                        () =>
                                            _hit = (
                                              r.label,
                                              c.label,
                                              m.at(r.key, c.key),
                                            ),
                                      ),
                                  child: Container(
                                    width: cellW - 2,
                                    height: 30,
                                    margin: const EdgeInsets.all(1),
                                    alignment: Alignment.center,
                                    color: Color(
                                      heatShade(m.at(r.key, c.key), m.max),
                                    ),
                                    child: Text(
                                      m.at(r.key, c.key) == 0
                                          ? ''
                                          : formatNumber(m.at(r.key, c.key)),
                                      style: TextStyle(
                                        fontSize: 11,
                                        color:
                                            m.at(r.key, c.key) /
                                                        math.max(1, m.max) >
                                                    0.45
                                                ? Colors.white
                                                : const Color(0xFF344054),
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                      ],
                    ),
                  ),
                  _Readout(
                    title: _hit == null ? null : '${_hit!.$1} × ${_hit!.$2}',
                    value:
                        _hit == null
                            ? null
                            : '${formatNumber(_hit!.$3)} ${_hit!.$3 == 1 ? 'job' : 'jobs'}',
                    hint:
                        'Darker squares are the combinations seen most often. Tap one to see its number.',
                  ),
                ],
              ),
    );
  }
}

// --- What stands out -----------------------------------------------------------

class HighlightsCard extends StatelessWidget {
  const HighlightsCard({super.key, required this.data});
  final Map? data;

  @override
  Widget build(BuildContext context) {
    final lines = buildHighlights(data);
    if (lines.isEmpty) return const SizedBox.shrink();
    return DaCard(
      title: 'What stands out',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final l in lines)
            Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: AppColors.primaryTint,
                borderRadius: BorderRadius.circular(AppRadii.md),
                border: Border.all(color: AppColors.primaryLine),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    l.title,
                    style: AdminTypography.caption.copyWith(
                      fontWeight: FontWeight.w700,
                      color: AppColors.primary,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    l.text,
                    style: AdminTypography.caption.copyWith(
                      color: AppColors.textPrimary,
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
