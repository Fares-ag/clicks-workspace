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
  int? _minutes;
  bool _loading = true;
  String _askedFor = '';

  String get _jobId =>
      (widget.job['_id'] ?? widget.job['job_id'] ?? '').toString();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant JobEtaLine oldWidget) {
    super.didUpdateWidget(oldWidget);
    // Another job in the same place on screen, or the phone has only now
    // found where it is.
    if (_jobId != _askedFor || (_minutes == null && !_loading)) _load();
  }

  Future<void> _load() async {
    final cubit = widget.cubit;
    final job = widget.job;
    final id = _jobId;
    _askedFor = id;
    if (cubit.lastLatitude == null || cubit.lastLongitude == null) {
      // No position yet; a later rebuild asks again.
      if (mounted) setState(() => _loading = false);
      return;
    }
    if (mounted && !_loading) setState(() => _loading = true);
    final raw = job['location'];
    final minutes = await JobEta.minutes(
      jobId: id,
      techLat: cubit.lastLatitude,
      techLng: cubit.lastLongitude,
      pin: cubit.jobLatLng(job),
      address: raw is String ? raw : '',
    );
    if (!mounted || _askedFor != id) return;
    setState(() {
      _minutes = minutes;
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
