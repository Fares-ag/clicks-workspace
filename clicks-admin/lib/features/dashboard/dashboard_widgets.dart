import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/components/app_list.dart';
import '../../core/components/journey.dart';
import '../../core/constants/job_types.dart';
import '../../core/helper/qatar_date.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_decorations.dart';
import '../jobs/job_list_query.dart';
import 'dashboard_data.dart';

/// Two (or three) equal columns that wrap; no horizontal scrolling.
class EvenGrid extends StatelessWidget {
  const EvenGrid({super.key, required this.columns, required this.children});

  final int columns;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, c) {
        const gap = 10.0;
        final w = (c.maxWidth - gap * (columns - 1)) / columns;
        return Wrap(
          spacing: gap,
          runSpacing: gap,
          children: [
            for (final child in children) SizedBox(width: w, child: child),
          ],
        );
      },
    );
  }
}

/// One button of the ops strip (Open SOS, Pending Jobs, ...).
class OpsChip extends StatelessWidget {
  const OpsChip({
    super.key,
    required this.label,
    required this.value,
    required this.onTap,
    this.tone,
  });

  final String label;
  final int value;
  final VoidCallback onTap;

  /// Red for an open SOS, amber for waiting jobs.
  final Color? tone;

  @override
  Widget build(BuildContext context) {
    final t = tone;
    return Material(
      color: t == null ? AppColors.surface : t.withValues(alpha: 0.08),
      borderRadius: BorderRadius.circular(10),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(10),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(10),
            border: Border.all(color: t ?? AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AdminTypography.caption.copyWith(
                  color: t ?? AppColors.muted,
                  fontWeight: FontWeight.w600,
                ),
              ),
              Text(
                '$value',
                style: AdminTypography.heading.copyWith(
                  color: t ?? AppColors.textPrimary,
                  fontSize: 20,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A metric card (Submitted Jobs, Completed Jobs, ...).
class MetricCard extends StatelessWidget {
  const MetricCard({
    super.key,
    required this.icon,
    required this.label,
    required this.value,
    this.trend,
    this.warning = false,
  });

  final IconData icon;
  final String label;
  final int value;
  final num? trend;
  final bool warning;

  @override
  Widget build(BuildContext context) {
    final tr = trend;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: AppDecorations.card().copyWith(
        border: Border.all(
          color: warning ? const Color(0xFFFECF85) : AppColors.border,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 32,
            height: 32,
            decoration: BoxDecoration(
              color: warning ? const Color(0xFFFEF4E6) : AppColors.primaryTint,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Icon(
              icon,
              size: 18,
              color: warning ? const Color(0xFFDC6803) : AppColors.primary,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            label,
            maxLines: 2,
            style: AdminTypography.caption.copyWith(
              fontWeight: FontWeight.w500,
            ),
          ),
          Text(
            formatCount(value),
            style: AdminTypography.heading.copyWith(fontSize: 22),
          ),
          if (tr != null)
            Text(
              trendText(tr),
              style: AdminTypography.caption.copyWith(
                color: tr >= 0 ? AppColors.success : AppColors.danger,
                fontWeight: FontWeight.w600,
              ),
            ),
        ],
      ),
    );
  }
}

/// "Earnings" (full admins only). The big figure is the chosen day's, worked
/// out live from the jobs completed that day (Qatar time); beside it, the
/// day before and the all-time total (which the server works out every few
/// minutes, hence its "Updated" time). No percentage: today so far against
/// the whole of yesterday would read as a fall every morning.
class EarningsCard extends StatelessWidget {
  const EarningsCard({
    super.key,
    required this.currency,
    required this.date,
    required this.dayTotal,
    required this.dayJobs,
    required this.dayBefore,
    required this.allTime,
    required this.allTimeAsOf,
    required this.loading,
    required this.error,
    required this.onPickDate,
    this.now,
  });

  final String currency;

  /// The chosen day.
  final DateTime date;

  /// Earnings and completed jobs of the chosen day; null until they arrive.
  final num? dayTotal;
  final int? dayJobs;

  /// Earnings of the day before the chosen one; null until it arrives.
  final num? dayBefore;
  final num allTime;

  /// When the server last worked out [allTime]; null when it never has
  /// (then the total shows as "—", not as 0).
  final DateTime? allTimeAsOf;
  final bool loading;
  final String? error;
  final VoidCallback onPickDate;

  /// For tests.
  final DateTime? now;

  @override
  Widget build(BuildContext context) {
    final n = now ?? DateTime.now();
    final dayName = earningsDateButtonLabel(date, now: n);
    final before = DateTime(date.year, date.month, date.day - 1);
    final beforeName = earningsDateButtonLabel(before, now: n);
    final total = dayTotal;
    final jobs = dayJobs;
    final prev = dayBefore;
    final asOf = allTimeAsOf;
    final asOfText =
        asOf == null
            ? null
            : DateUtils.isSameDay(asOf, n)
            ? 'Updated ${DateFormat('h:mm a').format(asOf)}'
            : 'Updated ${DateFormat('d MMM, h:mm a').format(asOf)}';
    final grey = AdminTypography.body.copyWith(
      fontSize: 13,
      height: 1.35,
      color: AppColors.greyText,
    );
    return JourneyCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  'Earnings',
                  style: AdminTypography.body.copyWith(
                    fontSize: 16.5,
                    height: 1.3,
                    fontWeight: FontWeight.w700,
                    color: JourneyColors.ink,
                  ),
                ),
              ),
              _DayChip(label: dayName, loading: loading, onTap: onPickDate),
            ],
          ),
          const SizedBox(height: 8),
          Text(dayName == 'Today' ? 'Today so far' : dayName, style: grey),
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              total == null ? '—' : formatMoney(total, currency),
              maxLines: 1,
              style: AdminTypography.body.copyWith(
                fontSize: 30,
                height: 1.25,
                fontWeight: FontWeight.w800,
                color: JourneyColors.ink,
              ),
            ),
          ),
          if (jobs != null)
            Text(
              // The server adds up each job's own price: parts, repairs
              // and the distance fee are not in it.
              '${formatCount(jobs)} completed ${jobs == 1 ? 'job' : 'jobs'}'
              ' · job prices, without parts',
              style: grey,
            ),
          if (error != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                error!,
                style: AdminTypography.caption.copyWith(
                  color: AppColors.danger,
                ),
              ),
            ),
          const SizedBox(height: 12),
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: _SoftTile(
                    value: prev == null ? '—' : formatMoney(prev, currency),
                    label: beforeName,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _SoftTile(
                    value: asOf == null ? '—' : formatMoney(allTime, currency),
                    label: 'All time',
                    note: asOfText,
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

/// The grey round button that picks the Earnings day.
class _DayChip extends StatelessWidget {
  const _DayChip({
    required this.label,
    required this.loading,
    required this.onTap,
  });

  final String label;
  final bool loading;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      container: true,
      button: true,
      label: 'Earnings day: $label. Choose another day',
      excludeSemantics: true,
      onTap: onTap,
      child: Material(
        color: const Color(0xFFF5F6F8),
        shape: const StadiumBorder(),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 40),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  loading
                      ? const SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: AppColors.primary,
                        ),
                      )
                      : const Icon(
                        Icons.calendar_today_outlined,
                        size: 15,
                        color: JourneyColors.ink,
                      ),
                  const SizedBox(width: 8),
                  Text(
                    label,
                    style: AdminTypography.body.copyWith(
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                      color: JourneyColors.ink,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// "Team & fleet": totals of the whole company, not today's figures.
class TeamCard extends StatelessWidget {
  const TeamCard({super.key, required this.summary, required this.open});

  final DashboardSummary summary;
  final void Function(String path) open;

  @override
  Widget build(BuildContext context) {
    final s = summary;
    Widget pair(Widget a, Widget b) => IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Expanded(child: a),
          const SizedBox(width: 8),
          Expanded(child: b),
        ],
      ),
    );
    return JourneyCard(
      title: 'Team & fleet',
      trailing: 'Totals',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          pair(
            _SoftTile(
              value: formatCount(s.activeTechs),
              label: 'Active technicians',
              onTap: () => open('/technicians'),
            ),
            _SoftTile(
              value: formatCount(s.clients),
              label: 'Clients',
              onTap: () => open('/clients'),
            ),
          ),
          const SizedBox(height: 8),
          pair(
            _SoftTile(
              value: formatCount(s.vehicles),
              label: 'Vehicles',
              onTap: () => open('/vehicles'),
            ),
            _SoftTile(
              value: formatCount(s.insuredVehicles),
              label: 'Insured vehicles',
            ),
          ),
        ],
      ),
    );
  }
}

