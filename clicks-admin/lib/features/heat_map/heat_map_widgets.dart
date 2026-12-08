import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/components/dispatch_ui.dart';
import '../../core/components/status_pill.dart';
import '../../core/constants/job_status_labels.dart';
import '../../core/constants/job_types.dart';
import '../../core/routing/routes.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import 'heat_map_logic.dart';

/// A compact filter button: shows the current choice, opens a list.
class HeatFilterPill extends StatelessWidget {
  const HeatFilterPill({
    super.key,
    required this.icon,
    required this.label,
    required this.active,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = active ? AppColors.primary : AppColors.textMuted;
    return Material(
      color: active ? AppColors.primaryTint : AppColors.surface,
      borderRadius: BorderRadius.circular(999),
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: active ? AppColors.primary : AppColors.border,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 16, color: color),
              const SizedBox(width: 6),
              Text(
                label,
                style: AdminTypography.caption.copyWith(
                  fontWeight: FontWeight.w600,
                  color: color,
                ),
              ),
              const SizedBox(width: 2),
              Icon(Icons.arrow_drop_down, size: 18, color: color),
            ],
          ),
        ),
      ),
    );
  }
}

/// A list of choices in a bottom sheet; returns the chosen id or null.
Future<String?> pickHeatOption(
  BuildContext context, {
  required String title,
  required List<HeatOption> options,
  required String selected,
}) {
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder:
        (ctx) => ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(ctx).height * 0.75,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
                child: Text(title, style: AdminTypography.heading),
              ),
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsets.only(bottom: 16),
                  children: [
                    for (final o in options)
                      ListTile(
                        title: Text(o.label),
                        trailing:
                            o.id == selected
                                ? const Icon(
                                  Icons.check,
                                  color: AppColors.primary,
                                )
                                : null,
                        selected: o.id == selected,
                        selectedColor: AppColors.primary,
                        onTap: () => Navigator.pop(ctx, o.id),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
  );
}

/// Asks for the two hours of a custom time of day. Returns (from, to).
Future<(int, int)?> pickHourRange(BuildContext context, int from, int to) {
  return showDialog<(int, int)>(
    context: context,
    builder: (ctx) {
      var f = from;
      var t = to;
      DropdownButtonFormField<int> field(
        String label,
        int value,
        ValueChanged<int> set,
      ) => DropdownButtonFormField<int>(
        initialValue: value,
        decoration: InputDecoration(labelText: label),
        items: [
          for (var h = 0; h < 24; h++)
            DropdownMenuItem(value: h, child: Text(formatHourLabel(h))),
        ],
        onChanged: (v) => set(v ?? value),
      );
      return AlertDialog(
        title: const Text('Time of day'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            field('From time', f, (v) => f = v),
            const SizedBox(height: 12),
            field('To time', t, (v) => t = v),
            const SizedBox(height: 8),
            Text(
              'Qatar time. Only the hour is used.',
              style: AdminTypography.caption.copyWith(color: AppColors.muted),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Back'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, (f, t)),
            child: const Text('Apply'),
          ),
        ],
      );
    },
  );
}

/// The legend: colours from fewer jobs to more jobs.
class HeatLegendBar extends StatelessWidget {
  const HeatLegendBar({super.key});

  static final _colors = heatLegendColors();

  @override
  Widget build(BuildContext context) {
    final small = AdminTypography.caption.copyWith(
      color: AppColors.muted,
      fontSize: 11,
    );
    return Semantics(
      label: 'Heat colours, from fewer jobs to more jobs',
      child: Row(
        children: [
          Text('Fewer jobs', style: small),
          const SizedBox(width: 6),
          Expanded(
            child: Container(
              height: 8,
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(4),
                gradient: LinearGradient(colors: _colors),
              ),
            ),
          ),
          const SizedBox(width: 6),
          Text('More jobs', style: small),
        ],
      ),
    );
  }
}

