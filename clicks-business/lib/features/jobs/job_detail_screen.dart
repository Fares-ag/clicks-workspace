import 'dart:async';
import 'dart:convert';

import 'package:clicks_business/core/helper/job_location_display.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../core/components/sanad_widgets.dart';
import '../../core/constants/job_status_labels.dart';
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
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Job details'),
        actions: [
          HeaderIconButton(
            icon: Icons.refresh,
            tooltip: 'Refresh',
            onTap: () => _load(),
          ),
          const SizedBox(width: 16),
        ],
      ),
      body: ContentSwitcher(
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
                      Text(_error!),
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
    );
  }

  Widget _buildBody(Map<String, dynamic> job) {
    final status = job['job_status']?.toString() ?? '';
    final payment = job['payment_status']?.toString() ?? '';

    DateTime? dt;
    final raw = job['dateTime'];
    if (raw != null) dt = DateTime.tryParse(raw.toString());

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(AppShape.card),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                job['clientName']?.toString() ?? '',
                style: TextStyle(
                  fontFamily: AppFonts.family,
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                job['clientMobileNumber']?.toString() ?? '',
                style: TextStyle(
                  fontFamily: AppFonts.family,
                  color: AppColors.muted,
                ),
              ),
              if ((job['clientEmail']?.toString() ?? '').isNotEmpty) ...[
                const SizedBox(height: 4),
                Text(
                  job['clientEmail'].toString(),
                  style: TextStyle(
                    fontFamily: AppFonts.family,
                    color: AppColors.muted,
                  ),
                ),
              ],
              const SizedBox(height: 12),
              _row('Status', JobStatusLabels.labelFor(status)),
              if (payment.isNotEmpty)
                _row('Payment', payment.replaceAll('_', ' ')),
              _row('Issue', job['issue']?.toString() ?? ''),
              _row('Type', job['jobType']?.toString() ?? ''),
              if ((job['vehicleMake']?.toString() ?? '').isNotEmpty)
                _row(
                  'Vehicle',
                  [
                        job['vehicleMake'],
                        job['vehicleModel'],
                        if (job['vehicleYear'] != null) job['vehicleYear'],
                      ]
                      .where((e) => e != null && e.toString().isNotEmpty)
                      .join(' '),
                ),
              if ((job['licensePlate']?.toString() ?? '').isNotEmpty)
                _row('Plate', job['licensePlate'].toString()),
              if ((job['vinNumber']?.toString() ?? '').isNotEmpty)
                _row('VIN', job['vinNumber'].toString()),
              _row('Location', formatJobLocationDisplay(job)),
              _row('Price', '${job['price'] ?? ''} QAR'),
              if (job['businessCutPercent'] != null)
                _row(
                  'Your cut',
                  '${job['businessCutPercent']}% (${job['businessCutType'] ?? 'revenue'})',
                ),
              if (dt != null)
                _row(
                  'When',
                  DateFormat('dd MMM yyyy, HH:mm').format(dt.toLocal()),
                ),
              if (job['businessName'] != null)
                _row('Partner', job['businessName'].toString()),
            ],
          ),
        ),
        const SizedBox(height: 20),
        Text(
          'Status timeline',
          style: TextStyle(
            fontFamily: AppFonts.family,
            fontWeight: FontWeight.w700,
            fontSize: 16,
          ),
        ),
        const SizedBox(height: 12),
        ..._timeline(job),
      ],
    );
  }

  Widget _row(String label, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 100,
            child: Text(
              label,
              style: TextStyle(
                fontFamily: AppFonts.family,
                color: AppColors.muted,
                fontSize: 13,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: TextStyle(
                fontFamily: AppFonts.family,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }

  String? _ts(Map<String, dynamic> job, String key) {
    final raw = job[key];
    if (raw == null) return null;
    final dt = DateTime.tryParse(raw.toString());
    if (dt == null) return null;
    return DateFormat('dd MMM HH:mm').format(dt.toLocal());
  }

  List<Widget> _timeline(Map<String, dynamic> job) {
    final steps = [
      ('pending', 'createdAt'),
      ('assigned', 'assigned_at'),
      ('accepted', 'accepted_at'),
      ('en_route', 'en_route_at'),
      ('arrived', 'arrived_at'),
      ('in_progress', 'started_at'),
      ('completed', 'completed_at'),
    ];
    final current = job['job_status']?.toString() ?? 'pending';
    final currentIdx = steps.indexWhere((s) => s.$1 == current);
    final cancelled = current == 'cancelled';

    if (cancelled) {
      return [
        ListTile(
          leading: const Icon(Icons.cancel, color: AppColors.primary),
          title: Text(
            JobStatusLabels.labelFor('cancelled'),
            style: const TextStyle(fontFamily: AppFonts.family),
          ),
        ),
      ];
    }

    return steps.asMap().entries.map((e) {
      final done = currentIdx >= e.key;
      final currentStep = currentIdx == e.key;
      final ts = _ts(job, e.value.$2);
      return ListTile(
        leading: Icon(
          done ? Icons.check_circle : Icons.radio_button_unchecked,
          color:
              currentStep
                  ? AppColors.primary
                  : (done ? AppColors.accent : AppColors.muted),
        ),
        title: Text(
          JobStatusLabels.labelFor(e.value.$1),
          style: TextStyle(
            fontFamily: AppFonts.family,
            fontWeight: currentStep || done ? FontWeight.w600 : FontWeight.w400,
            color: done || currentStep ? AppColors.text : AppColors.muted,
          ),
        ),
        subtitle:
            ts != null
                ? Text(
                  ts,
                  style: TextStyle(
                    fontFamily: AppFonts.family,
                    fontSize: 12,
                    color: AppColors.muted,
                  ),
                )
                : null,
      );
    }).toList();
  }
}
