import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../core/forms/form_fields.dart';
import '../../core/helper/admin_time_picker.dart';
import '../../core/theme/admin_typography.dart';
import '../../core/theme/app_colors.dart';

/// One option of GET /technician-activity/filters.
class LogOption {
  const LogOption(this.value, this.label, [this.category = '']);
  final String value;
  final String label;
  final String category;
}

/// The website's filter panel values.
class LogFilters {
  const LogFilters({
    this.category = '',
    this.event = '',
    this.outcome = '',
    this.from,
    this.to,
  });

  final String category;
  final String event;
  final String outcome;
  final DateTime? from;
  final DateTime? to;

  int get count =>
      [category, event, outcome].where((v) => v.isNotEmpty).length +
      (from != null ? 1 : 0) +
      (to != null ? 1 : 0);

  LogFilters copyWith({String? category, String? event, String? outcome}) =>
      LogFilters(
        category: category ?? this.category,
        event: event ?? this.event,
        outcome: outcome ?? this.outcome,
        from: from,
        to: to,
      );
}

/// What the sheet hands back: the filters, and whether "Clear all" also
/// dropped the one-technician view.
class LogFilterResult {
  const LogFilterResult(this.filters, {this.clearedAll = false});
  final LogFilters filters;
  final bool clearedAll;
}

/// Only the events of the chosen category, so the list stays usable.
List<LogOption> eventsForCategory(List<LogOption> events, String category) =>
    category.isEmpty
        ? events
        : events.where((e) => e.category == category).toList();

Future<LogFilterResult?> showLogFilterSheet(
  BuildContext context, {
  required LogFilters current,
  required List<LogOption> categories,
  required List<LogOption> events,
  required List<LogOption> outcomes,
}) {
  return showModalBottomSheet<LogFilterResult>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: AppColors.surface,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
    ),
    builder:
        (_) => _FilterSheet(
          current: current,
          categories: categories,
          events: events,
          outcomes: outcomes,
        ),
  );
}

class _FilterSheet extends StatefulWidget {
  const _FilterSheet({
    required this.current,
    required this.categories,
    required this.events,
    required this.outcomes,
  });

  final LogFilters current;
  final List<LogOption> categories;
  final List<LogOption> events;
  final List<LogOption> outcomes;

  @override
  State<_FilterSheet> createState() => _FilterSheetState();
}

class _FilterSheetState extends State<_FilterSheet> {
  late String _category = widget.current.category;
  late String _event = widget.current.event;
  late String _outcome = widget.current.outcome;
  late DateTime? _from = widget.current.from;
  late DateTime? _to = widget.current.to;

  Widget _dropdown(
    String label,
    String value,
    List<LogOption> options,
    ValueChanged<String> onChanged,
  ) {
    final labels = {'': 'All', for (final o in options) o.value: o.label};
    return AdminDropdown<String>(
      label: label,
      value: labels.containsKey(value) ? value : '',
      items: labels.keys.toList(),
      itemLabel: (v) => labels[v] ?? v,
      onChanged: (v) => onChanged(v ?? ''),
    );
  }

  Future<DateTime?> _pick(DateTime? initial) async {
    final now = DateTime.now();
    final start = initial ?? now;
    final day = await showDatePicker(
      context: context,
      initialDate: start,
      firstDate: DateTime(2020),
      lastDate: DateTime(now.year + 1, 12, 31),
    );
    if (day == null || !mounted) return null;
    final time = await showAdminTimePicker(
      context,
      initialTime: TimeOfDay.fromDateTime(start),
    );
    if (time == null) return null;
    return DateTime(day.year, day.month, day.day, time.hour, time.minute);
  }

  Widget _dateField(
    String label,
    DateTime? value,
    ValueChanged<DateTime?> onChanged,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: AdminTypography.label),
        const SizedBox(height: 4),
        OutlinedButton(
          style: OutlinedButton.styleFrom(
            minimumSize: const Size(double.infinity, 46),
            alignment: Alignment.centerLeft,
            foregroundColor: AppColors.textPrimary,
            side: const BorderSide(color: AppColors.inputBorder),
            padding: const EdgeInsets.only(left: 12),
          ),
          onPressed: () async {
            final picked = await _pick(value);
            if (picked != null) onChanged(picked);
          },
          child: Row(
            children: [
              const Icon(Icons.event, size: 18, color: AppColors.muted),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  value == null
                      ? 'Any time'
                      : DateFormat('d MMM y, h:mm a').format(value),
                  style: AdminTypography.body,
                ),
              ),
              if (value != null)
                IconButton(
                  tooltip: 'Clear',
                  icon: const Icon(Icons.close, size: 18),
                  onPressed: () => onChanged(null),
                ),
            ],
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.fromLTRB(
        16,
        12,
        16,
        16 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: AppColors.border,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            const SizedBox(height: 12),
            Text('Filter', style: AdminTypography.heading),
            const SizedBox(height: 12),
            _dropdown('Category', _category, widget.categories, (v) {
              setState(() {
                _category = v;
                _event = '';
              });
            }),
            const SizedBox(height: 12),
            _dropdown(
              'Event',
              _event,
              eventsForCategory(widget.events, _category),
              (v) => setState(() => _event = v),
            ),
            const SizedBox(height: 12),
            _dropdown(
              'Outcome',
              _outcome,
              widget.outcomes,
              (v) => setState(() => _outcome = v),
            ),
            const SizedBox(height: 12),
            _dateField('From', _from, (v) => setState(() => _from = v)),
            const SizedBox(height: 12),
            _dateField('To', _to, (v) => setState(() => _to = v)),
            const SizedBox(height: 20),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(0, 46),
                    ),
                    onPressed:
                        () => Navigator.pop(
                          context,
                          const LogFilterResult(LogFilters(), clearedAll: true),
                        ),
                    child: const Text('Clear all'),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 46),
                    ),
                    onPressed:
                        () => Navigator.pop(
                          context,
                          LogFilterResult(
                            LogFilters(
                              category: _category,
                              event: _event,
                              outcome: _outcome,
                              from: _from,
                              to: _to,
                            ),
                          ),
                        ),
                    child: const Text('Done'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