String _queueDate(DateTime? d) =>
    d == null ? '—' : DateFormat('EEE, MMM d').format(d);

String _queueTime(DateTime? d) =>
    d == null ? '' : DateFormat('hh:mm a').format(d);

class _Tag extends StatelessWidget {
  const _Tag(this.text, this.color);
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
    decoration: BoxDecoration(
      color: color.withValues(alpha: 0.1),
      borderRadius: BorderRadius.circular(999),
      border: Border.all(color: color.withValues(alpha: 0.4)),
    ),
    child: Text(
      text,
      style: AdminTypography.caption.copyWith(
        color: color,
        fontSize: 11,
        fontWeight: FontWeight.w600,
      ),
    ),
  );
}

/// One row of the Pending Jobs / Waiting SOS queues.
class QueueRow extends StatelessWidget {
  const QueueRow({
    super.key,
    required this.when,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.tags = const [],
    this.highlight = false,
  });

  final DateTime? when;
  final String title;
  final String subtitle;
  final List<Widget> tags;
  final VoidCallback onTap;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    // A row of a white list group (the app look). The oldest one, first,
    // has its time in red.
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 10, 12),
        child: Row(
          children: [
            SizedBox(
              width: 88,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _queueDate(when),
                    style: AdminTypography.caption.copyWith(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: highlight ? AppColors.primary : AppColors.greyText,
                    ),
                  ),
                  Text(
                    _queueTime(when),
                    style: AdminTypography.caption.copyWith(
                      fontSize: 12.5,
                      color: highlight ? AppColors.primary : AppColors.greyText,
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Text(
                        title,
                        style: AdminTypography.body.copyWith(
                          fontSize: 15,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      ...tags,
                    ],
                  ),
                  Text(
                    subtitle,
                    style: AdminTypography.body.copyWith(
                      fontSize: 13.5,
                      color: AppColors.greyText,
                    ),
                  ),
                ],
              ),
            ),
            const Icon(Icons.chevron_right_rounded, color: AppColors.chevron),
          ],
        ),
      ),
    );
  }
}

