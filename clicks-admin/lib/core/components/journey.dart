/// Design version 7, "Journey" (chosen 5 Dec 2026): every job and SOS shows
/// where it is on its way, at a glance. The shared parts: a job's steps
/// ([JobJourney]), its progress bar ([JourneyBar]) and timeline
/// ([JourneyTimeline]), the SOS countdown ring ([CountdownRing]) and SOS
/// steps ([SosSteps]), the step circles of "Jobs right now" ([JobPipeline]),
/// and the white rounded card they sit in ([JourneyCard]).
library;

import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../constants/job_status_labels.dart';
import '../helper/qatar_date.dart';
import '../theme/admin_typography.dart';
import '../theme/app_colors.dart';

/// The drawing's colours.
abstract final class JourneyColors {
  /// A job on its way (blue).
  static const Color active = Color(0xFF2563EB);
  static const Color activeInk = Color(0xFF1D4ED8);

  /// Finished (green).
  static const Color done = Color(0xFF16A34A);
  static const Color doneInk = Color(0xFF15803D);

  /// Waiting for someone to act: pending, on hold (amber).
  static const Color wait = Color(0xFFF59E0B);
  static const Color waitInk = Color(0xFFB45309);

  /// Cancelled (grey).
  static const Color stopped = Color(0xFF9CA3AF);
  static const Color stoppedInk = Color(0xFF475467);

  /// A step not reached yet.
  static const Color track = Color(0xFFE5E7EB);
  static const Color ink = Color(0xFF111827);
}

/// Where a job stands overall.
enum JourneyState { pending, active, done, onHold, cancelled }

/// A job's six steps, from its status and the times the server keeps for
/// each step (assigned_at, en_route_at, arrived_at, started_at,
/// completed_at). "Accepted" belongs to the Assigned step.
class JobJourney {
  const JobJourney._({
    required this.status,
    required this.reached,
    required this.state,
    required this.times,
    this.acceptedAt,
    this.stoppedAt,
  });

  /// The steps, in order.
  static const labels = [
    'Created',
    'Assigned',
    'En route',
    'Arrived',
    'Started',
    'Completed',
  ];

  /// What the job waits for before each step happens (the Jobs snapshot's
  /// words).
  static const waitingFor = [
    '',
    'Waiting for a technician',
    'Waiting for the technician to set off',
    'Technician on the way',
    'Technician on site',
    'Work started',
  ];

  /// The job's status as the server has it.
  final String status;

  /// The last step reached: 0 (Created) to 5 (Completed).
  final int reached;
  final JourneyState state;

  /// When each step happened, where the server knows it.
  final List<DateTime?> times;
  final DateTime? acceptedAt;

  /// When a cancelled job was cancelled.
  final DateTime? stoppedAt;

  static const count = 6;

  factory JobJourney.of(Map<String, dynamic> job) {
    final status =
        (job['job_status'] ?? job['status'] ?? '')
            .toString()
            .trim()
            .toLowerCase();
    DateTime? t(String k) => QatarDate.parse(job[k]);
    final assignedAt = t('assigned_at');
    final acceptedAt = t('accepted_at');
    final times = <DateTime?>[
      t('createdAt'),
      assignedAt ?? acceptedAt,
      t('en_route_at'),
      t('arrived_at'),
      t('started_at'),
      t('completed_at'),
    ];
    // An imported old job has the import day as its created time, after
    // the steps it records: that time is not when it was made, so none.
    final created = times[0];
    if (created != null &&
        times.skip(1).any((x) => x != null && x.isBefore(created))) {
      times[0] = null;
    }
    // The furthest step with a time (for a job that stopped part way).
    var furthest = 0;
    for (var i = times.length - 1; i > 0; i--) {
      if (times[i] != null) {
        furthest = i;
        break;
      }
    }
    final (reached, state) = switch (status) {
      'pending' => (0, JourneyState.pending),
      'assigned' || 'accepted' || 'confirmed' => (1, JourneyState.active),
      'en_route' => (2, JourneyState.active),
      'arrived' => (3, JourneyState.active),
      'in_progress' => (4, JourneyState.active),
      'completed' || 'paid' => (5, JourneyState.done),
      // Only a job with a technician on it can be held.
      'on_hold' => (math.max(furthest, 1), JourneyState.onHold),
      'cancelled' => (furthest, JourneyState.cancelled),
      _ => (furthest, JourneyState.active),
    };
    return JobJourney._(
      status: status,
      reached: reached,
      state: state,
      times: times,
      acceptedAt: acceptedAt,
      stoppedAt: state == JourneyState.cancelled ? t('cancelled_at') : null,
    );
  }

