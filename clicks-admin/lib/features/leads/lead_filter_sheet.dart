import 'package:flutter/material.dart';

import '../../core/constants/job_types.dart';
import '../jobs/filter_sheet_parts.dart';
import '../jobs/job_filter_sheet.dart' show loadSourceOptions;
import 'lead_list_query.dart';

/// The Filter menu of the Leads list (LeadFilterDropdown) as a bottom sheet.
/// Returns the new filters (Apply), [LeadFilters.empty] (Clear), or null.
Future<LeadFilters?> showLeadFilterSheet(
  BuildContext context,
  LeadFilters initial,
) {
  return showModalBottomSheet<LeadFilters>(
    context: context,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (_) => _LeadFilterSheet(initial: initial),
  );
}

class _LeadFilterSheet extends StatefulWidget {
  const _LeadFilterSheet({required this.initial});
  final LeadFilters initial;

  @override
  State<_LeadFilterSheet> createState() => _LeadFilterSheetState();
}

class _LeadFilterSheetState extends State<_LeadFilterSheet> {
  late LeadFilters _f = widget.initial;
  List<(String, String)> _sources = const [];
  bool _loadingSources = true;

  @override
  void initState() {
    super.initState();
    loadSourceOptions((s) {
      if (mounted) setState(() => _sources = s);
    }).whenComplete(() {
      if (mounted) setState(() => _loadingSources = false);
    });
  }

  String _sourceName(String id) {
    for (final o in _sources) {
      if (o.$1 == id) return o.$2;
    }
    return id;
  }

  @override
  Widget build(BuildContext context) {
    final types = [for (final t in kJobTypes) (t.value, t.label)];
    return FilterSheetFrame(
      title: 'Filter leads',
      subtitle: 'Received date, status, type, origin, and source',
      onClear: () => Navigator.pop(context, LeadFilters.empty),
      onApply: () => Navigator.pop(context, _f),
      children: [
        const FilterSectionLabel('Received (Qatar)'),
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
        const FilterSectionLabel('Lead details'),
        FilterChoiceChips(
          label: 'Status',
          anyLabel: 'Any status',
          options: leadStatusFilterOptions,
          value: _f.status,
          onChanged: (v) => setState(() => _f = _f.copyWith(status: v)),
        ),
        FilterPickBox(
          label: 'Service type',
          text: _f.serviceType.isEmpty ? '' : jobTypeLabel(_f.serviceType),
          placeholder: 'Any service type',
          onClear: () => setState(() => _f = _f.copyWith(serviceType: '')),
          onTap: () async {
            final v = await pickFromList(
              context,
              title: 'Service type',
              anyLabel: 'Any service type',
              options: types,
              selected: _f.serviceType,
            );
            if (v != null) setState(() => _f = _f.copyWith(serviceType: v));
          },
        ),
        FilterChoiceChips(
          label: 'Timing',
          anyLabel: 'Any timing',
          options: leadTimingFilterOptions,
          value: _f.timing,
          onChanged: (v) => setState(() => _f = _f.copyWith(timing: v)),
        ),
        FilterChoiceChips(
          label: 'Origin',
          anyLabel: 'Any origin',
          options: leadOriginOptions,
          value: _f.leadOrigin,
          onChanged: (v) => setState(() => _f = _f.copyWith(leadOrigin: v)),
        ),
        FilterPickBox(
          label: 'Source',
          text: _f.source.isEmpty ? '' : _sourceName(_f.source),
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
      ],
    );
  }
}