/// The white rounded card of Home (design version 7, "Journey"), tappable
/// as one button for a screen reader.
class _TapCard extends StatelessWidget {
  const _TapCard({
    required this.label,
    required this.onTap,
    required this.padding,
    required this.child,
  });

  final String label;
  final VoidCallback onTap;
  final EdgeInsets padding;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      container: true,
      button: true,
      label: label,
      onTap: onTap,
      excludeSemantics: true,
      child: Material(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: Padding(padding: padding, child: child),
        ),
      ),
    );
  }
}

/// The SOS strip at the top of Home: how many SOS wait, who called first
/// (and "In call" once someone picked up), and how long the oldest has
/// waited on a countdown ring that ticks every second. With none open, the
/// same card, calm, says "No open SOS". Tap: the SOS Inbox.
class SosStrip extends StatefulWidget {
  const SosStrip({
    super.key,
    required this.count,
    required this.name,
    required this.since,
    required this.inCall,
    required this.onTap,
  });

  final int count;
  final String name;

  /// When the oldest waiting SOS came in.
  final DateTime? since;
  final bool inCall;
  final VoidCallback onTap;

  @override
  State<SosStrip> createState() => _SosStripState();
}

class _SosStripState extends State<SosStrip> {
  Timer? _tick;

  bool get _ticking => widget.count > 0 && widget.since != null;

  @override
  void initState() {
    super.initState();
    _syncTick();
  }

  @override
  void didUpdateWidget(SosStrip oldWidget) {
    super.didUpdateWidget(oldWidget);
    _syncTick();
  }