/// "Jobs nearby" / "Selected job", as the website's side panel.
Future<void> showNearbySheet(
  BuildContext context, {
  required double lat,
  required double lng,
  Map? selectedJob,
  required Map<String, dynamic> filters,
  required double radiusKm,
  required ValueChanged<double> onRadiusChanged,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    backgroundColor: AppColors.pageBackground,
    builder:
        (ctx) => DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.6,
          minChildSize: 0.3,
          maxChildSize: 0.95,
          builder:
              (ctx, sc) => _NearbySheet(
                scrollController: sc,
                lat: lat,
                lng: lng,
                selectedJob: selectedJob,
                filters: filters,
                radiusKm: radiusKm,
                onRadiusChanged: onRadiusChanged,
              ),
        ),
  );
}

class _NearbySheet extends StatefulWidget {
  const _NearbySheet({
    required this.scrollController,
    required this.lat,
    required this.lng,
    required this.selectedJob,
    required this.filters,
    required this.radiusKm,
    required this.onRadiusChanged,
  });

  final ScrollController scrollController;
  final double lat;
  final double lng;
  final Map? selectedJob;
  final Map<String, dynamic> filters;
  final double radiusKm;
  final ValueChanged<double> onRadiusChanged;

  @override
  State<_NearbySheet> createState() => _NearbySheetState();
}

class _NearbySheetState extends State<_NearbySheet> {
  late double _radius = widget.radiusKm;
  late double _lat = widget.lat;
  late double _lng = widget.lng;
  List<Map> _jobs = const [];
  int _total = 0;
  bool _loading = false;
  bool _loaded = false;
  String? _error;
  int _seq = 0;

  @override
  void initState() {
    super.initState();
    if (widget.selectedJob == null) _load();
  }

  Future<void> _load({double? lat, double? lng}) async {
    if (lat != null) _lat = lat;
    if (lng != null) _lng = lng;
    final seq = ++_seq;
    setState(() {
      _loading = true;
      _error = null;
    });
    final query = <String, dynamic>{
      'lat': _lat,
      'lng': _lng,
      'radiusKm': _radius,
      ...widget.filters,
    };
    final res = await DioHelper.getWithMemory(
      url: jobsNearbyEndpoint,
      query: query,
      onData: (d) {
        if (!mounted || seq != _seq || d is! Map) return;
        final list = d['jobs'];
        setState(() {
          _jobs = list is List ? list.whereType<Map>().toList() : const [];
          _total = (d['total'] as num?)?.toInt() ?? _jobs.length;
          _loaded = true;
        });
      },
    );
    if (!mounted || seq != _seq) return;
    setState(() {
      _loading = false;
      if (!DioHelper.isOk(res)) _error = 'Failed to load nearby jobs';
    });
  }

