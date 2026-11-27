import 'dart:async';

import 'package:clicks_technician/core/helper/job_eta.dart';
import 'package:clicks_technician/core/l10n/tr.dart';
import 'package:clicks_technician/features/home/ui/cubit/home_cubit.dart';
import 'package:flutter/material.dart';

/// "ETA 12 min": how long the drive to [job] is from where the technician
/// is now. Shown in place of the address until they start en route.
class JobEtaLine extends StatefulWidget {
  const JobEtaLine({
    super.key,
    required this.cubit,
    required this.job,
    required this.style,
    this.textAlign,
    this.showLabel = true,
  });

  final HomeCubit cubit;
  final Map<String, dynamic> job;
  final TextStyle style;
  final TextAlign? textAlign;

  /// False where "ETA" is already written beside it.
  final bool showLabel;

  /// The words for an answer: also used where the label and the time sit
  /// in two columns.
  static String words(int? minutes, {required bool loading}) {
    if (minutes != null) return JobEta.label(minutes);
    return loading ? t('Working it out…') : t('Not available');
  }

  @override
  State<JobEtaLine> createState() => _JobEtaLineState();
}

class _JobEtaLineState extends State<JobEtaLine> {
  /// How often the line asks again while it is on screen. `JobEta` itself
  /// decides whether that costs a directions request (3 minutes, or 500 m
  /// moved), so a job left open keeps a true figure as the technician drives.
  static const Duration _every = Duration(seconds: 30);

  /// With no answer, a redraw may ask again, but not on every redraw.
  static const Duration _retryGap = Duration(seconds: 10);

  int? _minutes;
  bool _loading = true;
  String _askedFor = '';
  String _askedPin = '';
  DateTime? _askedAt;
  Timer? _again;

  String get _jobId =>
      (widget.job['_id'] ?? widget.job['job_id'] ?? '').toString();

  String get _pinKey {
    final pin = widget.cubit.jobLatLng(widget.job);
    return pin == null ? '' : '${pin.lat},${pin.lng}';
  }

  @override
  void initState() {
    super.initState();
    _load();
    _again = Timer.periodic(_every, (_) {
      if (mounted) _load(quiet: true);
    });
  }

  @override
  void dispose() {
    _again?.cancel();
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant JobEtaLine oldWidget) {
    super.didUpdateWidget(oldWidget);
    // Another job in the same place on screen; or the job's pin has only now
    // arrived (the first news of a job has its address alone); or there is
    // no answer yet (the phone has only now found where it is).
    final asked = _askedAt;
    final retry = _minutes == null &&
        !_loading &&
        (asked == null || DateTime.now().difference(asked) >= _retryGap);
    if (_jobId != _askedFor || _pinKey != _askedPin || retry) _load();
  }

  /// [quiet]: the figure on screen stays while the new one is worked out.
  Future<void> _load({bool quiet = false}) async {
    final cubit = widget.cubit;
    final job = widget.job;
    final id = _jobId;
    final pinKey = _pinKey;
    if (id != _askedFor) _minutes = null;
    _askedFor = id;
    _askedPin = pinKey;
    _askedAt = DateTime.now();
    if (cubit.lastLatitude == null || cubit.lastLongitude == null) {
      // No position yet; the next round asks again.
      if (mounted && _loading) setState(() => _loading = false);
      return;
    }
    if (mounted && !_loading && !(quiet && _minutes != null)) {
      setState(() => _loading = true);
    }
    final raw = job['location'];
    final minutes = await JobEta.minutes(
      jobId: id,
      techLat: cubit.lastLatitude,
      techLng: cubit.lastLongitude,
      pin: cubit.jobLatLng(job),
      address: raw is String ? raw : '',
    );
    if (!mounted || _askedFor != id || _askedPin != pinKey) return;
    setState(() {
      // A round that found nothing does not wipe a figure already shown.
      if (minutes != null || !quiet) _minutes = minutes;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final minutes = _minutes;
    // With the label, each answer is a sentence of its own, so Arabic can
    // word "not available" differently from "in 12 min".
    final String words;
    if (!widget.showLabel) {
      words = JobEtaLine.words(minutes, loading: _loading);
    } else if (minutes != null) {
      words = t('ETA {time}', {'time': JobEta.label(minutes)});
    } else {
      words = _loading ? t('ETA Working it out…') : t('ETA Not available');
    }
    return Text(
      words,
      style: widget.style,
      textAlign: widget.textAlign,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
  }
}
