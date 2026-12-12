import 'dart:async';
import 'dart:convert';

import 'package:clicks_business/core/helper/job_location_display.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/components/sanad_widgets.dart';
import '../../core/constants/job_status_labels.dart';
import '../../core/helper/job_format.dart';
import '../../core/motion/content_switcher.dart';
import '../../core/theme/app_colors.dart';
import 'jobs_cubit.dart';

class JobDetailScreen extends StatefulWidget {
  const JobDetailScreen({super.key, required this.jobId});

  final String jobId;

  @override
  State<JobDetailScreen> createState() => _JobDetailScreenState();
}

class _JobDetailScreenState extends State<JobDetailScreen> {
  Map<String, dynamic>? _job;
  bool _loading = true;
  String? _error;
  Timer? _poll;

  @override
  void initState() {
    super.initState();
    _load();
    _poll = Timer.periodic(
      const Duration(seconds: 20),
      (_) => _load(silent: true),
    );
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    final cubit = JobsCubit();
    final job = await cubit.fetchJob(widget.jobId);
    await cubit.close();
    if (!mounted) return;
    // A background refresh that brings back the same job redraws nothing.
    if (silent &&
        job != null &&
        _job != null &&
        _error == null &&
        _same(job, _job!)) {
      return;
    }
    setState(() {
      _loading = false;
      if (job == null) {
        if (!silent || _job == null) _error = 'Job not found';
      } else {
        _job = job;
        _error = null;
      }
    });
  }

  static bool _same(Map<String, dynamic> a, Map<String, dynamic> b) {
    try {
      return jsonEncode(a) == jsonEncode(b);
    } catch (_) {
      return false;
    }
  }