  bool get isDone => state == JourneyState.done;
  bool get isStopped =>
      state == JourneyState.onHold || state == JourneyState.cancelled;

  /// The step the job waits for next (null when finished or stopped).
  int? get next =>
      isDone || isStopped || reached >= count - 1 ? null : reached + 1;

  /// "2 of 6".
  String get stepText => '${reached + 1} of $count';

  /// The status in the app's words ("Assigned", "In progress", "On hold").
  String get label => JobStatusLabels.labelFor(status);

  /// The bar's fill.
  Color get tone => switch (state) {
    JourneyState.done => JourneyColors.done,
    JourneyState.pending || JourneyState.onHold => JourneyColors.wait,
    JourneyState.cancelled => JourneyColors.stopped,
    JourneyState.active => JourneyColors.active,
  };

  /// Words in the bar's colour, dark enough to read.
  Color get ink => switch (state) {
    JourneyState.done => JourneyColors.doneInk,
    JourneyState.pending || JourneyState.onHold => JourneyColors.waitInk,
    JourneyState.cancelled => JourneyColors.stoppedInk,
    JourneyState.active => JourneyColors.activeInk,
  };

  /// How many of the six segments are filled.
  int get filled => isDone ? count : reached + 1;
}

/// Six short segments, filled up to the step the job has reached: blue on
/// its way, green when completed, amber while pending or on hold, grey when
/// cancelled.
class JourneyBar extends StatelessWidget {
  const JourneyBar({super.key, required this.journey, this.height = 6});

  final JobJourney journey;
  final double height;