  /// The ring ticks only while an SOS waits.
  void _syncTick() {
    if (_ticking) {
      _tick ??= Timer.periodic(const Duration(seconds: 1), (_) {
        if (mounted) setState(() {});
      });
    } else {
      _tick?.cancel();
      _tick = null;
    }
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final open = widget.count > 0;
    final since = widget.since;
    final seconds =
        since == null
            ? 0
            : math.max(0, DateTime.now().difference(since).inSeconds);
    final title = open ? sosWaitingTitle(widget.count) : 'No open SOS';
    final subtitle =
        open ? sosWaitingSubtitle(widget.name, inCall: widget.inCall) : null;
    final spoken = [
      title,
      if (subtitle != null) subtitle,
      if (open && since != null) 'waiting ${CountdownRing.format(seconds)}',
    ].join(', ');
    final Widget mark;
    if (!open) {
      mark = const _RoundMark(
        fill: AppColors.softFill,
        icon: Icons.check_rounded,
        color: AppColors.greyText,
      );
    } else if (since != null) {
      mark = CountdownRing(seconds: seconds);
    } else {
      // Waiting, but the server gave no time: no ring to fill.
      mark = const _RoundMark(
        fill: AppColors.primaryTint,
        icon: Icons.campaign_rounded,
        color: AppColors.primary,
      );
    }
    return _TapCard(
      label: '$spoken. Open SOS Inbox',
      onTap: widget.onTap,
      padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
      child: Row(
        children: [
          mark,
          const SizedBox(width: 13),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AdminTypography.body.copyWith(
                    fontSize: 16.5,
                    height: 1.3,
                    fontWeight: FontWeight.w700,
                    color: open ? JourneyColors.ink : AppColors.greyText,
                  ),
                ),
                if (subtitle != null)
                  Text(
                    subtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AdminTypography.body.copyWith(
                      fontSize: 13.5,
                      height: 1.35,
                      color: AppColors.greyText,
                    ),
                  ),
              ],
            ),
          ),
          Icon(
            Icons.chevron_right_rounded,
            color: open ? AppColors.primary : AppColors.chevron,
          ),
        ],
      ),
    );
  }
}

/// A 54 px circle with an icon, where the countdown ring would be.
class _RoundMark extends StatelessWidget {
  const _RoundMark({
    required this.fill,
    required this.icon,
    required this.color,
  });

  final Color fill;
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
    width: 54,
    height: 54,
    decoration: BoxDecoration(color: fill, shape: BoxShape.circle),
    alignment: Alignment.center,
    child: Icon(icon, size: 26, color: color),
  );
}

/// "Jobs right now": one circle per step a job goes through (Pending,
/// Assigned, En route, Arrived, Started), counting every job at that step
/// now, whatever its date. Under them three tiles, each with its own span
/// in its name: Completed today (with the whole of yesterday beside it),
/// On hold (now) and Cancelled today.
class JobsRightNowCard extends StatelessWidget {
  const JobsRightNowCard({
    super.key,
    required this.summary,
    required this.today,
    required this.onStatus,
    required this.onKpi,
  });

  final DashboardSummary summary;

  /// Today's figures from GET /jobs/stats (the Jobs page's chips); null
  /// until they arrive.
  final JobStats? today;

  /// Opens Jobs listing one status: `pending`, `assigned`, `en_route`,
  /// `arrived`, `in_progress` or `on_hold`.
  final void Function(String status) onStatus;

  /// Opens Jobs on one of its chips: `completedToday` or `cancelledToday`.
  final void Function(String kpi) onKpi;

