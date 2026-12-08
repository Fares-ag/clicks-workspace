import 'package:flutter/material.dart';

import '../../core/api/dio_helper.dart';
import '../../core/api/end_points.dart';
import '../../core/constants/job_types.dart';
import 'filter_sheet_parts.dart';
import 'job_list_query.dart';

/// The Filter menu of the Jobs list (JobFilterDropdown) as a bottom sheet.
/// Returns the new filters (Apply), [JobFilters.empty] (Clear), or null
/// when closed without a choice.
Future<JobFilters?> showJobFilterSheet(
  BuildContext context,
  JobFilters initial,
) {
  return showModalBottomSheet<JobFilters>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (_) => _JobFilterSheet(initial: initial),
  );
}

/// Sources as (id, name), read once per session and shown at once after.
Future<List<(String, String)>> loadSourceOptions(
  void Function(List<(String, String)>) onData,
) async {
  List<(String, String)> parse(dynamic data) {
    final list = data is Map ? data['sources'] : null;
    if (list is! List) return const [];
    return [
      for (final s in list)
        if (s is Map)
          (
            (s['_id'] ?? '').toString(),
            (s['mainSourceName'] ?? s['name'] ?? 'Source').toString(),
          ),
    ].where((o) => o.$1.isNotEmpty).toList();
  }

  final res = await DioHelper.getWithMemory(
    url: EndPoints.sources,
    onData: (d) => onData(parse(d)),
  );
  return DioHelper.isOk(res) ? parse(res.data) : const [];
}

class _JobFilterSheet extends StatefulWidget {
  const _JobFilterSheet({required this.initial});
  final JobFilters initial;

  @override
  State<_JobFilterSheet> createState() => _JobFilterSheetState();
}

class _JobFilterSheetState extends State<_JobFilterSheet> {
  late JobFilters _f = widget.initial;
  List<(String, String)> _sources = const [];
  List<(String, String)> _technicians = const [];
  bool _loadingTechs = true;
  bool _loadingSources = true;

  @override
  void initState() {
    super.initState();
    // Both lists load side by side, only when the menu opens (as the website).
    loadSourceOptions((s) {
      if (mounted) setState(() => _sources = s);
    }).whenComplete(() {
      if (mounted) setState(() => _loadingSources = false);
    });
    _loadTechnicians();
  }

  Future<void> _loadTechnicians() async {
    void apply(dynamic data) {
      final list = data is Map ? data['technicians'] : null;
      if (list is! List || !mounted) return;
      final names = <String>{};
      for (final t in list) {
        if (t is! Map) continue;
        final name = '${t['firstName'] ?? ''} ${t['lastName'] ?? ''}'.trim();
        if (name.isNotEmpty) names.add(name);
      }
      setState(() => _technicians = [for (final n in names) (n, n)]);
    }

    await DioHelper.getWithMemory(
      url: '/technicians',
      query: const {'page': 1, 'limit': 200, 'search': ''},
      onData: apply,
    );
    if (mounted) setState(() => _loadingTechs = false);
  }

  String _labelOf(List<(String, String)> options, String value) {
    for (final o in options) {
      if (o.$1 == value) return o.$2;
    }
    return value;
  }

  @override
  Widget build(BuildContext context) {
    final jobTypes = [for (final t in kJobTypes) (t.value, t.label)];
    return FilterSheetFrame(
      title: 'Filter jobs',
      subtitle: 'Schedule, status, assignment, and billing',
      onClear: () => Navigator.pop(context, JobFilters.empty),
      onApply: () => Navigator.pop(context, _f),
      children: [
        const FilterSectionLabel('Schedule (Qatar)'),
        Row(
          children: [
            Expanded(
              child: FilterDateBox(
                label: 'Date from',
                value: _f.dateFrom,
                onChanged: (v) => setState(() => _f = _f.copyWith(dateFrom: v)),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilterDateBox(
                label: 'Date to',
                value: _f.dateTo,
                min: _f.dateFrom,
                onChanged: (v) => setState(() => _f = _f.copyWith(dateTo: v)),
              ),
            ),
          ],
        ),
        Row(
          children: [
            Expanded(
              child: FilterTimeBox(
                label: 'Time from',
                value: _f.timeFrom,
                onChanged: (v) => setState(() => _f = _f.copyWith(timeFrom: v)),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: FilterTimeBox(
                label: 'Time to',
                value: _f.timeTo,
                onChanged: (v) => setState(() => _f = _f.copyWith(timeTo: v)),
              ),
            ),
          ],
        ),
        const FilterSectionLabel('Job details'),
        FilterChoiceChips(
          label: 'Status',
          anyLabel: 'Any status',
          options: jobStatusFilterOptions,
          value: _f.status,
          onChanged: (v) => setState(() => _f = _f.copyWith(status: v)),
        ),
        FilterPickBox(
          label: 'Job type',
          text: _f.jobType.isEmpty ? '' : jobTypeLabel(_f.jobType),
          placeholder: 'Any job type',
          onClear: () => setState(() => _f = _f.copyWith(jobType: '')),
          onTap: () async {
            final v = await pickFromList(
              context,
              title: 'Job type',
              anyLabel: 'Any job type',
              options: jobTypes,
              selected: _f.jobType,
            );
            if (v != null) setState(() => _f = _f.copyWith(jobType: v));
          },
        ),
        FilterChoiceChips(
          label: 'Payment',
          anyLabel: 'Any payment',
          options: jobPaymentOptions,
          value: _f.paymentStatus,
          onChanged: (v) => setState(() => _f = _f.copyWith(paymentStatus: v)),
        ),
        FilterChoiceChips(
          label: 'Origin',
          anyLabel: 'Any origin',
          options: jobOriginOptions,
          value: _f.jobOrigin,
          onChanged: (v) => setState(() => _f = _f.copyWith(jobOrigin: v)),
        ),
        FilterPickBox(
          label: 'Source',
          text: _f.source.isEmpty ? '' : _labelOf(_sources, _f.source),
          placeholder: 'Any source',
          onClear: () => setState(() => _f = _f.copyWith(source: '')),
          onTap: () async {
            final v = await pickFromList(
              context,
              title: 'Source',
              anyLabel: 'Any source',
              options: _sources,
              selected: _f.source,
              loading: _loadingSources,
            );
            if (v != null) setState(() => _f = _f.copyWith(source: v));
          },
        ),
        FilterPickBox(
          label: 'Technician',
          text: _f.technician,
          placeholder: 'Any technician',
          onClear: () => setState(() => _f = _f.copyWith(technician: '')),
          onTap: () async {
            final v = await pickFromList(
              context,
              title: 'Technician',
              anyLabel: 'Any technician',
              options: _technicians,
              selected: _f.technician,
              loading: _loadingTechs,
            );
            if (v != null) setState(() => _f = _f.copyWith(technician: v));
          },
        ),
      ],
    );
  }
}