  @override
  Widget build(BuildContext context) {
    final j = journey;
    return Semantics(
      label: 'Step ${j.stepText}: ${j.label}',
      child: ExcludeSemantics(
        child: Row(
          children: [
            for (var i = 0; i < JobJourney.count; i++) ...[
              if (i > 0) const SizedBox(width: 4),
              Expanded(
                child: Container(
                  height: height,
                  decoration: BoxDecoration(
                    color: i < j.filled ? j.tone : JourneyColors.track,
                    borderRadius: BorderRadius.circular(height / 2),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// The steps one under the other: done ones with a green tick and their
/// time, the next one ringed in blue with what it waits for, the rest grey.
/// On hold adds an amber step; a cancelled job ends with a grey one.
class JourneyTimeline extends StatelessWidget {
  const JourneyTimeline({
    super.key,
    required this.journey,
    this.technicianName = '',
    this.holdReason = '',
  });

  final JobJourney journey;

  /// Named in the Assigned step ("Assigned to Khalid Hassan").
  final String technicianName;

  /// Under the On hold step.
  final String holdReason;

  String _time(DateTime? at) => at == null ? '' : QatarDate.formatShort(at);

  @override
  Widget build(BuildContext context) {
    final j = journey;
    final rows = <_TimelineRow>[];
    final lastDone = j.isDone ? JobJourney.count - 1 : j.reached;
    for (var i = 0; i <= lastDone; i++) {
      var title = JobJourney.labels[i];
      if (i == 1 && technicianName.isNotEmpty) {
        title = 'Assigned to $technicianName';
      }
      // A step passed with no time: an admin can move a job on past
      // steps that never happened (completed straight from Assigned), so
      // it is not ticked as done.
      if (i > 0 && i < lastDone && j.times[i] == null) {
        rows.add(_TimelineRow(_Dot.skipped, title, 'No time recorded'));
        continue;
      }
      final sub = [
        _time(j.times[i]),
        // Without an assigned time the Assigned step already shows it.
        if (i == 1 && j.acceptedAt != null && j.times[1] != j.acceptedAt)
          'Accepted ${_time(j.acceptedAt)}',
      ].where((s) => s.isNotEmpty).join(' · ');
      rows.add(_TimelineRow(_Dot.done, title, sub));
    }
    if (j.state == JourneyState.onHold) {
      rows.add(_TimelineRow(_Dot.hold, 'On hold', holdReason));
    }
    if (j.state == JourneyState.cancelled) {
      rows.add(_TimelineRow(_Dot.cancelled, 'Cancelled', _time(j.stoppedAt)));
    } else {
      for (var i = lastDone + 1; i < JobJourney.count; i++) {
        final isNext = i == j.next;
        rows.add(
          _TimelineRow(
            isNext ? _Dot.next : _Dot.future,
            JobJourney.labels[i],
            isNext ? JobJourney.waitingFor[i] : '',
          ),
        );
      }
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var i = 0; i < rows.length; i++)
          _TimelineStep(
            row: rows[i],
            last: i == rows.length - 1,
            lineDone:
                rows[i].dot == _Dot.done &&
                i + 1 < rows.length &&
                rows[i + 1].dot == _Dot.done,
          ),
      ],
    );
  }
}

enum _Dot { done, skipped, next, future, hold, cancelled }

class _TimelineRow {
  const _TimelineRow(this.dot, this.title, this.subtitle);
  final _Dot dot;
  final String title;
  final String subtitle;
}

class _TimelineStep extends StatelessWidget {
  const _TimelineStep({
    required this.row,
    required this.last,
    required this.lineDone,
  });

  final _TimelineRow row;
  final bool last;
  final bool lineDone;

  @override
  Widget build(BuildContext context) {
    final (titleColor, titleWeight) = switch (row.dot) {
      _Dot.next => (JourneyColors.activeInk, FontWeight.w600),
      _Dot.future => (const Color(0xFF9CA3AF), FontWeight.w400),
      _Dot.skipped => (AppColors.greyText, FontWeight.w400),
      _Dot.hold => (JourneyColors.waitInk, FontWeight.w600),
      _Dot.cancelled => (JourneyColors.stoppedInk, FontWeight.w600),
      _Dot.done => (JourneyColors.ink, FontWeight.w400),
    };
    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 24,
            child: Column(
              children: [
                _dot(),
                if (!last)
                  Expanded(
                    child: Container(
                      width: 2,
                      color:
                          lineDone ? JourneyColors.done : JourneyColors.track,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(top: 2, bottom: last ? 0 : 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    row.title,
                    style: AdminTypography.body.copyWith(
                      fontSize: 15,
                      height: 1.3,
                      fontWeight: titleWeight,
                      color: titleColor,
                    ),
                  ),
                  if (row.subtitle.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 2),
                      child: Text(
                        row.subtitle,
                        style: AdminTypography.body.copyWith(
                          fontSize: 13,
                          height: 1.35,
                          color: AppColors.greyText,
                        ),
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

  Widget _dot() {
    switch (row.dot) {
      case _Dot.done:
        return const _Circle(
          fill: JourneyColors.done,
          child: Icon(Icons.check_rounded, size: 15, color: Colors.white),
        );
      case _Dot.next:
        return Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: JourneyColors.active, width: 2),
            boxShadow: const [
              BoxShadow(color: Color(0x262563EB), spreadRadius: 4),
            ],
          ),
          alignment: Alignment.center,
          child: Container(
            width: 10,
            height: 10,
            decoration: const BoxDecoration(
              color: JourneyColors.active,
              shape: BoxShape.circle,
            ),
          ),
        );
      case _Dot.hold:
        return const _Circle(
          fill: JourneyColors.wait,
          child: Icon(Icons.pause_rounded, size: 15, color: Colors.white),
        );
      case _Dot.cancelled:
        return const _Circle(
          fill: JourneyColors.stopped,
          child: Icon(Icons.close_rounded, size: 15, color: Colors.white),
        );
      case _Dot.skipped:
        // Grey and hollow, with a dash: passed, but not seen happening.
        return Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: const Color(0xFFD1D5DB), width: 2),
          ),
          alignment: Alignment.center,
          child: const Icon(
            Icons.remove_rounded,
            size: 14,
            color: Color(0xFF9CA3AF),
          ),
        );
      case _Dot.future:
        return Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: const Color(0xFFD1D5DB), width: 2),
          ),
        );
    }
  }
}

class _Circle extends StatelessWidget {
  const _Circle({required this.fill, required this.child});
  final Color fill;
  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    width: 24,
    height: 24,
    decoration: BoxDecoration(color: fill, shape: BoxShape.circle),
    alignment: Alignment.center,
    child: child,
  );
}

/// The SOS countdown ring: it fills as the request waits, full at
/// [fullAt] seconds (5 minutes, when the SOS Inbox marks it urgent), with
/// the wait ("0:13") in the middle. The words turn amber at 2 minutes and
/// red at 5, as the age pill did.
class CountdownRing extends StatelessWidget {
  const CountdownRing({
    super.key,
    required this.seconds,
    this.size = 54,
    this.fullAt = 300,
    this.warnAt = 120,
  });

  final int seconds;
  final double size;
  final int fullAt;
  final int warnAt;

  /// "4:07" ("1:02:09" past an hour).
  static String format(int seconds) {
    final s = seconds < 0 ? 0 : seconds;
    if (s >= 3600) {
      final h = s ~/ 3600;
      final m = (s % 3600) ~/ 60;
      return '$h:${m.toString().padLeft(2, '0')}:${(s % 60).toString().padLeft(2, '0')}';
    }
    return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    final progress = fullAt <= 0 ? 1.0 : (seconds / fullAt).clamp(0.0, 1.0);
    final ink =
        seconds >= fullAt
            ? AppColors.danger
            : seconds >= warnAt
            ? JourneyColors.waitInk
            : AppColors.primary;
    final text = format(seconds);
    return Semantics(
      label: 'Waiting $text',
      child: ExcludeSemantics(
        child: SizedBox.square(
          dimension: size,
          child: CustomPaint(
            painter: _RingPainter(progress: progress, stroke: size * 0.093),
            child: Center(
              child: Padding(
                padding: EdgeInsets.all(size * 0.14),
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    text,
                    maxLines: 1,
                    style: AdminTypography.body.copyWith(
                      fontSize: size * 0.25,
                      height: 1,
                      fontWeight: FontWeight.w700,
                      color: ink,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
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

class _RingPainter extends CustomPainter {
  _RingPainter({required this.progress, required this.stroke});

  final double progress;
  final double stroke;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final r = rect.deflate(stroke / 2);
    final track =
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..color = const Color(0xFFF3E3E3);
    canvas.drawArc(r, 0, math.pi * 2, false, track);
    if (progress <= 0) return;
    final arc =
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = stroke
          ..strokeCap = StrokeCap.round
          ..color = AppColors.primary;
    // A sliver at 0 s still shows the ring has started.
    final sweep = math.max(progress, 0.04) * math.pi * 2;
    canvas.drawArc(r, -math.pi / 2, sweep, false, arc);
  }

  @override
  bool shouldRepaint(_RingPainter old) =>
      old.progress != progress || old.stroke != stroke;
}

/// An SOS's three steps in a line: Received — Claimed — Job created. Done
/// steps are red, the rest grey.
class SosSteps extends StatelessWidget {
  const SosSteps({super.key, required this.claimed, required this.jobCreated});

  final bool claimed;
  final bool jobCreated;

  @override
  Widget build(BuildContext context) {
    final done = [true, claimed || jobCreated, jobCreated];
    const labels = ['Received', 'Claimed', 'Job created'];
    final reached = done.lastIndexWhere((d) => d);
    Widget label(int i) => Text(
      labels[i],
      style: AdminTypography.body.copyWith(
        fontSize: 12.5,
        height: 1.2,
        fontWeight: done[i] ? FontWeight.w600 : FontWeight.w400,
        color: done[i] ? AppColors.primary : AppColors.greyText,
      ),
    );
    Widget line(bool filled) => Expanded(
      child: Container(
        height: 3,
        margin: const EdgeInsets.symmetric(horizontal: 6),
        decoration: BoxDecoration(
          color: filled ? AppColors.primary : JourneyColors.track,
          borderRadius: BorderRadius.circular(2),
        ),
      ),
    );
    return Semantics(
      label: 'SOS: ${labels[reached]}',
      child: ExcludeSemantics(
        // With large phone text the words shrink to fit (each at most a
        // quarter of the row) instead of running off the card.
        child: LayoutBuilder(
          builder: (context, c) {
            Widget fit(int i) => ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: c.maxWidth.isFinite ? c.maxWidth / 4 : 200,
              ),
              child: FittedBox(fit: BoxFit.scaleDown, child: label(i)),
            );
            return Row(
              children: [fit(0), line(done[1]), fit(1), line(done[2]), fit(2)],
            );
          },
        ),
      ),
    );
  }
}

/// One step of "Jobs right now".
class PipelineStep {
  const PipelineStep(this.label, this.count, {this.tone, this.onTap});
  final String label;
  final int count;

  /// The circle's colour when the count is above 0 (default blue).
  final Color? tone;
  final VoidCallback? onTap;
}

/// Numbered circles joined by a line, one per step: grey at 0, coloured with
/// a soft halo when jobs sit at that step.
class JobPipeline extends StatelessWidget {
  const JobPipeline({super.key, required this.steps});
  final List<PipelineStep> steps;

  @override
  Widget build(BuildContext context) {
    return Stack(
      children: [
        // The line behind the circles, from the first centre to the last.
        Positioned(
          left: 0,
          right: 0,
          top: 20.5,
          child: LayoutBuilder(
            builder: (context, c) {
              final cell = c.maxWidth / steps.length;
              return Padding(
                padding: EdgeInsets.symmetric(horizontal: cell / 2),
                child: Container(
                  height: 3,
                  decoration: BoxDecoration(
                    color: JourneyColors.track,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              );
            },
          ),
        ),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final s in steps) Expanded(child: _PipelineCell(step: s)),
          ],
        ),
      ],
    );
  }
}

class _PipelineCell extends StatelessWidget {
  const _PipelineCell({required this.step});
  final PipelineStep step;

  @override
  Widget build(BuildContext context) {
    final on = step.count > 0;
    final tone = step.tone ?? JourneyColors.active;
    final ink =
        on
            ? (tone == JourneyColors.active
                ? JourneyColors.activeInk
                : tone == JourneyColors.wait
                ? JourneyColors.waitInk
                : tone)
            : AppColors.greyText;
    return Semantics(
      container: true,
      button: step.onTap != null,
      label: '${step.label}: ${step.count}',
      onTap: step.onTap,
      child: ExcludeSemantics(
        child: InkResponse(
          onTap: step.onTap,
          radius: 34,
          child: Column(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: on ? tone : const Color(0xFFF3F4F6),
                  shape: BoxShape.circle,
                  border: Border.all(color: Colors.white, width: 3),
                  boxShadow: [
                    BoxShadow(
                      color:
                          on
                              ? tone.withValues(alpha: 0.16)
                              : JourneyColors.track,
                      spreadRadius: on ? 4 : 1,
                    ),
                  ],
                ),
                alignment: Alignment.center,
                child: Text(
                  '${step.count}',
                  style: AdminTypography.body.copyWith(
                    fontSize: 17,
                    height: 1,
                    fontWeight: FontWeight.w700,
                    color: on ? Colors.white : const Color(0xFF9CA3AF),
                  ),
                ),
              ),
              const SizedBox(height: 7),
              Text(
                step.label,
                textAlign: TextAlign.center,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: AdminTypography.body.copyWith(
                  fontSize: 12,
                  height: 1.2,
                  fontWeight: FontWeight.w500,
                  color: ink,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The white rounded card of the Journey look (radius 20), with an
/// optional bold title and grey words at the right of it.
class JourneyCard extends StatelessWidget {
  const JourneyCard({
    super.key,
    required this.child,
    this.title,
    this.trailing,
    this.onTap,
    this.padding = const EdgeInsets.fromLTRB(16, 14, 16, 16),
  });

  final Widget child;
  final String? title;
  final String? trailing;
  final VoidCallback? onTap;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    final shape = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(20),
    );
    return Material(
      color: AppColors.surface,
      shape: shape,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: padding,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (title != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Expanded(
                        child: Text(
                          title!,
                          style: AdminTypography.body.copyWith(
                            fontSize: 16.5,
                            height: 1.3,
                            fontWeight: FontWeight.w700,
                            color: JourneyColors.ink,
                          ),
                        ),
                      ),
                      if ((trailing ?? '').isNotEmpty)
                        Text(
                          trailing!,
                          style: AdminTypography.body.copyWith(
                            fontSize: 13,
                            height: 1.3,
                            color: AppColors.greyText,
                          ),
                        ),
                    ],
                  ),
                ),
              child,
            ],
          ),
        ),
      ),
    );
  }
}