  @override
  Widget build(BuildContext context) {
    final s = summary;
    final t = today;
    // The same count the Jobs chip shows, so the two always agree.
    final completedToday =
        t == null ? s.completedToday : t.count('completedToday');
    return JourneyCard(
      title: 'Jobs right now',
      trailing:
          t == null
              ? null
              : '${formatCount(t.count('createdToday'))} new today',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          JobPipeline(
            steps: [
              PipelineStep(
                'Pending',
                s.pending,
                tone: JourneyColors.wait,
                onTap: () => onStatus('pending'),
              ),
              PipelineStep(
                'Assigned',
                s.assigned,
                onTap: () => onStatus('assigned'),
              ),
              PipelineStep(
                'En route',
                s.enRoute,
                onTap: () => onStatus('en_route'),
              ),
              PipelineStep(
                'Arrived',
                s.arrived,
                onTap: () => onStatus('arrived'),
              ),
              PipelineStep(
                'Started',
                s.inProgress,
                onTap: () => onStatus('in_progress'),
              ),
            ],
          ),
          const SizedBox(height: 14),
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Expanded(
                  child: _SoftTile(
                    value: formatCount(completedToday),
                    label: 'Completed today',
                    note: 'Yesterday ${formatCount(s.completedYesterday)}',
                    onTap: () => onKpi('completedToday'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _SoftTile(
                    value: formatCount(s.onHold),
                    label: 'On hold',
                    onTap: () => onStatus('on_hold'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: _SoftTile(
                    value: t == null ? '—' : formatCount(t.cancelledToday),
                    label: 'Cancelled today',
                    onTap: () => onKpi('cancelledToday'),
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

/// A soft grey tile: a figure over its name, and a grey line under it.
/// Without [onTap] it is only a figure (no button).
class _SoftTile extends StatelessWidget {
  const _SoftTile({
    required this.value,
    required this.label,
    this.onTap,
    this.note,
  });

  final String value;
  final String label;
  final VoidCallback? onTap;
  final String? note;

  @override
  Widget build(BuildContext context) {
    final n = note;
    final tap = onTap;
    final body = Padding(
      padding: const EdgeInsets.fromLTRB(10, 8, 8, 9),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          FittedBox(
            fit: BoxFit.scaleDown,
            alignment: Alignment.centerLeft,
            child: Text(
              value,
              maxLines: 1,
              style: AdminTypography.body.copyWith(
                fontSize: 18,
                height: 1.3,
                fontWeight: FontWeight.w700,
                color: JourneyColors.ink,
              ),
            ),
          ),
          Text(
            label,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: AdminTypography.body.copyWith(
              fontSize: 12.5,
              height: 1.35,
              // AppColors.muted reads at 4.5:1 on this grey.
              color: AppColors.muted,
            ),
          ),
          if (n != null)
            Text(
              n,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: AdminTypography.body.copyWith(
                fontSize: 12,
                height: 1.3,
                fontWeight: FontWeight.w600,
                color: AppColors.muted,
              ),
            ),
        ],
      ),
    );
    return Semantics(
      container: true,
      button: tap != null,
      label: ['$label: $value', if (n != null) n].join(', '),
      onTap: tap,
      excludeSemantics: true,
      child: Material(
        color: const Color(0xFFF5F6F8),
        borderRadius: BorderRadius.circular(12),
        clipBehavior: Clip.antiAlias,
        child: tap == null ? body : InkWell(onTap: tap, child: body),
      ),
    );
  }
}

/// "Technicians": who is Online (green dot) or On Job (blue dot) right
/// now, On Job first, in a row that scrolls sideways. The title row opens
/// the Live Map; a face opens that technician.
class TechniciansCard extends StatelessWidget {
  const TechniciansCard({
    super.key,
    required this.online,
    required this.onJob,
    required this.technicians,
    required this.failed,
    required this.onOpenMap,
    required this.onOpenTechnician,
  });

  /// The summary's counts, at the right of the title.
  final int online;
  final int onJob;

  /// Null until the first answer.
  final List<LiveTechnician>? technicians;

  /// The list did not load (and none is remembered).
  final bool failed;
  final VoidCallback onOpenMap;
  final void Function(String id) onOpenTechnician;

  @override
  Widget build(BuildContext context) {
    final counts =
        '${formatCount(online)} online · ${formatCount(onJob)} on job';
    final list = technicians;
    final Widget body;
    if (list == null) {
      body =
          failed
              ? const _CardNote('Technicians did not load.')
              : const SizedBox(
                height: 72,
                child: Center(
                  child: SizedBox.square(
                    dimension: 20,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                ),
              );
    } else if (list.isEmpty) {
      body = const _CardNote('No technicians online');
    } else {
      body = SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (var i = 0; i < list.length; i++) ...[
              if (i > 0) const SizedBox(width: 8),
              _TechFace(
                tech: list[i],
                onTap:
                    list[i].id.isEmpty
                        ? null
                        : () => onOpenTechnician(list[i].id),
              ),
            ],
          ],
        ),
      );
    }
    return JourneyCard(
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            container: true,
            button: true,
            label: 'Technicians, $counts. Open Live Map',
            onTap: onOpenMap,
            excludeSemantics: true,
            child: InkWell(
              onTap: onOpenMap,
              child: Padding(
                // The card's own title spacing (JourneyCard), so the row is
                // a full-width touch target 47 px high.
                padding: const EdgeInsets.fromLTRB(16, 14, 16, 12),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.baseline,
                  textBaseline: TextBaseline.alphabetic,
                  children: [
                    Expanded(
                      child: Text(
                        'Technicians',
                        style: AdminTypography.body.copyWith(
                          fontSize: 16.5,
                          height: 1.3,
                          fontWeight: FontWeight.w700,
                          color: JourneyColors.ink,
                        ),
                      ),
                    ),
                    Text(
                      counts,
                      style: AdminTypography.body.copyWith(
                        fontSize: 13,
                        height: 1.3,
                        color: AppColors.greyText,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          body,
        ],
      ),
    );
  }
}

class _CardNote extends StatelessWidget {
  const _CardNote(this.text);
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
    child: Text(
      text,
      style: AdminTypography.body.copyWith(
        fontSize: 14.5,
        color: AppColors.greyText,
      ),
    ),
  );
}

/// One technician: initials with a status dot, the first name under them.
class _TechFace extends StatelessWidget {
  const _TechFace({required this.tech, required this.onTap});

  final LiveTechnician tech;
  final VoidCallback? onTap;

  static const double _size = 48;

  @override
  Widget build(BuildContext context) {
    // InitialsCircle's own dot is always green: this one is blue on a job.
    const dot = _size * 0.28;
    return Semantics(
      container: true,
      button: onTap != null,
      label: '${tech.name}, ${tech.onJob ? 'On Job' : 'Online'}',
      onTap: onTap,
      excludeSemantics: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: SizedBox(
          width: 66,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Column(
              children: [
                SizedBox.square(
                  dimension: _size,
                  child: Stack(
                    clipBehavior: Clip.none,
                    children: [
                      InitialsCircle(name: tech.name, size: _size),
                      Positioned(
                        right: 0,
                        bottom: 0,
                        child: Container(
                          width: dot,
                          height: dot,
                          decoration: BoxDecoration(
                            color:
                                tech.onJob
                                    ? JourneyColors.active
                                    : JourneyColors.done,
                            shape: BoxShape.circle,
                            border: Border.all(color: Colors.white, width: 2),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 5),
                Text(
                  tech.firstName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: AdminTypography.body.copyWith(
                    fontSize: 12.5,
                    height: 1.3,
                    color: const Color(0xFF374151),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// "3 unpaid today": shown only when today's Jobs snapshot counts unpaid
/// jobs. Tap: Jobs, listing them.
class UnpaidTodayRow extends StatelessWidget {
  const UnpaidTodayRow({super.key, required this.count, required this.onTap});

  final int count;
  final VoidCallback onTap;

  static const _subtitle = 'Not paid yet (not cancelled)';

  @override
  Widget build(BuildContext context) {
    final title = '${formatCount(count)} unpaid today';
    return _TapCard(
      label: '$title. $_subtitle. Open in Jobs',
      onTap: onTap,
      padding: const EdgeInsets.fromLTRB(16, 16, 12, 16),
      child: Row(
        children: [
          Container(
            width: 36,
            height: 36,
            decoration: BoxDecoration(
              color: const Color(0xFFFEF3C7),
              borderRadius: BorderRadius.circular(11),
            ),
            alignment: Alignment.center,
            child: const Icon(
              Icons.payments_outlined,
              size: 20,
              color: Color(0xFFB45309),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AdminTypography.body.copyWith(
                    fontSize: 15,
                    height: 1.3,
                    fontWeight: FontWeight.w500,
                    color: JourneyColors.ink,
                  ),
                ),
                Text(
                  _subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: AdminTypography.body.copyWith(
                    fontSize: 13,
                    height: 1.35,
                    color: AppColors.greyText,
                  ),
                ),
              ],
            ),
          ),
          const Icon(Icons.chevron_right_rounded, color: AppColors.chevron),
        ],
      ),
    );
  }
}

/// Row of the Pending Jobs queue.
QueueRow pendingJobRow(
  BuildContext context,
  Map<String, dynamic> job,
  int index,
  void Function(String path) open,
) {
  final id = (job['_id'] ?? '').toString();
  final issue = (job['issue'] ?? '').toString().trim();
  final type = jobTypeLabel(job['jobType']?.toString());
  final business = (job['businessName'] ?? '').toString().trim();
  final hasBusiness = job['business_id'] != null || business.isNotEmpty;
  final techName = (job['createdByTechnicianName'] ?? '').toString().trim();
  final byTech = job['created_by_technician'] != null || techName.isNotEmpty;
  final client = [
    job['clientName'],
    job['clientMobileNumber'],
  ].where((v) => v != null && v.toString().trim().isNotEmpty).join(', ');
  return QueueRow(
    when: QatarDate.parse(job['dateTime']),
    title:
        issue.isNotEmpty ? issue : (type.isNotEmpty ? type : 'New Job Request'),
    subtitle: client.isEmpty ? 'Unknown client' : client,
    highlight: index == 0,
    tags: [
      if (hasBusiness)
        _Tag(business.isEmpty ? 'Business' : business, AppColors.info),
      if (byTech)
        _Tag(techName.isEmpty ? 'Technician' : techName, AppColors.accent),
    ],
    onTap: () => open(id.isEmpty ? '/jobs' : '/jobs/$id'),
  );
}

/// Row of the Waiting SOS queue.
QueueRow sosRow(
  Map<String, dynamic> sos,
  int index,
  void Function(String path) open,
) {
  final inCall = sos['status'] == 'in_call';
  final who = [
    sos['customerName'],
    sos['customerPhone'],
  ].where((v) => v != null && v.toString().trim().isNotEmpty).join(', ');
  return QueueRow(
    when: QatarDate.parse(sos['createdAt']),
    title: inCall ? 'In call' : 'Waiting for claim',
    subtitle: who.isEmpty ? 'Customer' : who,
    highlight: index == 0,
    tags: [if (inCall) const _Tag('In call', Color(0xFF92400E))],
    onTap: () => open('/sos'),
  );
}

/// Job Sources / Job Sub-Sources rows.
class SourcesList extends StatelessWidget {
  const SourcesList({super.key, required this.rows, required this.empty});

  final List<SourceRow> rows;
  final String empty;

  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 12),
        child: Text(
          empty,
          style: AdminTypography.body.copyWith(color: AppColors.muted),
        ),
      );
    }
    return Column(
      children: [
        for (final r in rows)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    color: AppColors.selection,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Icon(
                    sourceIcon(r.parent.isEmpty ? r.name : r.parent),
                    size: 18,
                    color: AppColors.textMuted,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(r.name, style: AdminTypography.body),
                      if (r.parent.isNotEmpty)
                        Text(r.parent, style: AdminTypography.caption),
                    ],
                  ),
                ),
                Text(
                  formatCount(r.count),
                  style: AdminTypography.body.copyWith(
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(width: 10),
                SizedBox(
                  width: 44,
                  child: Text(
                    '${formatCount(r.percentage)}%',
                    textAlign: TextAlign.end,
                    style: AdminTypography.caption,
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

String initialsOf(String name) {
  final parts =
      name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  final a = parts.first[0];
  final b = parts.length > 1 ? parts.last[0] : '';
  return (a + b).toUpperCase();
}

class InitialsAvatar extends StatelessWidget {
  const InitialsAvatar(this.name, {super.key, this.size = 32});
  final String name;
  final double size;

  @override
  Widget build(BuildContext context) => CircleAvatar(
    radius: size / 2,
    backgroundColor: AppColors.primaryTint,
    child: Text(
      initialsOf(name),
      style: TextStyle(
        color: AppColors.primary,
        fontWeight: FontWeight.w700,
        fontSize: size * 0.38,
      ),
    ),
  );
}

/// "Technician Rankings": the first five, by the performance order.
class TechnicianRankings extends StatelessWidget {
  const TechnicianRankings({super.key, required this.rows, required this.open});

  final List<TechPerformanceRow>? rows;
  final void Function(String path) open;

  @override
  Widget build(BuildContext context) {
    final data = rows;
    if (data == null) {
      return const Padding(
        padding: EdgeInsets.all(16),
        child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
      );
    }
    final top = data.take(5).toList();
    final header = AdminTypography.caption.copyWith(
      fontWeight: FontWeight.w600,
    );
    return Column(
      children: [
        Row(
          children: [
            SizedBox(width: 56, child: Text('Number', style: header)),
            Expanded(child: Text('Name', style: header)),
            Text('Acceptance Rate', style: header),
          ],
        ),
        const Divider(height: 16),
        if (top.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Text(
              'No technician data yet',
              style: AdminTypography.body.copyWith(color: AppColors.muted),
            ),
          ),
        for (var i = 0; i < top.length; i++)
          InkWell(
            onTap:
                top[i].id.isEmpty
                    ? null
                    : () => open('/technicians/${top[i].id}'),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                children: [
                  SizedBox(
                    width: 56,
                    child: Text('${i + 1}.', style: AdminTypography.body),
                  ),
                  InitialsAvatar(top[i].name),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      top[i].name,
                      style: AdminTypography.body.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  Text(
                    '${top[i].acceptanceRate}%',
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w600,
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