  void _setRadius(double r) {
    if (r == _radius) return;
    _radius = r;
    widget.onRadiusChanged(r);
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final selected = widget.selectedJob;
    final others =
        selected == null
            ? _jobs
            : _jobs
                .where(
                  (j) => j['_id']?.toString() != selected['_id']?.toString(),
                )
                .toList();
    return ListView(
      controller: widget.scrollController,
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        0,
        AppSpacing.md,
        AppSpacing.xl,
      ),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                selected != null ? 'Selected job' : 'Jobs nearby',
                style: AdminTypography.heading,
              ),
            ),
            IconButton(
              tooltip: 'Close panel',
              onPressed: () => Navigator.pop(context),
              icon: const Icon(Icons.close),
            ),
          ],
        ),
        if (selected != null) ...[
          _JobCard(job: selected, selected: true),
          const SizedBox(height: AppSpacing.sm),
          if (!_loaded)
            Align(
              alignment: Alignment.centerLeft,
              child: SmallAction(
                label: 'Show other jobs nearby',
                icon: Icons.near_me_outlined,
                loading: _loading,
                onPressed:
                    () => _load(
                      lat: toDouble(selected['lat']),
                      lng: toDouble(selected['lng']),
                    ),
              ),
            ),
          if (_error != null) _errorLine(_error!),
          if (_loaded) ...[
            const SizedBox(height: AppSpacing.sm),
            Text(
              'Other jobs nearby',
              style: AdminTypography.body.copyWith(fontWeight: FontWeight.w600),
            ),
            const SizedBox(height: AppSpacing.sm),
            if (others.isEmpty) _muted('No other jobs in this radius.'),
            for (final j in others) _JobCard(job: j),
          ],
        ] else ...[
          Wrap(
            spacing: 6,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Text(
                _loading && !_loaded
                    ? 'Loading…'
                    : '${formatCount(_total)} jobs within',
                style: AdminTypography.body,
              ),
              for (final r in kHeatRadiusOptions)
                ChoiceChip(
                  label: Text('${r == r.roundToDouble() ? r.toInt() : r} km'),
                  selected: _radius == r,
                  onSelected: (_) => _setRadius(r),
                ),
            ],
          ),
          if (_loading && _loaded)
            const Padding(
              padding: EdgeInsets.only(top: 6),
              child: LinearProgressIndicator(minHeight: 2),
            ),
          const SizedBox(height: AppSpacing.sm),
          if (_error != null) _errorLine(_error!),
          if (_loaded && _jobs.isEmpty && !_loading)
            _muted('No jobs in this radius.'),
          if (!_loaded && _loading)
            const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            ),
          for (final j in _jobs) _JobCard(job: j),
        ],
      ],
    );
  }

  Widget _muted(String text) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 8),
    child: Text(
      text,
      style: AdminTypography.caption.copyWith(color: AppColors.muted),
    ),
  );

  Widget _errorLine(String text) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 6),
    child: Text(
      text,
      style: AdminTypography.caption.copyWith(color: AppColors.danger),
    ),
  );
}

class _JobCard extends StatelessWidget {
  const _JobCard({required this.job, this.selected = false});
  final Map job;
  final bool selected;

  @override
  Widget build(BuildContext context) {
    final id = job['_id']?.toString() ?? '';
    final status = job['job_status']?.toString();
    final name = (job['clientName'] ?? '').toString().trim();
    final issue = (job['issue'] ?? '').toString().trim();
    final type = jobTypeLabel(job['jobType']?.toString());
    final date = formatHeatDate(job['dateTime']);
    final meta = [
      issue.isEmpty ? '—' : issue,
      if (selected && type.isNotEmpty) type,
      if (date.isNotEmpty) date,
    ].join(' · ');
    final lat = toDouble(job['lat']);
    final lng = toDouble(job['lng']);
    final statusLabel = JobStatusLabels.labelFor(status);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: DispatchCard(
        highlight: selected,
        onTap:
            id.isEmpty
                ? null
                : () =>
                    Navigator.of(context).pushNamed(Routes.jobDetailPath(id)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    name.isEmpty ? 'Unknown' : name,
                    style: AdminTypography.body.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                StatusPill(
                  label: statusLabel.isEmpty ? '—' : statusLabel,
                  status: status,
                ),
              ],
            ),
            const SizedBox(height: 2),
            Text(
              meta,
              style: AdminTypography.caption.copyWith(
                color: AppColors.textMuted,
              ),
            ),
            if (selected && lat.isFinite && lng.isFinite)
              Text(
                '${lat.toStringAsFixed(5)}, ${lng.toStringAsFixed(5)}',
                style: AdminTypography.caption.copyWith(color: AppColors.muted),
              ),
            if (id.isNotEmpty)
              CardActions(
                children: [
                  SmallAction(
                    label: selected ? 'View full job details' : 'View job',
                    icon: Icons.open_in_new,
                    onPressed:
                        () => Navigator.of(
                          context,
                        ).pushNamed(Routes.jobDetailPath(id)),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