  @override
  Widget build(BuildContext context) {
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: AppColors.pageBackground,
        body: SafeArea(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              PageHeader(
                title: 'Job details',
                actions: [
                  RoundIconButton(
                    icon: Icons.refresh_rounded,
                    tooltip: 'Refresh',
                    onTap: () => _load(),
                  ),
                ],
              ),
              Expanded(
                child: ContentSwitcher(
                  child:
                      _loading && _job == null
                          ? const Center(
                            key: ValueKey('loading'),
                            child: CircularProgressIndicator(),
                          )
                          : _error != null && _job == null
                          ? Center(
                            key: const ValueKey('error'),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  _error!,
                                  style: const TextStyle(
                                    fontFamily: AppFonts.family,
                                    color: AppColors.muted,
                                  ),
                                ),
                                const SizedBox(height: 12),
                                TextButton(
                                  onPressed: () => _load(),
                                  child: const Text('Retry'),
                                ),
                              ],
                            ),
                          )
                          : KeyedSubtree(
                            key: const ValueKey('content'),
                            child: _buildBody(_job!),
                          ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildBody(Map<String, dynamic> job) {
    final id = job['_id']?.toString() ?? widget.jobId;
    final status = job['job_status']?.toString() ?? '';
    final payment = job['payment_status']?.toString() ?? '';
    final dt = JobFormat.when(job);
    final jobType = job['jobType']?.toString() ?? '';

    final phone = job['clientMobileNumber']?.toString() ?? '';
    final email = job['clientEmail']?.toString() ?? '';

    final vehicle = [
      job['vehicleMake'],
      job['vehicleModel'],
      job['vehicleYear'],
    ].where((e) => e != null && e.toString().isNotEmpty).join(' ');
    final plate = job['licensePlate']?.toString() ?? '';
    final vin = job['vinNumber']?.toString() ?? '';
    final location = formatJobLocationDisplay(job);
    final issue = job['issue']?.toString() ?? '';

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
      children: [
        SanadCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Job Id: ${JobFormat.shortId(id)}',
                style: const TextStyle(
                  fontFamily: AppFonts.family,
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                  color: AppColors.textPrimary,
                ),
              ),
              if (jobType.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(jobType, style: _body(16)),
              ],
              if (dt != null) ...[
                const SizedBox(height: 4),
                Text(JobFormat.full(dt), style: _muted(13)),
              ],
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  if (status.isNotEmpty)
                    StatusPill(
                      status: status,
                      label: JobStatusLabels.labelFor(status),
                    ),
                  if (payment.isNotEmpty)
                    StatusPill(
                      status: payment.toLowerCase(),
                      label: JobFormat.sentence(payment),
                    ),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        SanadCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SectionLabel(
                icon: Icons.person_outline_rounded,
                text: 'Client Details:',
              ),
              const SizedBox(height: 10),
              Text(
                job['clientName']?.toString() ?? '',
                style: _body(16).copyWith(fontWeight: FontWeight.w700),
              ),
              if (phone.isNotEmpty) ...[
                const SizedBox(height: 6),
                _Link(
                  icon: Icons.phone_outlined,
                  text: phone,
                  uri: Uri(scheme: 'tel', path: phone.replaceAll(' ', '')),
                ),
              ],
              if (email.isNotEmpty) ...[
                const SizedBox(height: 6),
                _Link(text: email, uri: Uri(scheme: 'mailto', path: email)),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        SanadCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SectionLabel(
                icon: Icons.directions_car_outlined,
                text: 'Vehicle Details:',
              ),
              const SizedBox(height: 10),
              Text(
                [
                  if (vehicle.isNotEmpty) vehicle,
                  if (plate.isNotEmpty) '(Plate No. $plate)',
                ].join(' ').ifEmpty('Not given'),
                style: _body(15),
              ),
              if (vin.isNotEmpty) ...[
                const SizedBox(height: 4),
                Text('VIN: $vin', style: _muted(14)),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        SanadCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SectionLabel(
                icon: Icons.build_outlined,
                text: 'Job Description:',
              ),
              const SizedBox(height: 10),
              if (issue.isNotEmpty) Text(issue, style: _body(15)),
              if (location.isNotEmpty) ...[
                const SizedBox(height: 6),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Padding(
                      padding: EdgeInsets.only(top: 2),
                      child: Icon(
                        Icons.location_on_outlined,
                        size: 16,
                        color: AppColors.muted,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(child: Text(location, style: _muted(14))),
                  ],
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        SanadCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SectionLabel(icon: Icons.payments_outlined, text: 'Price:'),
              const SizedBox(height: 10),
              _PriceRow(
                label: 'Price',
                value: 'QR ${job['price'] ?? ''}',
                valueColor: AppColors.success,
                bold: true,
              ),
              if (job['businessCutPercent'] != null)
                _PriceRow(
                  label: 'Your cut',
                  value:
                      '${job['businessCutPercent']}% (${job['businessCutType'] ?? 'revenue'})',
                ),
              if (dt != null) _PriceRow(label: 'When', value: JobFormat.full(dt)),
              if (job['businessName'] != null)
                _PriceRow(
                  label: 'Partner',
                  value: job['businessName'].toString(),
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        SanadCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SectionLabel(icon: Icons.schedule, text: 'Status timeline:'),
              const SizedBox(height: 14),
              StatusTimeline(job: job),
            ],
          ),
        ),
      ],
    );
  }

  static TextStyle _body(double size) => TextStyle(
    fontFamily: AppFonts.family,
    fontSize: size,
    color: AppColors.textPrimary,
  );

  static TextStyle _muted(double size) => TextStyle(
    fontFamily: AppFonts.family,
    fontSize: size,
    color: AppColors.muted,
  );
}

extension on String {
  String ifEmpty(String fallback) => isEmpty ? fallback : this;
}

/// Red underlined words that open the phone dialler or the mail app.
class _Link extends StatelessWidget {
  const _Link({required this.text, required this.uri, this.icon});

  final String text;
  final Uri uri;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(6),
      onTap: () async {
        try {
          await launchUrl(uri);
        } catch (_) {
          // No app to open it: the words are still there to read.
        }
      },
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 2),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 16, color: AppColors.primary),
              const SizedBox(width: 8),
            ],
            Flexible(
              child: Text(
                text,
                style: const TextStyle(
                  fontFamily: AppFonts.family,
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: AppColors.primary,
                  decoration: TextDecoration.underline,
                  decorationColor: AppColors.primary,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PriceRow extends StatelessWidget {
  const _PriceRow({
    required this.label,
    required this.value,
    this.valueColor = AppColors.textPrimary,
    this.bold = false,
  });

  final String label;
  final String value;
  final Color valueColor;
  final bool bold;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(
              fontFamily: AppFonts.family,
              fontSize: 15,
              color: AppColors.textPrimary,
            ),
          ),
          const SizedBox(width: 16),
          Expanded(
            child: Text(
              value,
              textAlign: TextAlign.end,
              style: TextStyle(
                fontFamily: AppFonts.family,
                fontSize: 15,
                fontWeight: bold ? FontWeight.w700 : FontWeight.w600,
                color: valueColor,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// The job's steps from Pending to Completed. Steps already passed are red
/// dots with a tick joined by a red line; the current step is a red ring;
/// steps still to come are grey.
class StatusTimeline extends StatelessWidget {
  const StatusTimeline({super.key, required this.job});

  final Map<String, dynamic> job;

  static const steps = [
    ('pending', 'createdAt'),
    ('assigned', 'assigned_at'),
    ('accepted', 'accepted_at'),
    ('en_route', 'en_route_at'),
    ('arrived', 'arrived_at'),
    ('in_progress', 'started_at'),
    ('completed', 'completed_at'),
  ];

  /// Which step the job is on. A status outside the steps (on hold, a legacy
  /// word) falls back to the last step that has a time.
  static int currentIndex(Map<String, dynamic> job) {
    final status = job['job_status']?.toString() ?? 'pending';
    final i = steps.indexWhere((s) => s.$1 == status);
    if (i >= 0) return i;
    for (var k = steps.length - 1; k >= 0; k--) {
      if (job[steps[k].$2] != null) return k;
    }
    return 0;
  }

  @override
  Widget build(BuildContext context) {
    final status = job['job_status']?.toString() ?? 'pending';
    if (status == 'cancelled') {
      final at = JobFormat.when(job, 'cancelled_at');
      return _Step(
        state: _StepState.cancelled,
        label: JobStatusLabels.labelFor('cancelled'),
        time: at == null ? null : JobFormat.step(at),
        last: true,
      );
    }

    final current = currentIndex(job);
    final finished = status == 'completed';
    return Column(
      children: [
        for (var i = 0; i < steps.length; i++)
          _Step(
            state:
                i < current || (finished && i == current)
                    ? _StepState.done
                    : i == current
                    ? _StepState.current
                    : _StepState.next,
            label: JobStatusLabels.labelFor(steps[i].$1),
            time: () {
              final at = JobFormat.when(job, steps[i].$2);
              return at == null || i > current ? null : JobFormat.step(at);
            }(),
            last: i == steps.length - 1,
            lineRed: i < current,
          ),
      ],
    );
  }
}

enum _StepState { done, current, next, cancelled }

class _Step extends StatelessWidget {
  const _Step({
    required this.state,
    required this.label,
    required this.time,
    required this.last,
    this.lineRed = false,
  });

  final _StepState state;
  final String label;
  final String? time;
  final bool last;
  final bool lineRed;

  @override
  Widget build(BuildContext context) {
    final upcoming = state == _StepState.next;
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
                      color: lineRed ? AppColors.primary : AppColors.border,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(bottom: last ? 0 : 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    height: 24,
                    child: Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: Text(
                        label,
                        style: TextStyle(
                          fontFamily: AppFonts.family,
                          fontSize: 15,
                          fontWeight:
                              upcoming ? FontWeight.w500 : FontWeight.w600,
                          color:
                              upcoming
                                  ? AppColors.faint
                                  : state == _StepState.cancelled
                                  ? AppColors.danger
                                  : AppColors.textPrimary,
                        ),
                      ),
                    ),
                  ),
                  if (time != null)
                    Text(
                      time!,
                      style: const TextStyle(
                        fontFamily: AppFonts.family,
                        fontSize: 12,
                        color: AppColors.muted,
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
    switch (state) {
      case _StepState.done:
        return Container(
          width: 24,
          height: 24,
          decoration: const BoxDecoration(
            color: AppColors.primary,
            shape: BoxShape.circle,
          ),
          child: const Icon(Icons.check_rounded, size: 15, color: Colors.white),
        );
      case _StepState.current:
        return Container(
          width: 24,
          height: 24,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: AppColors.primary, width: 2),
            boxShadow: [
              BoxShadow(
                color: AppColors.primary.withValues(alpha: 0.14),
                spreadRadius: 5,
              ),
            ],
          ),
          child: Container(
            width: 9,
            height: 9,
            decoration: const BoxDecoration(
              color: AppColors.primary,
              shape: BoxShape.circle,
            ),
          ),
        );
      case _StepState.next:
        return Container(
          width: 24,
          height: 24,
          decoration: BoxDecoration(
            color: Colors.white,
            shape: BoxShape.circle,
            border: Border.all(color: AppColors.inputBorder, width: 2),
          ),
        );
      case _StepState.cancelled:
        return Container(
          width: 24,
          height: 24,
          decoration: const BoxDecoration(
            color: AppColors.danger,
            shape: BoxShape.circle,
          ),
          child: const Icon(Icons.close_rounded, size: 15, color: Colors.white),
        );
    }
  }
}
